"""
Badges de collection : paliers (série, perfects), exploits, mois et jours spéciaux.
Les badges du mode infini ont leurs propres règles (core/endless.py).

- user.badges : {clé: palier}, gardés à vie. Palier 1 pour un badge sans palier.
  Vide (None) tant que rien n'a été calculé : le 1er calcul donne d'un coup les badges déjà
  mérités, sans animation (voir refresh).
- Tout se déduit des Score, sauf « 404 », donné par la page 404.
- Badges de compétition (« comp:<ID WCA> ») : 1 dès qu'on a joué, 2 (doré) si on a trouvé tous les
  inscrits. Donnés par core/comp_game.py avec grant().
- Seules les parties jouées à temps comptent (is_late=False), comme pour la série.

Mêmes clés, noms et explications côté front : frontend/src/utils/badges.js.
"""
from collections import defaultdict
from datetime import date, time, timedelta

from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from core.admin_api import is_perfect
from core.dates import ARCHIVE_START, LAUNCH_DATE
from core.leaderboards import required_games, streak_for_user
from core.models import CompChallenge, DailyChallenge, Score, User

################################################################################
#####  CATALOGUE  ##############################################################
################################################################################

STREAK_STEPS = (15, 30, 100, 365)
PERFECT_STEPS = (10, 50, 200, 500)

BULLSEYE_DAYS = 5          # « Dans le mille » : jours d'affilée à 5 000 points
SNAIL_SCORE = 20           # « Escargot » : essais au Cubeur du jour
OWL_END = time(0, 15)      # « Noctambule » : tout finir avant
NINJA_START = time(23, 45)  # « Ninja » : tout finir après
SELF_START = date(2027, 1, 1)  # « C'est moi ! » : beaucoup de joueurs étaient déjà tombés avant

BADGE_404 = "404"
FEATS = ("coup-de-bol", "dans-le-mille", "carton-plein", "cest-moi", "noctambule", "ninja", "escargot", BADGE_404)

# Un badge par mois : tous les jours du mois, tous les jeux
MONTH_YEARS = (2027,)
MONTHS = tuple(f"{year}-{month:02d}" for year in MONTH_YEARS for month in range(1, 13))

# Jours spéciaux : tous les jeux d'au moins un de ces jours
SPECIAL_DAYS = {
    "2027-nouvel-an": (date(2027, 1, 1),),
    "2027-epiphanie": (date(2027, 1, 6),),
    "2027-chandeleur": (date(2027, 2, 2),),
    "2027-paques": (date(2027, 3, 28),),
    "2027-poisson-avril": (date(2027, 4, 1),),
    "2027-musique": (date(2027, 6, 21),),
    "2027-rubik": (date(2027, 7, 13),),
    "2027-feu-artifice": (date(2027, 7, 14),),
    "2027-worlds": tuple(date(2027, 7, d) for d in (22, 23, 24, 25)),
    "2027-anniversaire": (date(2027, 8, 1),),
    "2027-halloween": (date(2027, 10, 31),),
    "2027-noel": (date(2027, 12, 25),),
}

# Ordre d'affichage
KEYS = ("streak", "perfects", *FEATS, *MONTHS, *SPECIAL_DAYS)

COMP_PREFIX = "comp:"
COMP_PLAYED, COMP_GOLD = 1, 2


################################################################################
#####  RÈGLES  #################################################################
################################################################################

def tier_for(value, steps):
    """Nombre de paliers atteints (0 : aucun)."""
    return sum(value >= step for step in steps)


