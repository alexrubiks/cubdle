"""
Mode illimité (nom de code : endless) — règles communes à tous les jeux.

Quatre jeux, deux familles :
- « à grille » (core/endless_grid.py) : Cubeur et Compét. La 1re proposition (le « starter »)
  est gratuite et sert de ligne de départ ; ensuite, la réponse trouvée devient le départ du
  niveau suivant. Difficulté : fenêtre du classement de notoriété qui descend avec le niveau.
- « question » (core/endless_nr.py et core/endless_podium.py) : pas de starter. Difficulté =
  ancienneté : on tire parmi les N plus récents, et N grandit à chaque niveau.

Vies et indices : RULES. Une réponse ne tombe jamais deux fois dans une partie ; quand il n'en
reste plus aucune, la partie est terminée (STATUS_COMPLETED).
Jetons de partie : 3 max par jeu, +1 par heure, recalculés à la volée (pas de cron).
"""
import random
from dataclasses import dataclass
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.core.cache import cache
from django.utils import timezone

from core.cubeur_weight import drawable_cubeurs, scores_for
from core.dates import LAUNCH_DATE
from core.models import EndlessPlayer, EndlessRun


@dataclass(frozen=True)
class Rules:
    max_lives: int
    life_every: int     # une vie regagnée tous les N niveaux réussis
    hint_first_at: int  # 1re lettre après N erreurs sur le niveau…
    hint_every: int     # … puis une de plus toutes les N erreurs


RULES = {
    "cubeur": Rules(max_lives=10, life_every=1, hint_first_at=3, hint_every=3),
    "compet": Rules(max_lives=10, life_every=1, hint_first_at=3, hint_every=3),
    "podium": Rules(max_lives=10, life_every=5, hint_first_at=3, hint_every=3),
    "nr": Rules(max_lives=5, life_every=5, hint_first_at=2, hint_every=2),
}
DEFAULT_GAME = "cubeur"

MAX_TOKENS = 3
TOKEN_REFILL = timedelta(hours=1)

# Difficulté des jeux à grille : au niveau L, on tire dans [lo, hi[ du classement de notoriété.
WINDOW_START = 20        # niveau 1 : les 20 plus connus
WINDOW_STEP = 4          # la fin de la fenêtre descend de 4 places par niveau…
WINDOW_MAX = 40          # … et au-delà de 40 cubeurs, son début descend aussi

# Difficulté des jeux « question » : la fenêtre part toujours du plus récent
AGE_WINDOW_START = 20    # niveau 1 : les 20 plus récents
AGE_WINDOW_STEP = 20     # 20 plus anciens de plus à chaque niveau

# Badges : niveau à atteindre (pas à réussir) dans une partie pour chaque palier de BADGE_TIERS.
BADGE_STEPS = {
    "cubeur": (30, 50, 100, 200),
    "compet": (25, 50, 75, 150),
    "podium": (30, 50, 100, 200),
    "nr": (50, 100, 200, 500),
}
# Du moins bon au meilleur. « rainbow » est un badge caché, aussi donné à qui trouve tout.
BADGE_TIERS = ("bronze", "silver", "gold", "rainbow")

POPULARITY_CACHE_KEY = "endless:popularity"
POPULARITY_CACHE_SECONDS = 10 * 60


def launch_start():
    """1er instant du lancement (minuit, heure de Paris)."""
    return datetime.combine(LAUNCH_DATE, time.min, tzinfo=ZoneInfo("Europe/Paris"))


def counted(runs):
    """
    Parties qui comptent (classement, records, stats) : celles commencées à partir du lancement.
    Les parties d'essai des admins avant le lancement n'apparaissent nulle part.
    """
    return runs.filter(started_at__gte=launch_start())


################################################################################
#####  DIFFICULTÉ  #############################################################
################################################################################

def popularity_order():
    """Ids des cubeurs à deviner (les mêmes que le jeu du jour), du plus connu au moins connu (mis en cache 10 min)."""
    order = cache.get(POPULARITY_CACHE_KEY)
    if order is None:
        ids = list(drawable_cubeurs().values_list("id", flat=True))
        scores = scores_for(ids)
        order = sorted(ids, key=lambda cid: (-scores[cid], cid))
        cache.set(POPULARITY_CACHE_KEY, order, POPULARITY_CACHE_SECONDS)
    return order


def level_window(level, total):
    """Bornes [lo, hi[ du classement de notoriété dans lesquelles on tire au niveau `level`."""
    hi = min(total, WINDOW_START + WINDOW_STEP * (level - 1))
    return max(0, hi - WINDOW_MAX), hi


def pick_by_popularity(order, level, exclude_ids=()):
    """Tire un id dans la fenêtre du niveau, jamais un id exclu. None s'il ne reste rien."""
    exclude = set(exclude_ids)
    lo, hi = level_window(level, len(order))

    for pool in (order[lo:hi], order[lo:], order):  # repli si la fenêtre est épuisée
        candidates = [key for key in pool if key not in exclude]
        if candidates:
            return random.choice(candidates)
    return None


