"""
« Notoriété » d'un cubeur, partagée par :
- le tirage du Cubeur du jour (generate_daily_challenge) : probabilité = score ** exposant
- la difficulté progressive du mode infini (core/endless.py) : classement par score

Score = quatre parties additionnées :
1. Notoriété sur une épreuve : top 5 très connu, top 10 encore bien, au-delà presque rien.
   Le meilleur groupe d'épreuves compte en entier, puis x0.5, x0.25…
2. Polyvalence : chaque groupe ajoute quelques points, sans rendement décroissant
   (être 30e partout, c'est être fort).
3. Bonus n°1 français, compté une seule fois.
4. Expérience : nombre de compétitions et de médailles.

Classement utilisé : single pour les épreuves blind, moyenne pour les autres.
Les épreuves peu pratiquées comptent moins. Dans un groupe, on garde le résultat qui
rapporte le plus de POINTS, pas le meilleur rang (23e au 3BLD vaut mieux que 15e au 5BLD).
"""
from collections import defaultdict
from math import sqrt

from django.db.models import Max

from core.dates import today as paris_today
from core.events import event_counts
from core.models import Cubeur, CubeurRanking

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
    "fto": ["fto"],
}
GROUP_OF = {slug: group for group, slugs in EVENT_GROUPS.items() for slug in slugs}
SINGLE_EVENTS = set(EVENT_GROUPS["blind"])  # classées au single ; les autres à la moyenne

# Réglages
FAME_POINTS = 300          # points du 1er d'une épreuve
FAME_HALF_RANK = 9         # rang où il ne reste que la moitié de ces points
VERSATILITY_POINTS = 600   # plafond théorique, réparti entre tous les groupes
VERSATILITY_HALF_RANK = 50
NATIONAL_BEST_BONUS = 150
FULL_EVENT_SIZE = 300      # une épreuve compte en entier à partir de 300 classés
COMPETITION_POINTS = 60    # maximum, atteint à 100 compétitions
COMPETITION_FULL = 100
MEDAL_POINTS = 60          # maximum, atteint à 200 médailles
MEDAL_FULL = 200

# Cubeur du jour : plus l'exposant est grand, plus les cubeurs connus sortent souvent
CUBEUR_WEIGHT_EXPONENT = 1.75

# Jeu du jour et mode infini : il faut être au moins à ce rang dans une épreuve
# (annoncé dans « Comment jouer »)
DRAW_MAX_RANK = 80


def is_official_result(slug, result_type):
    """Vrai si ce classement est celui qu'on regarde pour cette épreuve."""
    return result_type == ("single" if slug in SINGLE_EVENTS else "average")


def event_factor(size):
    """Poids d'une épreuve selon son nombre de classés (1 à partir de FULL_EVENT_SIZE)."""
    return sqrt(min(1, size / FULL_EVENT_SIZE))


def counting_groups(day=None):
    """Groupes d'épreuves qui comptent à cette date (FTO à partir de…, Clock jusqu'à… : core/events.py)."""
    return {group for group, slugs in EVENT_GROUPS.items() if any(event_counts(slug, day) for slug in slugs)}


def base_score(ranks, sizes, competitions=0, medals=0, day=None):
    """
    ranks : {slug: rang national}, sizes : {slug: nombre de classés}, day : défaut aujourd'hui.
    Renvoie un score >= 1.
    """
    groups = counting_groups(day)
    fame = defaultdict(float)
    versatility = defaultdict(float)
    national_best = 0
    for slug, rank in ranks.items():
        group = GROUP_OF.get(slug)
        if group not in groups:
            continue
        factor = event_factor(sizes[slug])
        event_fame = factor * FAME_POINTS / (1 + ((rank - 1) / (FAME_HALF_RANK - 1)) ** 2)
        event_versatility = factor * VERSATILITY_POINTS / len(groups) / (1 + rank / VERSATILITY_HALF_RANK)
        fame[group] = max(fame[group], event_fame)
        versatility[group] = max(versatility[group], event_versatility)
        if rank == 1:
            national_best = max(national_best, factor)

    score = (
        sum(points * 0.5 ** i for i, points in enumerate(sorted(fame.values(), reverse=True)))
        + sum(versatility.values())
        + NATIONAL_BEST_BONUS * national_best
        + COMPETITION_POINTS * sqrt(min(1, competitions / COMPETITION_FULL))
        + MEDAL_POINTS * sqrt(min(1, medals / MEDAL_FULL))
    )
    return max(score, 1)


def event_sizes():
    """
    {slug: nombre de classés}, estimé par le plus grand rang national en base
    (seuls les cubeurs du top 100 d'une épreuve sont importés, mais avec tous leurs rangs).
    """
    rows = (
        CubeurRanking.objects
        .filter(cubeur__is_active=True, national_rank__isnull=False)
        .values_list("event__slug", "result_type")
        .annotate(size=Max("national_rank"))
        .order_by()
    )
    return {slug: size for slug, result_type, size in rows if is_official_result(slug, result_type)}


def scores_for(cubeur_ids):
    """{cubeur_id: score de notoriété}, en trois requêtes quel que soit le nombre de cubeurs."""
    day = paris_today()
    ranks = defaultdict(dict)
    sizes = event_sizes()
    rows = (
        CubeurRanking.objects
        .filter(cubeur_id__in=cubeur_ids, national_rank__isnull=False)
        .values_list("cubeur_id", "event__slug", "result_type", "national_rank")
    )
    for cubeur_id, slug, result_type, rank in rows:
        if is_official_result(slug, result_type):
            ranks[cubeur_id][slug] = rank
            sizes.setdefault(slug, rank)  # cubeur inactif seul classé sur l'épreuve

    cubeurs = Cubeur.objects.filter(id__in=cubeur_ids).values_list(
        "id", "competition_count", "gold_count", "silver_count", "bronze_count",
    )
    return {
        cid: base_score(ranks.get(cid, {}), sizes, competitions, gold + silver + bronze, day)
        for cid, competitions, gold, silver, bronze in cubeurs
    }


def drawable_cubeurs(day=None):
    """
    Cubeurs actifs à deviner (jeu du jour et mode infini) : DRAW_MAX_RANK ou mieux dans au moins une
    épreuve qui compte ce jour-là, au classement affiché dans la grille (single en blind, sinon moyenne).
    """
    rows = (
        CubeurRanking.objects
        .filter(cubeur__is_active=True, national_rank__lte=DRAW_MAX_RANK)
        .values_list("cubeur_id", "event__slug", "result_type")
    )
    ids = {cid for cid, slug, result_type in rows if is_official_result(slug, result_type) and event_counts(slug, day)}
    return Cubeur.objects.filter(is_active=True, id__in=ids)


def daily_weights(cubeurs):
    """Poids de tirage du Cubeur du jour, dans l'ordre de la liste reçue."""
    scores = scores_for([c.id for c in cubeurs])
    return [scores[c.id] ** CUBEUR_WEIGHT_EXPONENT for c in cubeurs]
