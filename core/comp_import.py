"""
Mode infini des compétitions : récupère les compétitions françaises à venir, leurs horaires et leurs inscrits.

Lancé une fois par nuit (import_comps), ou à la main : python manage.py sync_comps.
Une compétition est relevée chaque nuit à partir de DAYS_BEFORE jours avant (inscriptions et annulations
de dernière minute), jusqu'à la veille au soir. Une fois ouverte, elle ne change plus.

Un inscrit (CompChallenge.roster) : {wca_id, name, country, gender, wca_year, competition_count, gold_count,
silver_count, bronze_count, avatar_url, ranks: {"333_average": rang}}.
- Débutants sans ID WCA : ignorés, il n'y a rien à comparer.
- Étrangers : le rang que leurs temps leur donneraient en France (sinon un 5e vietnamien passerait
  devant presque tout le monde).
"""
from bisect import bisect_left
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from functools import cache as memoize
from zoneinfo import ZoneInfo

import requests
from django.utils import timezone

from core.cubeur_weight import base_score, event_sizes, is_official_result
from core.dates import today as paris_today
from core.models import CompChallenge, Cubeur
from core.views import ALL_RANKINGS

WCA_API = "https://www.worldcubeassociation.org/api/v0"
REST_API = "https://raw.githubusercontent.com/robiningelbrecht/wca-rest-api/refs/heads/v1"
TIMEOUT = 30
DAYS_BEFORE = timedelta(days=3)
LONGEST_COMP = timedelta(days=5)  # pour retrouver une compétition déjà commencée


def _get_json(url, **params):
    response = requests.get(url, params=params, timeout=TIMEOUT)
    response.raise_for_status()
    return response.json()


################################################################################
#####  LECTURE  ################################################################
################################################################################

def read_windows(schedule):
    """(fuseau, [[début, fin], …]) : de la première à la dernière activité de chaque jour, heure locale."""
    days = {}
    zone = None
    for venue in schedule.get("venues", []):
        zone = zone or venue["timezone"]
        for room in venue["rooms"]:
            for activity in room["activities"]:
                start = datetime.fromisoformat(activity["startTime"])
                end = datetime.fromisoformat(activity["endTime"])
                day = start.astimezone(ZoneInfo(zone)).date()
                first, last = days.get(day, (start, end))
                days[day] = (min(first, start), max(last, end))
    return zone, [[start.isoformat(), end.isoformat()] for _, (start, end) in sorted(days.items())]


def competitors(wcif):
    """Inscrits acceptés qui ont un ID WCA."""
    return [
        person for person in wcif["persons"]
        if person.get("wcaId")
        and (person.get("registration") or {}).get("status") == "accepted"
        and person["registration"].get("isCompeting", True)
    ]


@memoize
def _french_ranking(slug, result_type):
    """Les 1000 premiers Français d'une épreuve : (meilleurs temps, dernier classé)."""
    items = _get_json(f"{REST_API}/rank/FR/{result_type}/{slug}.json")["items"]
    return [item["best"] for item in items], items[-1] if items else None


def french_rank(slug, result_type, best, world_rank):
    """Rang qu'aurait ce temps en France. Au-delà des 1000 premiers : estimé d'après le rang mondial."""
    times, last = _french_ranking(slug, result_type)
    if last is None or best <= times[-1]:
        return bisect_left(times, best) + 1
    return max(len(times) + 1, round(last["rank"]["country"] * world_rank / last["rank"]["world"]))


def read_ranks(person):
    ranks = {}
    for record in person.get("personalBests", []):
        slug, result_type = record["eventId"], record["type"]
        if (slug, result_type) not in ALL_RANKINGS:
            continue
        if person["countryIso2"] == "FR":
            rank = record.get("nationalRanking")
        else:
            rank = french_rank(slug, result_type, record["best"], record["worldRanking"])
        if rank:
            ranks[f"{slug}_{result_type}"] = rank
    return ranks


