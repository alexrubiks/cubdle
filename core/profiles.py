"""
Profil des joueurs : cube (avatar), bannière, badges et statistiques.

- Un cube = 9 couleurs (clés de COLORS), ligne par ligne. Tant que le joueur n'a rien choisi, on lui
  donne un damier de deux teintes proches, toujours le même (calculé depuis son ID WCA).
- Badges : le joueur en choisit trois au maximum, affichés sous son pseudo dans son profil
  (displayed_badges). Le premier est aussi affiché devant son pseudo partout ailleurs (name_badges).
  La couronne de la semaine prend sa place, c'est le front qui s'en charge
  (components/profile/PlayerBadges.jsx).
- Le dégradé en diagonale rouge -> bleu est réservé au créateur (is_royal).

Mêmes couleurs, motifs et règle du dégradé côté front : frontend/src/utils/profile.js.
"""
import hashlib
from collections import defaultdict

from django.core.cache import cache
from rest_framework.decorators import api_view
from rest_framework.response import Response

from core import badges as collection, endless
from core.admin_api import is_perfect
from core.dates import ARCHIVE_START, today as paris_today
from core.leaderboards import (
    general_leaderboard, GAME_SORT_ORDER, crowned_user_ids, effective_score, game_points, period_bounds, ranks_from_totals, streak_for_user,
)
from core.models import EndlessRun, Score, User

################################################################################
#####  CUBE ET BANNIÈRE  #######################################################
################################################################################

COLORS = (
    "rouge", "bordeaux", "orange", "marron", "jaune", "beige",
    "vert", "vert-fonce", "turquoise", "bleu-clair", "bleu", "bleu-fonce",
    "violet", "violet-fonce", "rose", "blanc", "gris", "gris-fonce",
)
PATTERNS = ("cases", "points", "uni")
DEFAULT_PATTERN = "cases"

# Cubes de départ : (coins et centre, arêtes), et l'inverse
STARTER_DUOS = (
    ("vert", "vert-fonce"), ("bleu-clair", "bleu"), ("bleu", "bleu-fonce"), ("violet", "violet-fonce"),
    ("rouge", "bordeaux"), ("rose", "violet"), ("orange", "marron"), ("jaune", "orange"),
    ("beige", "marron"), ("gris", "gris-fonce"), ("turquoise", "vert-fonce"), ("rose", "rouge"),
)

# Dégradé royal : une étape par diagonale. Les teintes proches comptent aussi.
ROYAL_CUBE = ["rouge", "orange", "jaune", "orange", "jaune", "vert", "jaune", "vert", "bleu-clair"]
ROYAL_STEPS = {
    "rouge": 0, "bordeaux": 0, "orange": 1, "jaune": 2, "vert": 3, "vert-fonce": 3,
    "bleu-clair": 4, "bleu": 4, "bleu-fonce": 4, "turquoise": 4,
}
ROYAL_ERROR = "Non, tu n'as pas le droit de faire ce motif car tu n'es pas le Grand Alexrubiks."


