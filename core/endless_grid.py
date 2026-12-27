"""
Mode illimité, jeux à grille : Cubeur et Compét (règles : core/endless.py).

- la toute 1re proposition (le « starter ») est gratuite ; la réponse n'est tirée qu'ensuite,
  et ne peut jamais être le starter ;
- la réponse trouvée devient la ligne de départ du niveau suivant : elle est gratuite, ne coûte
  pas de vie et ne compte pas pour les indices.

run.targets = ids de toutes les réponses tirées (la dernière est celle à trouver).
"""
from dataclasses import dataclass
from typing import Callable

from django.core.cache import cache
from rest_framework.response import Response

from core import endless
from core.dates import today as paris_today
from core.models import Competition, Cubeur, EndlessRun
from core.views import build_hint, competition_comparison, cubeur_comparison

COMPET_CACHE_KEY = "endless:compet_popularity"

# Compét : notoriété = récence + taille + bonus championnat
COMPET_RECENCY_POINTS = 100
COMPET_HALF_LIFE_YEARS = 4      # une compét d'il y a 4 ans garde la moitié de ses points de récence
COMPET_SIZE_POINTS = 40         # maximum, atteint à COMPET_FULL_SIZE participants
COMPET_FULL_SIZE = 150
COMPET_CHAMPIONSHIP_BONUS = 30


def competition_score(competition, today):
    years = max(0, (today - competition.date_from).days) / 365.25
    return (
        COMPET_RECENCY_POINTS * 0.5 ** (years / COMPET_HALF_LIFE_YEARS)
        + COMPET_SIZE_POINTS * min(1, competition.participant_count / COMPET_FULL_SIZE) ** 0.5
        + COMPET_CHAMPIONSHIP_BONUS * competition.is_championship
    )


def competition_order():
    """Ids des compétitions passées, de la plus connue à la moins connue (en cache 10 min)."""
    order = cache.get(COMPET_CACHE_KEY)
    if order is None:
        today = paris_today()
        competitions = Competition.objects.filter(participant_count__gt=0, date_from__lte=today)
        ranked = sorted(competitions, key=lambda c: (-competition_score(c, today), c.id))
        order = [c.id for c in ranked]
        cache.set(COMPET_CACHE_KEY, order, endless.POPULARITY_CACHE_SECONDS)
    return order


@dataclass(frozen=True)
class GridGame:
    model: type
    guess_param: str
    starter_field: str
    order: Callable     # ids du plus connu au moins connu
    name: Callable
    compare: Callable
    card: Callable      # fiche de la réponse, montrée une fois trouvée ou perdue
    unknown: str
    repeated: str


GAMES = {
    "cubeur": GridGame(
        model=Cubeur,
        guess_param="cubeur_id",
        starter_field="starter",
        order=endless.popularity_order,
        name=lambda c: f"{c.first_name} {c.last_name}",
        compare=cubeur_comparison,
        card=lambda c: {"wca_id": c.wca_id, "avatar_url": c.avatar_url},
        unknown="Cubeur introuvable.",
        repeated="Ce cubeur a déjà été proposé.",
    ),
    "compet": GridGame(
        model=Competition,
        guess_param="competition_id",
        starter_field="starter_competition",
        order=competition_order,
        name=lambda c: c.name,
        compare=competition_comparison,
        card=lambda c: {"wca_id": c.wca_id},
        unknown="Compétition introuvable.",
        repeated="Cette compétition a déjà été proposée.",
    ),
}


def _card(game, item):
    return {"id": item.id, "name": game.name(item), **game.card(item)}


def _row(game, item, target, kind="guess"):
    """kind : base (ligne de départ) | guess (mauvaise proposition) | found (réponse trouvée)."""
    return {"id": item.id, "name": game.name(item), "kind": kind, "comparison": game.compare(item, target)}


def _starter_id(run):
    return getattr(run, f"{GAMES[run.game].starter_field}_id")


def _base_id(run):
    """Ligne de départ du niveau : la réponse précédente, ou le starter au niveau 1."""
    return run.targets[-2] if len(run.targets) > 1 else _starter_id(run)


def _used_ids(run):
    """Ne peuvent plus être proposés : starter, réponses déjà trouvées, propositions du niveau."""
    return {i for i in (*run.guesses, *run.targets[:-1], _starter_id(run)) if i}


