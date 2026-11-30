"""
Filet de sécurité inverse de score_repair : la progression doit refléter ce qui
est déjà acquis.

- Un jeu qui a un Score est terminé (le score est arrivé, la progression s'est perdue).
- Un Podium dont toutes les personnes ont été trouvées est terminé.

On ne fait que passer des « terminé » à True, jamais l'inverse.
"""
from core.models import DailyChallenge, Score
from core.progress import get_podium_entries
from core.score_repair import DONE_FIELD


def podium_complete(progress, challenge):
    """Toutes les personnes du podium ont été proposées (comparaison par identifiant)."""
    if challenge is None or challenge.podium_competition_id is None:
        return False
    podium_ids = {e.cubeur_id for e in get_podium_entries(challenge)}
    if not podium_ids:
        return False
    guessed = {g.get("id") for g in (progress.podium_guesses or []) if isinstance(g, dict)}
    return podium_ids <= guessed


def reconcile_done(progress, challenge=None, scored=None):
    """
    Met à jour (et enregistre) les « terminé » manquants. Renvoie les champs corrigés.
    scored : slugs des jeux qui ont un Score ce jour-là (calculé si absent).
    """
    if scored is None:
        scored = set(
            Score.objects.filter(user_id=progress.user_id, date=progress.date)
            .values_list("game__slug", flat=True)
        )
    changed = [
        field for slug, field in DONE_FIELD.items()
        if slug in scored and not getattr(progress, field)
    ]

    if not progress.podium_done and "podium_done" not in changed and progress.podium_guesses:
        if challenge is None:
            challenge = DailyChallenge.objects.filter(date=progress.date).first()
        if podium_complete(progress, challenge):
            changed.append("podium_done")

    for field in changed:
        setattr(progress, field, True)
    if changed:
        progress.save(update_fields=changed)
    return changed
