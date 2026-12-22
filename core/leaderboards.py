"""
Calcul des points et des classements (par jeu, et général jour / semaine / mois).

Dans chaque jeu, un joueur marque entre 10 et 100 points selon le nombre de
joueurs qui ont fait strictement mieux que lui ce jour-là :

    points = 10 + 90 × (1 − nb de joueurs meilleurs / (N − 1))      (absent = 0)

- 100 si personne n'a fait mieux (même à plusieurs ex æquo), 10 si tout le
  monde a fait mieux. Même logique que le rang affiché (rang WCA).
- Seul joueur du jour : personne n'a fait mieux, donc 100.
- Cubeur et Compét : un coup de bol (1 essai) compte comme un Perfect (2 essais).
- Les parties jouées en décalé (is_late) ne comptent ni dans N ni au classement.

Le classement général additionne les points (jour = somme des jeux,
semaine / mois = somme des journées).
"""
import calendar
import math
from datetime import date, timedelta
from collections import defaultdict

from .dates import ARCHIVE_START, LAUNCH_DATE, today as paris_today
from .models import Score

# Sens de tri des scores : "asc" = plus petit est meilleur
GAME_SORT_ORDER = {
    "cubeur": "asc",
    "compet": "asc",
    "ranking": "asc",
    "podium": "asc",
    "nr": "asc",
    "location": "desc",
}

MIN_POINTS = 10
MAX_POINTS = 100

# Score plancher pour le calcul des rangs et des points : un coup de bol (1 essai)
# vaut un Perfect (2 essais), le Perfect ayant même plus de mérite.
SCORE_FLOOR = {"cubeur": 2, "compet": 2}


def effective_score(slug, score):
    floor = SCORE_FLOOR.get(slug)
    return max(score, floor) if floor is not None else score


def game_points(entries, order):
    """
    entries : liste de (clé, score) — scores déjà passés par effective_score().
    Renvoie {clé: (rang, points)}. Rang à la WCA (ex æquo au même rang).
    """
    n = len(entries)
    if n == 0:
        return {}

    # On ramène tout à "plus grand = meilleur"
    def strength(score):
        return -score if order == "asc" else score

    values = [strength(score) for _, score in entries]
    result = {}
    for key, score in entries:
        s = strength(score)
        better = sum(1 for v in values if v > s)
        share = 1.0 if n == 1 else 1 - better / (n - 1)
        # arrondi classique (32,5 -> 33), pas l'arrondi bancaire de round()
        points = math.floor(MIN_POINTS + (MAX_POINTS - MIN_POINTS) * share + 0.5)
        result[key] = (better + 1, points)
    return result


def ranks_from_totals(totals):
    """{clé: total} -> {clé: rang} (plus grand total = meilleur, ex æquo au même rang)."""
    values = list(totals.values())
    return {key: 1 + sum(1 for v in values if v > total) for key, total in totals.items()}


def period_bounds(period, day):
    if period == "day":
        return day, day
    if period == "week":
        start = day - timedelta(days=day.weekday())  # lundi
        return start, start + timedelta(days=6)
    if period == "month":
        last = calendar.monthrange(day.year, day.month)[1]
        return day.replace(day=1), day.replace(day=last)
    raise ValueError(f"Période inconnue : {period}")