def pick_by_age(items, level, done):
    """
    items : [(clé, élément)] du plus récent au plus ancien ; done : clés déjà tirées.
    Renvoie un élément de la fenêtre du niveau, ou None s'il ne reste rien.
    """
    size = AGE_WINDOW_START + AGE_WINDOW_STEP * (level - 1)
    pool = [item for key, item in items[:size] if key not in done]
    if pool:
        return random.choice(pool)
    return next((item for key, item in items[size:] if key not in done), None)


################################################################################
#####  PARTIE (tous les jeux)  #################################################
################################################################################

def level_found(run):
    """Niveau réussi : niveau suivant, et vie regagnée selon les règles du jeu."""
    rules = RULES[run.game]
    run.found_count += 1
    run.level_reached_at = timezone.now()
    if run.found_count % rules.life_every == 0:
        run.lives = min(rules.max_lives, run.lives + 1)
    run.guesses = []


def complete(run):
    """Plus rien à deviner : partie terminée, invaincue."""
    run.status = EndlessRun.STATUS_COMPLETED
    run.ended_at = timezone.now()


def award_badge(run):
    """
    Donne le palier atteint par la partie s'il est meilleur que celui du joueur.
    Renvoie le nouveau palier, ou None si rien de nouveau. Pas de badge pour une partie en équipe.
    """
    if not isinstance(run, EndlessRun):
        return None
    if run.status == EndlessRun.STATUS_COMPLETED:
        tier = "rainbow"
    else:
        reached = sum(run.level >= step for step in BADGE_STEPS.get(run.game, ()))
        if not reached:
            return None
        tier = BADGE_TIERS[reached - 1]

    current = run.user.endless_badges.get(run.game)
    if current and BADGE_TIERS.index(current) >= BADGE_TIERS.index(tier):
        return None
    run.user.endless_badges = {**run.user.endless_badges, run.game: tier}
    run.user.save(update_fields=["endless_badges"])
    return tier


def tier_rank(tier):
    """Rang d'un palier (0 : pas de badge)."""
    return BADGE_TIERS.index(tier) + 1 if tier else 0


def badges_to_celebrate(user):
    """
    Badges gagnés dont le joueur n'a pas encore vu l'animation (gagnés avant qu'elle existe,
    ou page fermée trop tôt) : un par jeu, au meilleur palier.
    """
    pending = [
        (game, tier) for game in RULES
        if tier_rank(tier := user.endless_badges.get(game)) > tier_rank(user.celebrated_badges.get(game))
    ]
    result = []
    for game, tier in pending:
        runs = counted(EndlessRun.objects.filter(user=user, game=game))
        best = max(runs, key=lambda run: (run.status == EndlessRun.STATUS_COMPLETED, run.level), default=None)
        result.append({
            "game": game,
            "tier": tier,
            "level": best.level if best else BADGE_STEPS[game][tier_rank(tier) - 1],
            "status": best.status if best else EndlessRun.STATUS_LOST,
        })
    return result


def wrong_guess(run, key):
    """Mauvaise proposition : une vie en moins, partie perdue à zéro."""
    run.lives -= 1
    run.errors_total += 1
    run.guesses = run.guesses + [key]
    if run.lives <= 0:
        run.status = EndlessRun.STATUS_LOST
        run.ended_at = timezone.now()


################################################################################
#####  JETONS  #################################################################
################################################################################

def get_player(user, now=None, game=DEFAULT_GAME):
    now = now or timezone.now()
    player, _ = EndlessPlayer.objects.get_or_create(
        user=user, game=game, defaults={"tokens": MAX_TOKENS, "tokens_refreshed_at": now},
    )
    return player


def refresh_tokens(player, now=None):
    """Ajoute les jetons regagnés depuis la dernière recharge (sans sauvegarder)."""
    now = now or timezone.now()
    if player.tokens >= MAX_TOKENS:
        player.tokens = MAX_TOKENS
        player.tokens_refreshed_at = now
        return player

    gained = int((now - player.tokens_refreshed_at) / TOKEN_REFILL)
    if gained > 0:
        player.tokens = min(MAX_TOKENS, player.tokens + gained)
        if player.tokens >= MAX_TOKENS:
            player.tokens_refreshed_at = now
        else:
            player.tokens_refreshed_at += gained * TOKEN_REFILL  # on garde l'avancement en cours
    return player


def next_token_at(player):
    if player.tokens >= MAX_TOKENS:
        return None
    return player.tokens_refreshed_at + TOKEN_REFILL


def consume_token(player, now=None):
    """Dépense un jeton. Renvoie False s'il n'en reste aucun."""
    now = now or timezone.now()
    refresh_tokens(player, now)
    if player.tokens <= 0:
        return False
    if player.tokens >= MAX_TOKENS:
        player.tokens_refreshed_at = now  # la recharge démarre au premier jeton dépensé
    player.tokens -= 1
    return True
