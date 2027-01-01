"""
Mode infini d'une compétition.

- Réservé à ses inscrits, et seulement pendant ses horaires : de la première à la dernière activité de
  chaque jour (CompChallenge.windows). À la fin de la compétition, une partie en cours s'arrête là.
- On devine tous les autres inscrits, du plus connu au moins connu. Le départ, c'est soi-même.
- Une seule partie. Vies et indices : ceux du mode infini Cubeur.
- Badge bleu dès la première proposition, doré quand on a trouvé tout le monde.
- Classement visible par les inscrits uniquement, même après la compétition.

GET  comps/                       mes compétitions du moment (accueil)
GET  comps/<id>/                  horaires et partie
POST comps/<id>/guess/            {wca_id}
GET  comps/<id>/leaderboard/
"""
from datetime import datetime, time, timedelta
from functools import wraps
from types import SimpleNamespace
from zoneinfo import ZoneInfo

from django.db import transaction
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from core import badges, endless
from core.models import BaseRun, CompChallenge, CompRun
from core.profiles import player_card
from core.views import build_hint, cubeur_comparison

RULES = endless.RULES[CompRun.game]


################################################################################
#####  HORAIRES  ###############################################################
################################################################################

def phase(challenge, now):
    """(upcoming | open | paused | over, prochain changement)."""
    for start, end in challenge.windows:
        start, end = datetime.fromisoformat(start), datetime.fromisoformat(end)
        if now < start:
            return ("upcoming" if start == challenge.starts_at else "paused"), start
        if now < end:
            return "open", end
    return "over", None


def shown_until(challenge):
    """Sur l'accueil jusqu'à minuit le dernier jour (heure locale), pour voir le classement."""
    zone = ZoneInfo(challenge.timezone)
    last_day = challenge.ends_at.astimezone(zone).date()
    return datetime.combine(last_day + timedelta(days=1), time.min, tzinfo=zone)


################################################################################
#####  PARTIE  #################################################################
################################################################################

def is_registered(challenge, user):
    return any(person["wca_id"] == user.wca_id for person in challenge.roster)


class Board:
    """Les inscrits vus par un joueur : lui au départ, les autres à trouver dans l'ordre."""

    def __init__(self, challenge, user):
        self.people = {person["wca_id"]: self._person(person) for person in challenge.roster}
        self.me = user.wca_id
        self.order = [wca_id for wca_id in self.people if wca_id != self.me]

    @staticmethod
    def _person(person):
        ranks = {tuple(key.split("_")): rank for key, rank in person["ranks"].items()}
        return SimpleNamespace(**{**person, "ranks": ranks})

    def target(self, run):
        return self.people[self.order[run.found_count]] if run.found_count < len(self.order) else None

    def base(self, run):
        return self.people[self.order[run.found_count - 1] if run.found_count else self.me]

    def used(self, run):
        return [self.me, *self.order[:run.found_count], *run.guesses]

    def row(self, person, target, kind="guess"):
        return {
            "id": person.wca_id, "name": person.name, "kind": kind,
            "comparison": cubeur_comparison(person, target),
        }

    def level_rows(self, run):
        target = self.target(run)
        return [self.row(self.base(run), target, "base")] + [self.row(self.people[g], target) for g in run.guesses]


def level_of(run):
    return run.found_count + (run.status != BaseRun.STATUS_COMPLETED)


def play(run, board, guessed):
    """Joue une proposition valide (sans sauvegarder)."""
    target = board.target(run)
    if guessed.wca_id != target.wca_id:
        endless.wrong_guess(run, guessed.wca_id)
        return {"correct": False, "guess": board.row(guessed, target)}

    found = board.row(guessed, target, "found")
    run.history = run.history + [{
        "level": level_of(run),
        "target": {"id": target.wca_id, "name": target.name},
        "attempts": len(run.guesses) + 1,
        "rows": board.level_rows(run) + [found],
    }]
    endless.level_found(run)
    if board.target(run) is None:
        endless.complete(run)
    return {"correct": True, "guess": found, "lives": run.lives}


def serialize_run(run, board, over):
    target = board.target(run)
    data = {
        "status": run.status,
        "level": level_of(run),
        "lives": run.lives,
        "max_lives": RULES.max_lives,
        "found_count": run.found_count,
        "errors_total": run.errors_total,
        "history": run.history,
        "awaiting_starter": False,
    }
    if run.status == BaseRun.STATUS_ACTIVE and not over:
        base, *guesses = board.level_rows(run)
        return {
            **data,
            "base": base,
            "guesses": guesses,
            "hint": build_hint(target.name, len(run.guesses), first_at=RULES.hint_first_at, every=RULES.hint_every),
            "exclude_ids": board.used(run),
        }
    data["chain"] = [{"name": lvl["target"]["name"], "attempts": lvl["attempts"]} for lvl in run.history]
    if target:
        data["answer"] = {"wca_id": target.wca_id, "name": target.name, "avatar_url": target.avatar_url}
        data["last_level"] = {"level": level_of(run), "rows": board.level_rows(run)}
    return data