def general_leaderboard(period, day, game=None):
    """Somme des points sur la période ; tous les jeux, ou un seul si `game` est donné."""
    start, end = period_bounds(period, day)
    start = max(start, ARCHIVE_START)  # rien avant le lancement de Cubdle

    slugs = [game] if game else list(GAME_SORT_ORDER)
    scores = (
        Score.objects
        .filter(date__gte=start, date__lte=end, is_late=False, game__slug__in=slugs)
        .select_related("user", "game")
    )

    # (jour, jeu) -> [(user_id, score)]
    groups = defaultdict(list)
    pseudos = {}
    supporters = {}
    creators = {}
    endless_badges = {}
    for s in scores:
        groups[(s.date, s.game.slug)].append((s.user_id, effective_score(s.game.slug, s.score)))
        pseudos[s.user_id] = s.user.pseudo
        supporters[s.user_id] = s.user.is_supporter
        creators[s.user_id] = s.user.is_creator
        endless_badges[s.user_id] = s.user.endless_badges

    totals = defaultdict(int)
    days_played = defaultdict(set)
    per_game = defaultdict(dict)  # utilisé pour la période "day"
    games_seen = set()

    for (d, slug), entries in groups.items():
        games_seen.add(slug)
        for user_id, (_, points) in game_points(entries, GAME_SORT_ORDER[slug]).items():
            totals[user_id] += points
            days_played[user_id].add(d)
            if period == "day":
                per_game[user_id][slug] = points

    ranks = ranks_from_totals(totals)
    rows = [
        {
            "user_id": user_id,
            "pseudo": pseudos[user_id],
            "is_supporter": supporters[user_id],
            "is_creator": creators[user_id],
            "endless_badges": endless_badges[user_id],
            "rank": ranks[user_id],
            "points": totals[user_id],
            "days_played": len(days_played[user_id]),
            **({"games": per_game[user_id]} if period == "day" else {}),
        }
        for user_id in totals
    ]
    rows.sort(key=lambda r: (r["rank"], r["pseudo"].lower()))

    return {
        "period": period,
        "game": game,
        "start": str(start),
        "end": str(end),
        "provisional": end >= paris_today(),
        "games": [slug for slug in GAME_SORT_ORDER if slug in games_seen],
        "rows": rows,
    }


# ── Couronne 👑 ────────────────────────────────────────────────────────────

def crowned_user_ids(day):
    """
    Gagnant(s) du classement général de la semaine qui précède celle de `day`
    (lundi -> dimanche). Les classements affichent la couronne des tenants
    actuels (day = aujourd'hui), quelle que soit la date consultée.
    """
    previous_week_day = period_bounds("week", day)[0] - timedelta(days=1)
    if previous_week_day < ARCHIVE_START:
        return set()
    rows = general_leaderboard("week", previous_week_day)["rows"]
    return {row["user_id"] for row in rows if row["rank"] == 1}


# ── Série 🔥 ───────────────────────────────────────────────────────────────

def required_games(day):
    """Jeux à terminer ce jour-là pour prolonger la série (le NR n'existe qu'après le lancement)."""
    return {slug for slug in GAME_SORT_ORDER if slug != "nr" or day >= LAUNCH_DATE}


# Période d'avant la maj de décembre, calculée une fois pour toutes
# (commande compute_streak_history) et enregistrée sur le joueur.
HISTORY_START = ARCHIVE_START
HISTORY_END = LAUNCH_DATE - timedelta(days=1)

# Podium du 14/11 : la 3e place était introuvable (bug d'affichage corrigé deux
# semaines plus tard). Pour la série, il est validé si le joueur a trouvé le 1er
# et le 2e. Ses essais de rattrapage sont mélangés à ceux du jour : tant pis,
# on « offre » le podium dans le doute.
PODIUM_BUG_DAY = date(2026, 11, 14)


def _runs(days):
    """Séries de jours consécutifs : [(premier jour, dernier jour, longueur), ...]."""
    runs = []
    for d in sorted(days):
        if runs and d - runs[-1][1] == timedelta(days=1):
            start, _, length = runs[-1]
            runs[-1] = (start, d, length + 1)
        else:
            runs.append((d, d, 1))
    return runs


def _podium_bug_day_validated(user_ids):
    """Joueurs ayant trouvé le 1er et le 2e du Podium du 14/11 (parmi user_ids)."""
    from .models import DailyChallenge, DailyProgress
    from .progress import get_podium_entries

    challenge = DailyChallenge.objects.filter(date=PODIUM_BUG_DAY).first()
    if challenge is None or challenge.podium_competition_id is None:
        return set()
    entries = get_podium_entries(challenge)
    first = {e.cubeur_id for e in entries if e.position == 1}
    second = {e.cubeur_id for e in entries if e.position == 2}
    if not first or not second:
        return set()

    validated = set()
    for user_id, guesses in DailyProgress.objects.filter(
        date=PODIUM_BUG_DAY, user_id__in=user_ids
    ).values_list("user_id", "podium_guesses"):
        found = {g.get("id") for g in (guesses or []) if isinstance(g, dict)}
        if found & first and found & second:
            validated.add(user_id)
    return validated


