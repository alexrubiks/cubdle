"""
API de la page /admin (statistiques de jeu et gestion des joueurs).

Réservée aux comptes listés dans CUBDLE_ADMIN_WCA_IDS. Pour tout le monde
d'autre (connecté ou non), elle répond 404 comme si elle n'existait pas.
Les statistiques ne portent que sur les joueurs connectés (seuls présents en base)
et ignorent tout ce qui précède le lancement officiel (ARCHIVE_START).
"""
from collections import Counter, defaultdict
from datetime import datetime, time, timedelta
from functools import wraps

from django.conf import settings
from django.db.models import Count, Max, Min, Q
from django.http import Http404
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from core.dates import ARCHIVE_START, LAUNCH_DATE, parse_date, today as paris_today
from core.leaderboards import GAME_SORT_ORDER, period_bounds, streaks_for_users
from core.models import DailyProgress, EndlessPlayer, EndlessRun, OnlineTeam, Score, User
from core import endless
from core.endless import counted  # parties du mode infini commencées après le lancement
from core.pseudo import validate_pseudo

GAMES = list(GAME_SORT_ORDER)  # cubeur, compet, ranking, podium, nr, location
SERIES_DAYS = 30


def is_admin(user):
    return getattr(user, "is_authenticated", False) and user.wca_id in settings.CUBDLE_ADMIN_WCA_IDS


def has_early_access(user):
    """Accès anticipé aux nouveautés avant le lancement : admins et bêta-testeurs."""
    return is_admin(user) or (
        getattr(user, "is_authenticated", False) and user.wca_id in settings.CUBDLE_BETA_WCA_IDS
    )


def admin_only(view):
    @wraps(view)
    def wrapper(request, *args, **kwargs):
        if not is_admin(request.user):
            raise Http404  # même réponse qu'une page qui n'existe pas
        return view(request, *args, **kwargs)
    return wrapper


def is_perfect(slug, score, day):
    """Mêmes PERFECT que l'affichage des classements (le coup de bol compte aussi)."""
    if slug in ("cubeur", "compet"):
        return score <= 2
    if slug == "ranking":
        return score == (0 if day >= LAUNCH_DATE else 1)
    if slug == "podium":
        return score == 0
    if slug == "nr":
        return score == 1
    if slug == "location":
        return score >= 5000
    return False


################################################################################
#####  STATISTIQUES  ###########################################################
################################################################################

def compute_stats(period, day):
    start, end = period_bounds(period, day)
    start = max(start, ARCHIVE_START)
    end = min(end, paris_today())

    scores = list(
        Score.objects.filter(date__gte=start, date__lte=end).values(
            "user_id", "game__slug", "score", "date", "is_late",
        )
    )
    on_time = [s for s in scores if not s["is_late"]]

    # Nouveaux joueurs : date de création du compte, sinon date de leur tout premier score
    first_scores = dict(
        Score.objects.filter(date__gte=ARCHIVE_START).values("user_id").annotate(first=Min("date")).values_list("user_id", "first")
    )
    without_date = set(User.objects.filter(created_at__isnull=True).values_list("id", flat=True))
    new_players = set(
        User.objects.filter(created_at__date__gte=start, created_at__date__lte=end).values_list("id", flat=True)
    ) | {uid for uid, first in first_scores.items() if uid in without_date and start <= first <= end}

    # Par jeu : joueurs, score moyen, PERFECT, abandons (commencé sans terminer)
    by_game = defaultdict(list)
    for s in on_time:
        by_game[s["game__slug"]].append(s)

    progresses = DailyProgress.objects.filter(date__gte=start, date__lte=end, user__isnull=False)
    # « Terminé » = un Score existe (en direct ou rattrapé)
    scored = set(
        Score.objects.filter(date__gte=start, date__lte=end).values_list("user_id", "date", "game__slug")
    )
    abandoned = defaultdict(int)
    for p in progresses:
        for slug in GAMES:
            started = bool(getattr(p, "location_guess" if slug == "location" else f"{slug}_guesses", None))
            if started and (p.user_id, p.date, slug) not in scored:
                abandoned[slug] += 1

    per_game = []
    for slug in GAMES:
        entries = by_game.get(slug, [])
        per_game.append({
            "slug": slug,
            "players": len({e["user_id"] for e in entries}),
            "avg_score": round(sum(e["score"] for e in entries) / len(entries), 1) if entries else None,
            "perfects": sum(1 for e in entries if is_perfect(slug, e["score"], e["date"])),
            "abandoned": abandoned[slug],
        })

    runs = list(counted(EndlessRun.objects.filter(started_at__date__gte=start, started_at__date__lte=end)))
    per_endless_game = []
    for game in endless.RULES:
        game_runs = [run for run in runs if run.game == game]
        per_endless_game.append({
            "game": game,
            "runs": len(game_runs),
            "players": len({run.user_id for run in game_runs}),
            "best_level": max((run.level for run in game_runs), default=None),
        })

    seen_announcements = list(User.objects.values_list("seen_announcements", flat=True))
    return {
        "period": period,
        "start": start,
        "end": end,
        "totals": {
            "active_players": len({s["user_id"] for s in scores}),
            "games_completed": len(on_time),
            "late_games": len(scores) - len(on_time),
            "new_players": len(new_players),
            "endless_runs": len(runs),
            "endless_players": len({run.user_id for run in runs}),
        },
        # depuis le début, quelle que soit la période affichée
        "announcement_seen": sum("infinite_new_games" in seen for seen in seen_announcements),
        "profile_news_seen": sum("profile" in seen for seen in seen_announcements),
        "badges_news_seen": sum("badges" in seen for seen in seen_announcements),
        # joueurs ayant enregistré au moins un choix : cube, bannière ou badges affichés
        "profiles_customized": User.objects.filter(
            Q(avatar__isnull=False) | ~Q(banner_color="") | ~Q(banner_pattern="") | Q(shown_badges__isnull=False)
        ).count(),
        "per_game": per_game,
        "per_endless_game": per_endless_game,
        "series": daily_series(end),
        "hours": hourly_activity(end),
    }