def serialize_state(challenge, user, run, now):
    current, changes_at = phase(challenge, now)
    board = Board(challenge, user)
    # Pas encore joué : la partie telle qu'elle commencera. Elle n'est créée qu'à la 1re proposition.
    shown = run or CompRun(challenge=challenge, user=user, lives=RULES.max_lives)
    playable = current == "open" or run is not None
    return {
        **summary(challenge, run, current, changes_at),
        "run": serialize_run(shown, board, over=current == "over") if playable and current != "upcoming" else None,
        # Recherche faite dans le navigateur, par ordre alphabétique pour ne pas dévoiler l'ordre des réponses
        "players": sorted(
            ({"wca_id": p.wca_id, "name": p.name, "country": p.country} for p in board.people.values()), key=lambda p: p["name"],
        ),
    }


def summary(challenge, run, current, changes_at):
    return {
        "id": challenge.wca_id,
        "name": challenge.name,
        "city": challenge.city,
        "year": challenge.year,
        "phase": current,
        "changes_at": changes_at,
        "timezone": challenge.timezone,
        "total": len(challenge.roster) - 1,
        "played": run is not None,
        "run_status": run.status if run else None,
        "found_count": run.found_count if run else 0,
    }


################################################################################
#####  API  ####################################################################
################################################################################

def registered_only(view):
    """Inscrits à cette compétition seulement. Pour les autres, elle n'existe pas."""
    @wraps(view)
    def wrapper(request, wca_id):
        if not getattr(request.user, "is_authenticated", False):
            return Response({"error": "Connecte-toi avec ton compte WCA pour jouer."}, status=401)
        challenge = CompChallenge.objects.filter(wca_id=wca_id).first()
        if challenge is None or not is_registered(challenge, request.user):
            return Response({"error": "Ce jeu est réservé aux inscrits de la compétition."}, status=404)
        return view(request, challenge)
    return wrapper


@api_view(["GET"])
def my_comps(request):
    user, now = request.user, timezone.now()
    if not getattr(user, "is_authenticated", False):
        return Response([])
    recent = CompChallenge.objects.filter(starts_at__lte=now, ends_at__gt=now - timedelta(days=2))
    mine = [c for c in recent if now < shown_until(c) and is_registered(c, user)]
    runs = {run.challenge_id: run for run in CompRun.objects.filter(user=user, challenge__in=mine)}
    return Response([summary(c, runs.get(c.id), *phase(c, now)) for c in mine])


@api_view(["GET"])
@registered_only
def comp_state(request, challenge):
    run = CompRun.objects.filter(challenge=challenge, user=request.user).first()
    return Response(serialize_state(challenge, request.user, run, timezone.now()))


@api_view(["POST"])
@registered_only
def comp_guess(request, challenge):
    now, user = timezone.now(), request.user
    if phase(challenge, now)[0] != "open":
        return Response({"error": "Le jeu n'est ouvert que pendant la compétition.", "closed": True}, status=403)

    board = Board(challenge, user)
    guessed = board.people.get(str(request.data.get("wca_id")))
    if guessed is None:
        return Response({"error": "Cette personne n'est pas dans la liste."}, status=404)

    with transaction.atomic():
        run = CompRun.objects.select_for_update().filter(challenge=challenge, user=user).first()
        if run is None and guessed.wca_id != user.wca_id:
            CompRun.objects.get_or_create(challenge=challenge, user=user, defaults={"lives": RULES.max_lives})
            run = CompRun.objects.select_for_update().get(challenge=challenge, user=user)
        if run is None or guessed.wca_id in board.used(run):
            return Response({"error": "Ce cubeur a déjà été proposé."}, status=400)
        if run.status != BaseRun.STATUS_ACTIVE:
            return Response({"error": "Ta partie est terminée."}, status=409)
        result = play(run, board, guessed)
        run.save()
        gold = run.status == BaseRun.STATUS_COMPLETED
        badges.grant(user, badges.COMP_PREFIX + challenge.wca_id, badges.COMP_GOLD if gold else badges.COMP_PLAYED)

    ended = run.status != BaseRun.STATUS_ACTIVE
    return Response({
        **result,
        "run": serialize_run(run, board, over=False),
        # Fêtés en fin de partie, pour ne pas couper le jeu (sinon à la visite suivante)
        "new_badges": badges.new_badges(user) if ended else [],
    })


@api_view(["GET"])
@registered_only
def comp_leaderboard(request, challenge):
    """Le plus de cubeurs trouvés, puis le premier à y être arrivé."""
    runs = sorted(
        challenge.runs.select_related("user"),
        key=lambda run: (-run.found_count, run.level_reached_at or run.started_at),
    )
    return Response({
        "total": len(challenge.roster) - 1,
        "rows": [
            {
                "rank": rank,
                **player_card(run.user),
                "found_count": run.found_count,
                "completed": run.status == BaseRun.STATUS_COMPLETED,
                "is_me": run.user_id == request.user.id,
            }
            for rank, run in enumerate(runs, start=1)
        ],
    })