def history_complete_days(user_ids=None):
    """
    Jours complets d'avant décembre par joueur : {user_id: {dates}}.
    Complet = les 5 jeux joués le jour même (Score non « en décalé »),
    avec l'exception du Podium du 14/11 (voir PODIUM_BUG_DAY).
    """
    scores = Score.objects.filter(is_late=False, date__gte=HISTORY_START, date__lte=HISTORY_END)
    if user_ids is not None:
        scores = scores.filter(user_id__in=user_ids)

    rows = list(scores.values_list("user_id", "date", "game__slug"))
    if HISTORY_START <= PODIUM_BUG_DAY <= HISTORY_END:
        players = {user_id for user_id, _, _ in rows}
        rows += [(user_id, PODIUM_BUG_DAY, "podium") for user_id in _podium_bug_day_validated(players)]
    return _complete_days(rows)


def history_streaks(complete_days):
    """(report, meilleure) : série en cours au 30/11 au soir et meilleure série d'avant décembre."""
    runs = _runs(complete_days)
    carry = runs[-1][2] if runs and runs[-1][1] == HISTORY_END else 0
    best = max((length for _, _, length in runs), default=0)
    return carry, best


def _streak_from_complete(complete, today, carry=0, best_before=0):
    """Calcul pur de la série à partir des jours complets depuis LAUNCH_DATE (voir streak_for_user)."""
    today_done = today in complete
    current = 0
    day = today if today_done else today - timedelta(days=1)
    while day in complete:
        current += 1
        day -= timedelta(days=1)
    if day == HISTORY_END:  # la série remonte jusqu'au 1er décembre (ou on est le 1er décembre)
        current += carry

    best = best_before
    for start, _, length in _runs(complete):
        best = max(best, length + (carry if start == LAUNCH_DATE else 0))
    best = max(best, current)

    return {"current": current, "best": best, "today_done": today_done}


def _complete_days(rows):
    """[(user_id, date, slug), ...] -> {user_id: {jours complets}}"""
    played = defaultdict(lambda: defaultdict(set))
    for user_id, d, slug in rows:
        played[user_id][d].add(slug)
    return {
        user_id: {d for d, slugs in days.items() if required_games(d) <= slugs}
        for user_id, days in played.items()
    }


def streak_for_user(user, today=None):
    """
    Série = nombre de jours d'affilée où toutes les parties du jour ont été
    terminées LE JOUR MÊME (scores non "en décalé"). Tant qu'aujourd'hui n'est
    pas complet, la série de la veille reste en vie (today_done=False).

    Depuis la maj de décembre (LAUNCH_DATE), la série est calculée à chaque fois.
    Avant, elle a été calculée une fois pour toutes (compute_streak_history) :
    user.streak_carry = série en cours au 30/11 au soir, ajoutée si la série
    remonte sans trou jusqu'au 1er décembre ; user.streak_best_before = meilleure
    série d'avant décembre.
    """
    return streaks_for_users([user], today)[user.pk]


def streaks_for_users(users, today=None):
    """Séries de plusieurs joueurs en une seule requête : {user_id: {current, best, today_done}}."""
    today = today or paris_today()
    users = list(users)
    complete = _complete_days(
        Score.objects
        .filter(user__in=users, is_late=False, date__gte=LAUNCH_DATE, date__lte=today)
        .values_list("user_id", "date", "game__slug")
    )
    return {
        u.pk: _streak_from_complete(
            complete.get(u.pk, set()), today,
            getattr(u, "streak_carry", 0) or 0, getattr(u, "streak_best_before", 0) or 0,
        )
        for u in users
    }