def is_royal(cube):
    """Vrai si le cube est le dégradé rouge -> bleu en diagonale, dans n'importe quel sens."""
    steps = [ROYAL_STEPS.get(color) for color in cube]
    directions = (
        lambda row, col: row + col, lambda row, col: 4 - row - col,
        lambda row, col: row + 2 - col, lambda row, col: 2 - row + col,
    )
    return any(steps == [step(i // 3, i % 3) for i in range(9)] for step in directions)


def default_cube(user):
    if user.is_creator:
        return list(ROYAL_CUBE)
    # sha256 et pas hash() : le même cube à chaque redémarrage du serveur
    n = int.from_bytes(hashlib.sha256(user.wca_id.encode()).digest()[:4], "big")
    a, b = STARTER_DUOS[n % len(STARTER_DUOS)]
    if n // len(STARTER_DUOS) % 2:
        a, b = b, a
    return [a, b] * 4 + [a]


def cube_of(user):
    return user.avatar or default_cube(user)


def banner_of(user):
    default = "bleu-fonce" if user.is_creator else default_cube(user)[1]
    return {"color": user.banner_color or default, "pattern": user.banner_pattern or DEFAULT_PATTERN}


################################################################################
#####  BADGES  #################################################################
################################################################################

MAX_DISPLAYED_BADGES = 3


def owned_badges(user):
    """Tous les badges gagnés : créateur, soutien, modes infinis du meilleur palier au moins bon, puis collection."""
    badges = [
        {"key": key, "type": key}
        for key, owned in (("creator", user.is_creator), ("supporter", user.is_supporter)) if owned
    ]
    won = sorted(
        user.endless_badges.items(),
        key=lambda item: (-endless.BADGE_TIERS.index(item[1]), list(endless.RULES).index(item[0])),
    )
    badges += [{"key": game, "type": "endless", "game": game, "tier": tier} for game, tier in won]
    return badges + collection.owned_collection(user)


def displayed_badges(user):
    """Badges affichés dans le profil, dans l'ordre choisi (sans choix : les trois premiers gagnés)."""
    owned = owned_badges(user)
    if user.shown_badges is None:
        return owned[:MAX_DISPLAYED_BADGES]
    by_key = {b["key"]: b for b in owned}
    return [by_key[key] for key in user.shown_badges if key in by_key][:MAX_DISPLAYED_BADGES]


def name_badges(user):
    """Badge devant le pseudo : le premier des badges affichés (liste vide s'il n'y en a pas)."""
    return displayed_badges(user)[:1]


def player_card(user):
    """Ce qu'il faut pour afficher un joueur dans une liste."""
    return {
        "user_id": user.id,
        "pseudo": user.pseudo,
        "badges": name_badges(user),
    }


################################################################################
#####  STATISTIQUES  ###########################################################
################################################################################

VICTORIES_CACHE_KEY = "profiles:victories"
VICTORIES_CACHE_SECONDS = 10 * 60


def compute_victories(today):
    """
    {user_id: {"games": {jeu: n}, "days": n, "weeks": n}} : nombre de 1res places par jeu, au général du
    jour et au général de la semaine. Mêmes règles que les classements (core/leaderboards.py) : ex æquo
    tous comptés, parties en décalé ignorées. Le jour et la semaine en cours ne comptent pas encore.
    """
    groups = defaultdict(list)
    scores = Score.objects.filter(
        date__gte=ARCHIVE_START, date__lt=today, is_late=False, game__slug__in=GAME_SORT_ORDER,
    ).values_list("date", "game__slug", "user_id", "score")
    for day, slug, user_id, score in scores:
        groups[(day, slug)].append((user_id, effective_score(slug, score)))

    victories = defaultdict(lambda: {"games": defaultdict(int), "days": 0, "weeks": 0})
    this_week = period_bounds("week", today)[0]
    days = defaultdict(lambda: defaultdict(int))
    weeks = defaultdict(lambda: defaultdict(int))
    for (day, slug), entries in groups.items():
        week = period_bounds("week", day)[0]
        for user_id, (rank, points) in game_points(entries, GAME_SORT_ORDER[slug]).items():
            if rank == 1:
                victories[user_id]["games"][slug] += 1
            days[day][user_id] += points
            if week < this_week:
                weeks[week][user_id] += points

    for key, periods in (("days", days), ("weeks", weeks)):
        for totals in periods.values():
            for user_id, rank in ranks_from_totals(totals).items():
                if rank == 1:
                    victories[user_id][key] += 1
    return {uid: {**v, "games": dict(v["games"])} for uid, v in victories.items()}


def victories_of(user):
    today = paris_today()
    key = f"{VICTORIES_CACHE_KEY}:{today}"
    everyone = cache.get(key)
    if everyone is None:
        everyone = compute_victories(today)
        cache.set(key, everyone, VICTORIES_CACHE_SECONDS)
    return everyone.get(user.id, {"games": {}, "days": 0, "weeks": 0})


def today_rank(user):
    """Place actuelle au classement général du jour (provisoire), ou None si le joueur n'y est pas encore."""
    rows = general_leaderboard("day", paris_today())["rows"]
    return next((row["rank"] for row in rows if row["user_id"] == user.id), None)


def endless_progress(user):
    """
    Par mode infini : meilleur niveau (le même que dans les classements), palier gagné et prochain palier.
    `next` : prochain palier et niveau à atteindre ; None après l'or (l'arc-en-ciel est secret).
    """
    levels = {}
    for run in endless.counted(EndlessRun.objects.filter(user=user, found_count__gt=0)):
        levels[run.game] = max(levels.get(run.game, 0), run.level)

    progress = []
    for game in endless.RULES:
        tier = user.endless_badges.get(game)
        rank = endless.tier_rank(tier)
        upcoming = None
        if rank < endless.BADGE_TIERS.index("rainbow"):
            upcoming = {"tier": endless.BADGE_TIERS[rank], "level": endless.BADGE_STEPS[game][rank]}
        progress.append({"game": game, "level": levels.get(game), "tier": tier, "next": upcoming})
    return progress


def serialize_profile(user, viewer_id=None):
    collection.ensure_computed(user)
    scores = list(
        Score.objects.filter(user=user, date__gte=ARCHIVE_START)
        .values_list("date", "game__slug", "score", "is_late")
    )
    first_day = min((day for day, *_ in scores), default=None)
    created = user.created_at.date() if user.created_at else None
    victories = victories_of(user)
    return {
        **player_card(user),
        "avatar": cube_of(user),
        "banner": banner_of(user),
        "shown_badges": displayed_badges(user),
        "owned_badges": owned_badges(user),
        "crowned": user.id in crowned_user_ids(paris_today()),
        "is_me": user.id == viewer_id,
        # pour « Cube de départ » dans la personnalisation
        **({"default_avatar": default_cube(user)} if user.id == viewer_id else {}),
        "since": min((d for d in (first_day, created) if d), default=None),
        "stats": {
            "days_played": len({day for day, *_ in scores}),
            "best_streak": streak_for_user(user)["best"],
            "perfects": sum(not late and is_perfect(slug, score, day) for day, slug, score, late in scores),
            "weeks_won": victories["weeks"],
        },
        "top1": {
            "games": {slug: victories["games"].get(slug, 0) for slug in GAME_SORT_ORDER},
            "total": sum(victories["games"].values()),
            "days": victories["days"],
            "today_rank": today_rank(user),
        },
        "endless": endless_progress(user),
    }


################################################################################
#####  API  ####################################################################
################################################################################

@api_view(["GET"])
def player_profile(request, pk):
    """Profil public d'un joueur (jamais son ID WCA)."""
    user = User.objects.filter(pk=pk).first()
    if user is None:
        return Response({"error": "Joueur introuvable."}, status=404)
    return Response(serialize_profile(user, getattr(request.user, "id", None)))


def _clean(user, data):
    """(champs à enregistrer, None), ou (None, message d'erreur). null = revenir au choix par défaut."""
    fields = {}
    if "avatar" in data:
        cube = data["avatar"]
        if cube is not None:
            if not isinstance(cube, list) or len(cube) != 9 or any(c not in COLORS for c in cube):
                return None, "Cube invalide."
            if is_royal(cube) and not user.is_creator:
                return None, ROYAL_ERROR
        fields["avatar"] = None if cube == default_cube(user) else cube
    for key, field, choices in (("banner_color", "banner_color", COLORS), ("banner_pattern", "banner_pattern", PATTERNS)):
        if key in data:
            if data[key] is not None and data[key] not in choices:
                return None, "Bannière invalide."
            fields[field] = data[key] or ""
    if "shown_badges" in data:
        shown = data["shown_badges"]
        if shown is not None:
            owned = {b["key"] for b in owned_badges(user)}
            if not isinstance(shown, list) or any(not isinstance(k, str) or k not in owned for k in shown):
                return None, "Badge invalide."
            if len(shown) > MAX_DISPLAYED_BADGES or len(set(shown)) != len(shown):
                return None, "Trois badges au maximum."
        fields["shown_badges"] = shown
    return fields, None


@api_view(["PATCH"])
def update_profile(request):
    """Personnalisation : {avatar?, banner_color?, banner_pattern?, shown_badges?}. Renvoie le profil à jour."""
    user = request.user
    if not getattr(user, "is_authenticated", False):
        return Response({"error": "Connexion requise."}, status=401)
    fields, error = _clean(user, request.data)
    if error:
        return Response({"error": error}, status=400)
    for field, value in fields.items():
        setattr(user, field, value)
    if fields:
        user.save(update_fields=list(fields))
    return Response(serialize_profile(user, user.id))
