"""
Mode illimité « NR » : une suite de records de France dont il faut trouver l'auteur
(règles communes : core/endless.py). Difficulté = ancienneté du record.

run.targets = ids de NationalRecord, run.guesses = WCA IDs des mauvaises propositions.
"""
from rest_framework.response import Response

from core import endless
from core.models import EndlessRun, NationalRecord
from core.views import _nr_accepted_ids, _nr_holders, build_hint


def _key(record):
    """Records établis exactement en même temps : une seule question, plusieurs bonnes réponses."""
    return (record.event_id, record.record_type, record.value, record.competition_id)


def records_by_age():
    """[(clé, record)] : un record par question, du plus récent au plus ancien."""
    unique = {}
    for record in NationalRecord.objects.order_by("-date", "-id"):
        unique.setdefault(_key(record), record)
    return list(unique.items())


def _current(run):
    return NationalRecord.objects.filter(id=run.targets[-1]).first() if run.targets else None


def _question(record):
    """Ce que le joueur voit : jamais l'auteur ni la compétition."""
    return {
        "event_id": record.event_id,
        "event_name": record.event_name,
        "record_type": record.record_type,
        "value": record.value,
        "date": record.date.isoformat(),
    }


def _answer(record):
    return {"wca_id": record.wca_id, "name": record.name, "competition_name": record.competition_name}


def _draw(run):
    done = {_key(r) for r in NationalRecord.objects.filter(id__in=run.targets)}
    record = endless.pick_by_age(records_by_age(), run.level, done)
    if record is None:
        return False
    run.targets = run.targets + [record.id]
    return True


start = _draw


def repair(run):
    """Record supprimé de la base entre-temps : on en tire un autre. True si la partie a changé."""
    if _current(run) is not None:
        return False
    run.targets = run.targets[:-1]
    if not _draw(run):
        endless.complete(run)
    return True


def pick(run, request_data):
    """Vérifie une proposition sans la jouer : (WCA ID, nom), ou la réponse HTTP d'erreur."""
    wca_id = str(request_data.get("wca_id", "")).strip().upper()
    holders = _nr_holders()
    if wca_id not in holders:
        return Response({"error": "Personne inconnue."}, status=404)
    if wca_id in run.guesses:
        return Response({"error": "Cette personne a déjà été proposée."}, status=400)
    return wca_id, holders[wca_id]


def guess(run, request_data):
    """Joue une proposition (sans sauvegarder la partie). Renvoie la réponse HTTP sans la partie."""
    picked = pick(run, request_data)
    if isinstance(picked, Response):
        return picked
    wca_id, _ = picked
    holders = _nr_holders()

    record = _current(run)
    if wca_id not in _nr_accepted_ids(record):
        endless.wrong_guess(run, wca_id)
        return {"correct": False}

    finished = {
        "level": run.level,
        "question": _question(record),
        "answer": {**_answer(record), "wca_id": wca_id, "name": holders[wca_id]},
        "attempts": len(run.guesses) + 1,
        "wrong": [{"wca_id": g, "name": holders.get(g, g)} for g in run.guesses],
    }
    run.history = run.history + [finished]
    endless.level_found(run)
    if not _draw(run):
        endless.complete(run)
    return {"correct": True, "finished": finished, "lives": run.lives, "new_badge": endless.award_badge(run)}


def serialize(run):
    rules = endless.RULES[run.game]
    holders = _nr_holders()
    record = _current(run)
    data = {"guesses": [{"wca_id": g, "name": holders.get(g, g)} for g in run.guesses]}

    if run.status == EndlessRun.STATUS_ACTIVE:
        return {
            **data,
            "question": _question(record),
            "hint": build_hint(record.name, len(run.guesses),
                               first_at=rules.hint_first_at, every=rules.hint_every),
            "exclude_ids": run.guesses,
        }
    lost = record is not None and run.status != EndlessRun.STATUS_COMPLETED
    return {
        **data,
        "question": _question(record) if lost else None,
        "answer": _answer(record) if lost else None,
        "chain": [{"name": lvl["answer"]["name"], "attempts": lvl["attempts"]} for lvl in run.history],
    }