def daily_series(end):
    """Joueurs actifs par jour (et par jeu) sur les 30 derniers jours jusqu'à `end`."""
    start = max(ARCHIVE_START, end - timedelta(days=SERIES_DAYS - 1))
    rows = (
        Score.objects.filter(date__gte=start, date__lte=end, is_late=False)
        .values("date", "game__slug")
        .annotate(n=Count("user_id", distinct=True))
    )
    players = dict(
        Score.objects.filter(date__gte=start, date__lte=end, is_late=False)
        .values("date").annotate(n=Count("user_id", distinct=True)).values_list("date", "n")
    )
    per_game = defaultdict(dict)
    for r in rows:
        per_game[r["date"]][r["game__slug"]] = r["n"]

    series, d = [], start
    while d <= end:
        series.append({"date": d, "players": players.get(d, 0), "games": per_game.get(d, {})})
        d += timedelta(days=1)
    return series


def hourly_activity(end):
    """
    Heures de jeu (heure de Paris) sur les 30 derniers jours jusqu'à `end` : pour chaque heure, le nombre
    de passages (un joueur actif dans cette heure, un jour donné, compte une fois) et de parties terminées.
    Défis du jour, anciens défis (heure où l'on a joué) et parties lancées en mode infini.
    """
    start = max(ARCHIVE_START, end - timedelta(days=SERIES_DAYS - 1))
    bounds = [timezone.make_aware(datetime.combine(day, time.min)) for day in (start, end + timedelta(days=1))]
    visits, games = set(), [0] * 24

    scores = Score.objects.filter(played_at__gte=bounds[0], played_at__lt=bounds[1], date__gte=ARCHIVE_START)
    for user_id, day, is_late, played_at in scores.values_list("user_id", "date", "is_late", "played_at"):
        played_at = timezone.localtime(played_at)
        # À l'heure mais enregistré bien plus tard : score réparé à la main, l'heure de jeu est inconnue
        if not is_late and played_at.date() - day > timedelta(days=1):
            continue
        visits.add((user_id, played_at.date(), played_at.hour))
        games[played_at.hour] += 1

    runs = counted(EndlessRun.objects.filter(started_at__gte=bounds[0], started_at__lt=bounds[1]))
    for user_id, started_at in runs.values_list("user_id", "started_at"):
        started_at = timezone.localtime(started_at)
        visits.add((user_id, started_at.date(), started_at.hour))

    players = Counter(hour for _, _, hour in visits)
    return [{"hour": hour, "players": players[hour], "games": games[hour]} for hour in range(24)]


@api_view(["GET"])
@admin_only
def admin_stats(request):
    period = request.query_params.get("period", "day")
    day = parse_date(request.query_params.get("date")) or paris_today()
    if period not in ("day", "week", "month"):
        return Response({"error": "Période inconnue."}, status=400)
    return Response(compute_stats(period, day))


################################################################################
#####  JOUEURS  ################################################################
################################################################################

def _endless(players, best):
    """Mode infini, un élément par jeu : jetons actuels (recharge comprise, rien n'est enregistré) et record."""
    tokens = {p.game: endless.refresh_tokens(p).tokens for p in players}
    return [
        {
            "game": game,
            "tokens": tokens.get(game, endless.MAX_TOKENS),
            "best_level": best[game] + 1 if game in best else None,
        }
        for game in endless.RULES
    ]


