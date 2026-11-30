"""
Filet de sécurité inverse de score_repair : la progression doit refléter ce qui
est déjà acquis.

- Un jeu qui a un Score est terminé (le score est arrivé, la progression s'est perdue).
- Un Podium dont toutes les personnes ont été trouvées est terminé.

On ne fait que passer des « terminé » à True, jamais l'inverse.
"""
from core.models import ChampionshipResult, DailyChallenge, Score
from core.progress import get_podium_entries, get_podium_ranked_by, podium_display_score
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


def refresh_podium_scores(progress, challenge):
    """
    Propositions de Podium enregistrées avant le correctif des formats de finale
    (27/11) : moyenne figée à 0 en Best of, sans type -> affichées « DNF ».
    On recalcule score et type comme lors d'une proposition. Renvoie True si modifié.
    """
    guesses = progress.podium_guesses or []
    stale = [
        g for g in guesses
        if isinstance(g, dict) and g.get("id") is not None
        and (g.get("score_type") is None or (g.get("score") or 0) <= 0)
    ]
    if not stale or challenge is None or challenge.podium_competition_id is None:
        return False

    ranked_by = get_podium_ranked_by(challenge)
    results = {
        r.cubeur_id: r
        for r in ChampionshipResult.objects.filter(
            competition_id=challenge.podium_competition_id,
            event_id=challenge.podium_event_id,
            cubeur_id__in=[g["id"] for g in stale],
        )
    }
    changed = False
    for g in stale:
        result = results.get(g["id"])
        if result is None:  # pas en finale : pas de score à afficher
            continue
        score, score_type = podium_display_score(result, ranked_by)
        if g.get("score") != score or g.get("score_type") != score_type:
            g["score"], g["score_type"] = score, score_type
            changed = True
    return changed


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

    if progress.podium_guesses:
        if challenge is None:
            challenge = DailyChallenge.objects.filter(date=progress.date).first()
        if not progress.podium_done and "podium_done" not in changed and podium_complete(progress, challenge):
            changed.append("podium_done")

    for field in changed:
        setattr(progress, field, True)
    # Scores de Podium figés par l'ancien calcul (« DNF » en Best of)
    if progress.podium_guesses and refresh_podium_scores(progress, challenge):
        changed.append("podium_guesses")
    if changed:
        progress.save(update_fields=changed)
    return changed