def _month_days(key):
    year, month = map(int, key.split("-"))
    first = date(year, month, 1)
    following = date(year + month // 12, month % 12 + 1, 1)
    return {first + timedelta(days=i) for i in range((following - first).days)}


def _has_run(days, length):
    """Vrai si `days` contient `length` jours d'affilée."""
    return any(all(day + timedelta(days=i) in days for i in range(length)) for day in days)


def earned_badges(user):
    """Badges mérités d'après les scores : {clé: palier}. Ne regarde pas ceux déjà donnés."""
    days = defaultdict(dict)  # {jour: {jeu: (score, heure de Paris)}}
    rows = Score.objects.filter(user=user, is_late=False, date__gte=ARCHIVE_START)
    for day, slug, score, played_at in rows.values_list("date", "game__slug", "score", "played_at"):
        days[day][slug] = (score, played_at and timezone.localtime(played_at))

    complete = {day for day, games in days.items() if required_games(day) <= games.keys()}
    perfects = {
        day: {slug for slug, (score, _) in games.items() if is_perfect(slug, score, day)}
        for day, games in days.items()
    }

    def finished_between(day, start, end):
        """Tous les jeux du jour finis ce jour-là, entre start (compris) et end (exclu ; None : minuit)."""
        times = [days[day][slug][1] for slug in required_games(day)]
        return all(t and t.date() == day and t.time() >= start and (end is None or t.time() < end) for t in times)

    cubeur = {day: games["cubeur"][0] for day, games in days.items() if "cubeur" in games}
    bullseyes = {day for day, slugs in perfects.items() if "location" in slugs}
    own_days = [day for day in cubeur if day >= SELF_START]

    won = {
        "streak": tier_for(streak_for_user(user)["best"], STREAK_STEPS),
        "perfects": tier_for(sum(map(len, perfects.values())), PERFECT_STEPS),
        "coup-de-bol": 1 in cubeur.values(),
        "dans-le-mille": _has_run(bullseyes, BULLSEYE_DAYS),
        "carton-plein": any(
            day >= LAUNCH_DATE and required_games(day) <= perfects[day] for day in complete  # avant : 5 jeux seulement
        ),
        "cest-moi": bool(own_days) and DailyChallenge.objects.filter(
            date__in=own_days, cubeur__wca_id=user.wca_id,
        ).exists(),
        "noctambule": any(finished_between(day, time.min, OWL_END) for day in complete),
        "ninja": any(finished_between(day, NINJA_START, None) for day in complete),
        "escargot": any(score >= SNAIL_SCORE for score in cubeur.values()),
        **{key: _month_days(key) <= complete for key in MONTHS},
        **{key: not complete.isdisjoint(dates) for key, dates in SPECIAL_DAYS.items()},
    }
    return {key: int(tier) for key, tier in won.items() if tier}


################################################################################
#####  ATTRIBUTION  ############################################################
################################################################################

def refresh(user, extra=()):
    """
    Donne les badges mérités qui manquent (+ `extra`, des clés sans palier). Jamais de retrait.
    Au tout 1er calcul, les badges déduits des scores sont marqués comme vus : l'annonce les
    présente, on ne joue pas dix animations de suite.
    """
    earned = earned_badges(user)
    with transaction.atomic():
        # Relu et verrouillé : deux scores envoyés en même temps ne s'effacent pas l'un l'autre
        locked = User.objects.select_for_update().get(pk=user.pk)
        first_time = locked.badges is None
        badges = dict(locked.badges or {})
        for key, tier in [*earned.items(), *((key, 1) for key in extra)]:
            badges[key] = max(tier, badges.get(key, 0))
        fields = []
        if badges != locked.badges:
            locked.badges = badges
            fields.append("badges")
        if first_time:
            locked.seen_badges = earned
            fields.append("seen_badges")
        if fields:
            locked.save(update_fields=fields)
    user.badges, user.seen_badges = locked.badges, locked.seen_badges


def grant(user, key, tier):
    """Donne un badge qui ne se déduit pas des scores. Jamais de retrait."""
    ensure_computed(user)
    with transaction.atomic():
        locked = User.objects.select_for_update().get(pk=user.pk)
        if tier > locked.badges.get(key, 0):
            locked.badges = {**locked.badges, key: tier}
            locked.save(update_fields=["badges"])
    user.badges, user.seen_badges = locked.badges, locked.seen_badges


def ensure_computed(user):
    """1er calcul, si ce joueur n'a encore jamais eu ses badges."""
    if user.badges is None:
        refresh(user)


def _comp_infos(wca_id):
    """Ce qu'il faut pour dessiner le badge d'une compétition (None si elle a été supprimée)."""
    key = f"badges:comp:{wca_id}"
    infos = cache.get(key)
    if infos is None:
        comp = CompChallenge.objects.filter(wca_id=wca_id).defer("roster").first()
        if comp is None:
            return None
        infos = {"name": comp.name, "city": comp.city, "year": comp.year}
        cache.set(key, infos, 60 * 60)
    return infos


def _comp_badge(key, tier):
    infos = _comp_infos(key.removeprefix(COMP_PREFIX))
    return infos and {"key": key, "type": "comp", "tier": tier, **infos}


def _comp_badges(badges):
    """Badges de compétition parmi `badges` ({clé: palier}), le dernier gagné en premier."""
    found = [_comp_badge(key, tier) for key, tier in reversed(badges.items()) if key.startswith(COMP_PREFIX)]
    return [badge for badge in found if badge]


def new_badges(user):
    """Badges dont le joueur n'a pas encore vu l'animation : [{key, tier}]."""
    missed = {key: tier for key, tier in (user.badges or {}).items() if tier > user.seen_badges.get(key, 0)}
    return [{"key": key, "tier": missed[key]} for key in KEYS if key in missed] + _comp_badges(missed)


def owned_collection(user):
    """Badges gagnés, au format des listes de badges (voir profiles.owned_badges)."""
    owned = user.badges or {}
    return [{"key": key, "type": "collection", "tier": owned[key]} for key in KEYS if key in owned] + _comp_badges(owned)


################################################################################
#####  API  ####################################################################
################################################################################

LOGIN_REQUIRED = {"error": "Connexion requise."}


@api_view(["POST"])
def badge_seen(request):
    """Animation d'un badge vue : {key, tier}. Elle ne sera plus montrée, sur aucun appareil."""
    user = request.user
    if not getattr(user, "is_authenticated", False):
        return Response(LOGIN_REQUIRED, status=401)
    key, tier = request.data.get("key"), request.data.get("tier")
    owned = (user.badges or {}).get(key, 0) if isinstance(key, str) else 0
    if type(tier) is not int or not 1 <= tier <= owned:
        return Response({"error": "Badge inconnu."}, status=400)
    if tier > user.seen_badges.get(key, 0):
        user.seen_badges = {**user.seen_badges, key: tier}
        user.save(update_fields=["seen_badges"])
    return Response({"new_badges": new_badges(user)})


@api_view(["POST"])
def badge_404(request):
    """Jeu de la page 404 terminé (il se joue entièrement dans le navigateur)."""
    user = request.user
    if not getattr(user, "is_authenticated", False):
        return Response(LOGIN_REQUIRED, status=401)
    refresh(user, extra=[BADGE_404])
    return Response({"new_badges": new_badges(user)})