def _load(run):
    """(réponse, départ, propositions du niveau), en une requête."""
    items = GAMES[run.game].model.objects.in_bulk({i for i in (*run.targets[-1:], _base_id(run), *run.guesses) if i})
    return (
        items.get(run.targets[-1]) if run.targets else None,
        items.get(_base_id(run)),
        [items[i] for i in run.guesses if i in items],
    )


def _level_rows(game, target, base, guesses):
    return ([_row(game, base, target, "base")] if base else []) + [_row(game, g, target) for g in guesses]


def _draw(run):
    """Tire la réponse du niveau (jamais le starter ni une ancienne réponse). False s'il n'en reste pas."""
    game = GAMES[run.game]
    key = endless.pick_by_popularity(game.order(), run.level, {*run.targets, _starter_id(run)})
    if key is None:
        return False
    run.targets = run.targets + [key]
    if run.game == "cubeur":  # gardés pour l'admin Django
        run.base_id = _base_id(run)
        run.target_id = key
    return True


def start(run):
    """Rien à tirer : on attend le starter. Renvoie False si le jeu n'a aucune réponse possible."""
    return bool(GAMES[run.game].order())


def repair(run):
    """Réponse supprimée de la base entre-temps : on en tire une autre. Renvoie True si la partie a changé."""
    if not run.targets or GAMES[run.game].model.objects.filter(id=run.targets[-1]).exists():
        return False
    removed = run.targets[-1]
    run.targets = run.targets[:-1]
    if not _draw(run):
        run.targets = run.targets + [removed]
        endless.complete(run)
    return True


def pick(run, request_data):
    """Vérifie une proposition sans la jouer : (élément, nom), ou la réponse HTTP d'erreur."""
    game = GAMES[run.game]
    try:
        guessed = game.model.objects.get(id=int(request_data.get(game.guess_param)))
    except (TypeError, ValueError, game.model.DoesNotExist):
        return Response({"error": game.unknown}, status=404)

    if guessed.id in _used_ids(run):
        return Response({"error": game.repeated}, status=400)
    return guessed, game.name(guessed)


def guess(run, request_data):
    """Joue une proposition (sans sauvegarder la partie). Renvoie la réponse HTTP sans la partie."""
    game = GAMES[run.game]
    picked = pick(run, request_data)
    if isinstance(picked, Response):
        return picked
    guessed, _ = picked

    if run.awaiting_starter:
        setattr(run, game.starter_field, guessed)
        if not _draw(run):
            return Response({"error": "Aucune réponse disponible."}, status=503)
        return {"correct": False, "starter": True}

    target, base, guesses = _load(run)
    if guessed.id != target.id:
        endless.wrong_guess(run, guessed.id)
        return {"correct": False, "guess": _row(game, guessed, target)}

    found_row = _row(game, guessed, target, "found")
    # Niveau archivé avec ses cases, pour réafficher la partie sans tout recalculer
    run.history = run.history + [{
        "level": run.level,
        "target": {"id": target.id, "name": game.name(target)},
        "attempts": len(run.guesses) + 1,
        "rows": _level_rows(game, target, base, guesses) + [found_row],
    }]
    endless.level_found(run)
    if not _draw(run):
        endless.complete(run)
    return {
        "correct": True, "guess": found_row, "found": _card(game, target),
        "lives": run.lives, "new_badge": endless.award_badge(run),
    }


def serialize(run):
    game = GAMES[run.game]
    rules = endless.RULES[run.game]
    target, base, guesses = _load(run)

    if run.status == EndlessRun.STATUS_ACTIVE:
        return {
            "awaiting_starter": run.awaiting_starter,
            "base": _row(game, base, target, "base") if base and target else None,
            "guesses": [_row(game, g, target) for g in guesses] if target else [],
            "hint": build_hint(game.name(target), len(run.guesses),
                               first_at=rules.hint_first_at, every=rules.hint_every) if target else "",
            # pour l'autocomplete (jamais la réponse en cours !)
            "exclude_ids": sorted(_used_ids(run)),
        }

    data = {
        "awaiting_starter": False,
        "answer": _card(game, target) if target else None,
        # « Antoine Bertrand (2) » : essais = mauvaises propositions + la bonne
        "chain": [{"name": lvl["target"]["name"], "attempts": lvl["attempts"]} for lvl in run.history],
    }
    if target and run.status != EndlessRun.STATUS_COMPLETED:
        # niveau perdu, pour « afficher la partie »
        data["last_level"] = {
            "level": run.level,
            "target": {"id": target.id, "name": game.name(target)},
            "rows": _level_rows(game, target, base, guesses),
        }
    return data
