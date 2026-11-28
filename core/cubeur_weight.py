"""
« Notoriété » d'un cubeur, partagée par :
- le tirage du Cubeur du jour (generate_daily_challenge)
- la difficulté progressive du mode illimité (core/endless.py)

Principe : par groupe d'épreuves, le meilleur rang national donne 100 * 0.965^(rang-1) ;
les groupes sont additionnés avec des rendements décroissants (x1, x0.5, x0.25…)
pour ne pas sur-favoriser les généralistes.
"""
from collections import defaultdict

from core.models import CubeurRanking

EVENT_GROUPS = {
    "blind": ["333bf", "444bf", "555bf", "333mbf"],
    "big": ["555", "666", "777"],
    "333": ["333"],
    "222": ["222"],
    "444": ["444"],
    "oh": ["333oh"],
    "fm": ["333fm"],
    "clock": ["clock"],
    "minx": ["minx"],
    "pyram": ["pyram"],
    "skewb": ["skewb"],
    "sq1": ["sq1"],
}
CUBEUR_WEIGHT_EXPONENT = 2.0  # ajuste ce curseur pour contrôler l'écart top vs reste


def base_score(ranks_by_event):
    """ranks_by_event : {slug d'épreuve: meilleur rang national}. Renvoie un score >= 1."""
    group_scores = []
    for events in EVENT_GROUPS.values():
        group_ranks = [ranks_by_event[e] for e in events if e in ranks_by_event]
        if group_ranks:
            best_rank = min(group_ranks)
            group_scores.append(100 * (0.965 ** (best_rank - 1)))

    if not group_scores:
        return 1

    group_scores.sort(reverse=True)
    score = sum(s * (0.5 ** i) for i, s in enumerate(group_scores))
    return max(score, 1)


def cubeur_weight(cubeur):
    """Poids de tirage du Cubeur du jour (identique à l'ancien _cubeur_weight)."""
    rankings = CubeurRanking.objects.filter(cubeur=cubeur, national_rank__isnull=False).select_related("event")
    ranks_by_event = {r.event.slug: r.national_rank for r in rankings}
    return base_score(ranks_by_event) ** CUBEUR_WEIGHT_EXPONENT


def scores_for(cubeur_ids):
    """{cubeur_id: score de notoriété} en une seule requête (pour classer tous les cubeurs)."""
    ranks = defaultdict(dict)
    rows = (
        CubeurRanking.objects
        .filter(cubeur_id__in=cubeur_ids, national_rank__isnull=False)
        .values_list("cubeur_id", "event__slug", "national_rank")
    )
    for cubeur_id, slug, rank in rows:
        # single et average coexistent pour une même épreuve : on garde le meilleur des deux
        current = ranks[cubeur_id].get(slug)
        ranks[cubeur_id][slug] = rank if current is None else min(current, rank)
    return {cid: base_score(ranks.get(cid, {})) for cid in cubeur_ids}