def read_career(wca_id):
    """Nombre de compétitions et médailles. Source en panne : ceux de la base, sinon inconnus."""
    try:
        data = _get_json(f"{REST_API}/persons/{wca_id}.json")
        return data["numberOfCompetitions"], data["medals"]["gold"], data["medals"]["silver"], data["medals"]["bronze"]
    except (requests.RequestException, ValueError, KeyError, TypeError):
        return None


def build_roster(wcif):
    """Inscrits, du plus connu au moins connu : même score que le mode infini (core/cubeur_weight.py)."""
    people = competitors(wcif)
    with ThreadPoolExecutor(8) as pool:
        careers = list(pool.map(lambda person: read_career(person["wcaId"]), people))
    in_base = {
        row[0]: row[1:] for row in Cubeur.objects.filter(wca_id__in=[p["wcaId"] for p in people])
        .values_list("wca_id", "competition_count", "gold_count", "silver_count", "bronze_count")
    }

    sizes = event_sizes()
    day = paris_today()
    scored = []
    for person, career in zip(people, careers):
        wca_id = person["wcaId"]
        count, gold, silver, bronze = career or in_base.get(wca_id) or (None,) * 4
        ranks = read_ranks(person)
        official = {}
        for key, rank in ranks.items():
            slug, result_type = key.split("_")
            if is_official_result(slug, result_type):
                official[slug] = rank
                sizes.setdefault(slug, rank)
        medals = (gold or 0) + (silver or 0) + (bronze or 0)
        scored.append((-base_score(official, sizes, count or 0, medals, day), wca_id, {
            "wca_id": wca_id,
            "name": person["name"],
            "country": person["countryIso2"],
            "gender": person.get("gender") or "?",
            "wca_year": int(wca_id[:4]),
            "competition_count": count,
            "gold_count": gold,
            "silver_count": silver,
            "bronze_count": bronze,
            "avatar_url": (person.get("avatar") or {}).get("url"),
            "ranks": ranks,
        }))
    return [person for *_, person in sorted(scored, key=lambda item: item[:2])]


################################################################################
#####  MISE À JOUR  ############################################################
################################################################################

def sync_comp(comp, now):
    wcif = _get_json(f"{WCA_API}/competitions/{comp['id']}/wcif/public")
    zone, windows = read_windows(wcif["schedule"])
    roster = build_roster(wcif)
    if not windows or len(roster) < 2:
        return None
    return CompChallenge.objects.update_or_create(wca_id=comp["id"], defaults={
        "name": comp["name"],
        "city": comp["city"].split(",")[0].strip(),  # « Vieux-Habitants, Guadeloupe »
        "timezone": zone,
        "windows": windows,
        "starts_at": datetime.fromisoformat(windows[0][0]),
        "ends_at": datetime.fromisoformat(windows[-1][1]),
        "roster": roster,
        "synced_at": now,
    })[0]


def sync_comps(log=lambda message: None, now=None):
    now = now or timezone.now()
    day = timezone.localdate(now)
    _french_ranking.cache_clear()
    comps = _get_json(
        f"{WCA_API}/competitions", country_iso2="FR", sort="start_date", per_page=100,
        start=(day - LONGEST_COMP).isoformat(),
    )
    last_start, first_end = (day + DAYS_BEFORE).isoformat(), day.isoformat()
    comps = [
        comp for comp in comps
        if comp["start_date"] <= last_start and comp["end_date"] >= first_end and not comp.get("cancelled_at")
    ]
    known = CompChallenge.objects.defer("roster").in_bulk([comp["id"] for comp in comps], field_name="wca_id")
    for comp in comps:
        if comp["id"] in known and now >= known[comp["id"]].starts_at:
            continue  # déjà ouverte : la liste est figée
        try:
            challenge = sync_comp(comp, now)
        except Exception as e:  # une compétition en erreur ne bloque pas les autres
            log(f"Compétition {comp['id']} : {type(e).__name__} {e}")
            continue
        log(f"Compétition {comp['id']} : {len(challenge.roster)} inscrits" if challenge
            else f"Compétition {comp['id']} : pas encore d'horaires ou d'inscrits")