def serialize_user(user, played=None, best=None, players=(), streak=None):
    return {
        "id": user.id,
        "wca_id": user.wca_id,
        "pseudo": user.pseudo,
        "is_supporter": user.is_supporter,
        "is_creator": user.is_creator,
        "created_at": user.created_at,
        "days_played": (played or {}).get("days", 0),
        # En direct : au moins un score joué le jour J ; rattrapés : tous les scores en retard
        "days_live": (played or {}).get("live", 0),
        "days_late": (played or {}).get("days", 0) - (played or {}).get("live", 0),
        "last_played": (played or {}).get("last"),
        "endless": _endless(players, best or {}),
        "endless_max_tokens": endless.MAX_TOKENS,
        # Série 🔥 (même calcul que le badge des joueurs)
        "streak_current": (streak or {}).get("current", 0),
        "streak_best": (streak or {}).get("best", 0),
        "streak_today_done": (streak or {}).get("today_done", False),
    }


@api_view(["GET"])
@admin_only
def admin_users(request):
    q = request.query_params.get("q", "").strip()
    users = User.objects.all()
    if q:
        users = users.filter(pseudo__icontains=q) | users.filter(wca_id__icontains=q)

    played = {
        row["user_id"]: {"days": row["days"], "last": row["last"]}
        for row in Score.objects.filter(date__gte=ARCHIVE_START).values("user_id")
        .annotate(days=Count("date", distinct=True), last=Max("date"))
    }
    live = Score.objects.filter(date__gte=ARCHIVE_START, is_late=False).values("user_id") \
        .annotate(days=Count("date", distinct=True))
    for row in live:
        if row["user_id"] in played:
            played[row["user_id"]]["live"] = row["days"]
    best = defaultdict(dict)
    for row in counted(EndlessRun.objects.all()).values("user_id", "game").annotate(best=Max("found_count")).order_by():
        best[row["user_id"]][row["game"]] = row["best"]

    players = defaultdict(list)
    for player in EndlessPlayer.objects.all():
        players[player.user_id].append(player)
    users = list(users)
    streaks = streaks_for_users(users)
    rows = [
        serialize_user(u, played.get(u.id), best.get(u.id), players.get(u.id, ()), streaks.get(u.id))
        for u in users
    ]
    # les plus actifs d'abord, puis par pseudo
    rows.sort(key=lambda r: (-(r["days_played"]), r["pseudo"].lower()))
    return Response(rows)


@api_view(["PATCH"])
@admin_only
def admin_user_update(request, pk):
    user = User.objects.filter(pk=pk).first()
    if user is None:
        return Response({"error": "Joueur introuvable."}, status=404)

    fields = []
    if "is_supporter" in request.data:
        user.is_supporter = bool(request.data["is_supporter"])
        fields.append("is_supporter")
    if "pseudo" in request.data:
        pseudo, error = validate_pseudo(request.data["pseudo"])
        if error:
            return Response({"error": error}, status=400)
        user.pseudo = pseudo
        fields.append("pseudo")

    players = list(EndlessPlayer.objects.filter(user=user))
    if "endless_tokens" in request.data:
        try:
            tokens = int(request.data["endless_tokens"])
        except (TypeError, ValueError):
            return Response({"error": "Nombre de jetons invalide."}, status=400)
        if not 0 <= tokens <= endless.MAX_TOKENS:
            return Response({"error": f"Entre 0 et {endless.MAX_TOKENS} jetons."}, status=400)
        game = request.data.get("game")
        if game not in endless.RULES:
            return Response({"error": "Jeu inconnu."}, status=400)
        # la recharge repart de maintenant
        player = endless.get_player(user, game=game)
        player.tokens = tokens
        player.tokens_refreshed_at = timezone.now()
        player.save(update_fields=["tokens", "tokens_refreshed_at"])
        players = list(EndlessPlayer.objects.filter(user=user))

    if fields:
        user.save(update_fields=fields)
    return Response(serialize_user(user, players=players))


################################################################################
#####  ÉQUIPES (Coopération en ligne)  #########################################
################################################################################

@api_view(["GET"])
@admin_only
def admin_teams(request):
    """Équipes qui ont un nom, pour pouvoir en effacer un."""
    teams = OnlineTeam.objects.exclude(name="").prefetch_related("members").order_by("name")
    return Response([
        {"id": t.id, "name": t.name, "members": sorted((u.pseudo for u in t.members.all()), key=str.casefold)}
        for t in teams
    ])


@api_view(["DELETE"])
@admin_only
def admin_team_clear_name(request, pk):
    """Efface le nom de l'équipe (ses parties restent au classement) ; il redevient libre."""
    if not OnlineTeam.objects.filter(pk=pk).update(name="", name_key=None):
        return Response({"error": "Équipe introuvable."}, status=404)
    return Response({"cleared": True})
