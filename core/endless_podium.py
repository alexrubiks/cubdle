"""
Mode illimité « Podium » : une suite de podiums de championnats de France à compléter
(règles communes : core/endless.py). Difficulté = ancienneté du championnat.

- un niveau = toutes les personnes du podium (ex æquo compris) ;
- seule une personne hors du podium coûte une vie et compte pour les indices.

run.targets = clés « compétition:épreuve », run.guesses = ids des cubeurs proposés (bons et mauvais).
"""
from types import SimpleNamespace

from django.db.models import Count
from rest_framework.response import Response

from core import endless
from core.models import ChampionshipResult, Competition, Cubeur, EndlessRun, Event
from core.progress import get_podium_entries, get_podium_ranked_by, podium_display_score
from core.views import build_hint


def podiums_by_age():
    """[(clé, clé)] de tous les podiums jouables, du plus récent au plus ancien."""
    pairs = (
        ChampionshipResult.objects
        .filter(competition__is_championship=True, competition__date_from__isnull=False, best__gt=0)
        .values("competition_id", "event_id")
        .annotate(finalists=Count("id"))
        .filter(finalists__gte=3)
        .order_by("-competition__date_from", "-competition_id", "event_id")
    )
    keys = [f"{p['competition_id']}:{p['event_id']}" for p in pairs]
    return [(key, key) for key in keys]


class Podium:
    """Un podium chargé depuis sa clé (même forme qu'un défi du jour pour core/progress.py)."""

    def __init__(self, competition, event):
        self.competition = competition
        self.event = event
        challenge = SimpleNamespace(podium_competition=competition, podium_event=event)
        self.entries = get_podium_entries(challenge)
        self.ranked_by = get_podium_ranked_by(challenge)
        self.ids = {e.cubeur_id for e in self.entries}

    @property
    def title(self):
        return f"{self.event.name} — {self.competition.name}"

    def question(self):
        return {
            "event_id": self.event.slug,
            "event_name": self.event.name,
            "competition_name": self.competition.name,
            "positions": [e.position for e in self.entries],
            "ranked_by": self.ranked_by,
        }

    def rows(self, cubeur_ids):
        """Propositions affichées, dans l'ordre : place, score, et ligne du podium si trouvée."""
        cubeurs = Cubeur.objects.in_bulk(cubeur_ids)
        results = {
            r.cubeur_id: r for r in ChampionshipResult.objects.filter(
                competition=self.competition, event=self.event, cubeur_id__in=cubeur_ids)
        }
        slots = {e.cubeur_id: i for i, e in enumerate(self.entries)}
        rows = []
        for cid in cubeur_ids:
            if cid not in cubeurs:
                continue
            result = results.get(cid)
            score, score_type = podium_display_score(result, self.ranked_by) if result else (None, None)
            rows.append({
                "id": cid,
                "name": _name(cubeurs[cid]),
                "correct": cid in slots,
                "slot": slots.get(cid),
                "in_final": result is not None,
                "position": result.position if result else None,
                "score": score,
                "score_type": score_type,
            })
        return rows


def _name(cubeur):
    return f"{cubeur.first_name} {cubeur.last_name}"


def _load(key):
    competition_id, event_id = key.split(":")
    competition = Competition.objects.filter(id=competition_id).first()
    event = Event.objects.filter(id=event_id).first()
    if competition is None or event is None:
        return None
    podium = Podium(competition, event)
    return podium if podium.entries else None


def _draw(run):
    key = endless.pick_by_age(podiums_by_age(), run.level, set(run.targets))
    if key is None:
        return False
    run.targets = run.targets + [key]
    return True


start = _draw


def repair(run):
    """Podium supprimé de la base entre-temps : on en tire un autre. True si la partie a changé."""
    if _load(run.targets[-1]) is not None:
        return False
    run.guesses = []
    if not _draw(run):
        endless.complete(run)
    return True


def pick(run, request_data):
    """Vérifie une proposition sans la jouer : (cubeur, nom), ou la réponse HTTP d'erreur."""
    cubeur = Cubeur.objects.filter(id=request_data.get("cubeur_id")) \
        if str(request_data.get("cubeur_id", "")).isdigit() else Cubeur.objects.none()
    cubeur = cubeur.first()
    if cubeur is None:
        return Response({"error": "Cubeur introuvable."}, status=404)
    if cubeur.id in run.guesses:
        return Response({"error": "Ce cubeur a déjà été proposé."}, status=400)
    return cubeur, _name(cubeur)


def guess(run, request_data):
    """Joue une proposition (sans sauvegarder la partie). Renvoie la réponse HTTP sans la partie."""
    picked = pick(run, request_data)
    if isinstance(picked, Response):
        return picked
    cubeur, _ = picked

    podium = _load(run.targets[-1])
    if cubeur.id not in podium.ids:
        endless.wrong_guess(run, cubeur.id)
        return {"correct": False}

    run.guesses = run.guesses + [cubeur.id]
    if not podium.ids <= set(run.guesses):
        return {"correct": True}  # il reste des places à trouver

    finished = {
        "level": run.level,
        "question": podium.question(),
        "answer": {"name": podium.title},
        "attempts": len(run.guesses) - len(podium.ids),  # erreurs
        "rows": podium.rows(run.guesses),
    }
    run.history = run.history + [finished]
    endless.level_found(run)
    if not _draw(run):
        endless.complete(run)
    return {"correct": True, "finished": finished, "lives": run.lives, "new_badge": endless.award_badge(run)}


def serialize(run):
    rules = endless.RULES[run.game]
    chain = [{"name": lvl["answer"]["name"], "attempts": lvl["attempts"]} for lvl in run.history]
    if run.status == EndlessRun.STATUS_COMPLETED:
        return {"guesses": [], "question": None, "answer": None, "chain": chain}

    podium = _load(run.targets[-1])
    if podium is None:
        return {"guesses": [], "question": None, "answer": None, "chain": chain}

    if run.status == EndlessRun.STATUS_ACTIVE:
        errors = len(set(run.guesses) - podium.ids)
        return {
            "question": podium.question(),
            "guesses": podium.rows(run.guesses),
            # un indice par ligne du podium (même ordre que positions)
            "hint": [build_hint(_name(e.cubeur), errors, first_at=rules.hint_first_at, every=rules.hint_every)
                     for e in podium.entries],
            "exclude_ids": run.guesses,
        }
    missing = [e.cubeur_id for e in podium.entries if e.cubeur_id not in run.guesses]
    return {
        "question": podium.question(),
        # partie perdue : le podium complet, avec les places qui manquaient
        "guesses": podium.rows(run.guesses + missing),
        "answer": {
            "name": podium.title,
            "wca_id": podium.competition.wca_id,
            "event_id": podium.event.slug,
            "podium": [{"position": e.position, "name": _name(e.cubeur)} for e in podium.entries],
        },
        "chain": chain,
    }
