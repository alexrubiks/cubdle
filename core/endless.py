"""
Mode illimité (nom de code : endless) — logique de jeu.

Règles :
- une partie = une suite de cubeurs ; chaque cubeur trouvé fait passer au niveau suivant ;
- 10 vies au départ, -1 par mauvaise proposition, +1 par cubeur trouvé (max 10) ;
- la toute 1re proposition (le « starter ») est gratuite ; ratée, elle sert de ligne de départ au niveau 1 ;
- le cubeur trouvé devient la ligne de départ (« base ») du niveau suivant : gratuite,
  elle ne coûte pas de vie et ne compte pas pour les indices ;
- indices de lettres : 1re lettre après 3 erreurs sur le cubeur en cours, puis +1 toutes les 3 ;
- difficulté : on tire dans une fenêtre du classement de notoriété qui s'élargit et descend
  avec le niveau ;
- jetons de partie : 3 max, +1 par heure, recalculés à la volée (pas de cron).
"""
import random
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.core.cache import cache
from django.utils import timezone

from core.cubeur_weight import scores_for
from core.dates import LAUNCH_DATE
from core.models import Cubeur, EndlessPlayer

MAX_LIVES = 10
MAX_TOKENS = 3
TOKEN_REFILL = timedelta(hours=1)
HINT_FIRST_AT = 3
HINT_EVERY = 3

# Difficulté : au niveau L, on tire parmi les cubeurs classés [lo, hi[ par notoriété.
WINDOW_START = 20        # niveau 1 : les 20 plus connus
WINDOW_GROWTH = 15       # la fenêtre s'agrandit de 15 par niveau…
SLIDE_FROM_LEVEL = 6     # … et à partir du niveau 6 son début descend…
SLIDE_STEP = 10          # … de 10 places par niveau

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
    """Ids des cubeurs actifs, du plus connu au moins connu (mis en cache 10 min)."""
    order = cache.get(POPULARITY_CACHE_KEY)
    if order is None:
        ids = list(Cubeur.objects.filter(is_active=True).values_list("id", flat=True))
        scores = scores_for(ids)
        order = sorted(ids, key=lambda cid: (-scores[cid], cid))
        cache.set(POPULARITY_CACHE_KEY, order, POPULARITY_CACHE_SECONDS)
    return order


def level_window(level, total):
    """Bornes [lo, hi[ du classement de notoriété dans lesquelles on tire au niveau `level`."""
    hi = min(total, WINDOW_START + WINDOW_GROWTH * (level - 1))
    lo = max(0, (level - SLIDE_FROM_LEVEL + 1) * SLIDE_STEP) if level >= SLIDE_FROM_LEVEL else 0
    lo = min(lo, max(0, hi - WINDOW_START))  # la fenêtre garde au moins WINDOW_START cubeurs
    return lo, hi


def pick_target(level, exclude_ids=()):
    """Tire le cubeur à deviner pour ce niveau (jamais un cubeur déjà tiré dans la partie)."""
    order = popularity_order()
    exclude = set(exclude_ids)
    lo, hi = level_window(level, len(order))

    for pool in (order[lo:hi], order[lo:], order):  # repli si la fenêtre est épuisée
        candidates = [cid for cid in pool if cid not in exclude]
        if candidates:
            return Cubeur.objects.get(id=random.choice(candidates))
    return None


################################################################################
#####  JETONS  #################################################################
################################################################################

def get_player(user, now=None):
    now = now or timezone.now()
    player, _ = EndlessPlayer.objects.get_or_create(
        user=user, defaults={"tokens": MAX_TOKENS, "tokens_refreshed_at": now},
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
