"""
Notifications (Web Push) : rappel du jour et série en danger.

- chaque appareil s'abonne depuis les Paramètres (PushSubscription) ;
- les réglages sont communs aux appareils du joueur (NotificationSettings) ;
- la commande send_notifications (cron) envoie ce qui est dû (send_due_notifications).
"""
import base64
import json
import logging
from datetime import datetime, time, timedelta
from functools import lru_cache
from urllib.parse import urlsplit

from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from django.conf import settings
from django.db.models import Q
from django.utils import timezone
from py_vapid import Vapid
from pywebpush import WebPushException, webpush
from requests import RequestException
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .leaderboards import required_games, streaks_for_users
from .models import DailyChallenge, NotificationSettings, PushSubscription, Score

logger = logging.getLogger(__name__)

# Une notification part au plus tard 2 h après l'heure choisie (cron en retard, serveur
# coupé...) : au-delà, on attend le lendemain.
SEND_WINDOW = timedelta(hours=2)
SEND_TIMEOUT = 10  # secondes, pour que le cron se termine toujours
MIN_STREAK = 2     # en dessous, pas de série à sauver
MAX_DEVICES = 10   # par joueur ; au-delà, le plus ancien est oublié

# Heures proposées : toutes les demi-heures de 7:00 à 23:00
FIRST_TIME, LAST_TIME = time(7, 0), time(23, 0)

# Services push des navigateurs. Le serveur envoie une requête à l'adresse donnée par le
# navigateur : on n'accepte que celles-ci, pour qu'on ne puisse pas lui faire appeler autre chose.
PUSH_HOSTS = ("fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com")
PUSH_HOST_SUFFIXES = (".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com")


# ── Envoi ──────────────────────────────────────────────────────────────────

@lru_cache(maxsize=1)
def _public_key(private_key):
    point = Vapid.from_string(private_key).public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    return base64.urlsafe_b64encode(point).rstrip(b"=").decode()


def public_key():
    """Clé publique donnée aux navigateurs, déduite de la clé privée (None si non configurée)."""
    return _public_key(settings.VAPID_PRIVATE_KEY) if settings.VAPID_PRIVATE_KEY else None


def send_push(subscription, message, ttl=3600):
    """Envoie {title, body, url, tag} à un appareil. True si accepté ; un abonnement expiré est supprimé."""
    try:
        webpush(
            {
                "endpoint": subscription.endpoint,
                "keys": {"p256dh": subscription.p256dh, "auth": subscription.auth},
            },
            data=json.dumps(message),
            vapid_private_key=settings.VAPID_PRIVATE_KEY,
            vapid_claims={"sub": settings.VAPID_CONTACT},  # modifié par webpush : un nouveau à chaque envoi
            ttl=ttl,
            timeout=SEND_TIMEOUT,
        )
        return True
    except WebPushException as error:
        if error.status_code in (404, 410):
            subscription.delete()
        else:
            logger.warning("Notification refusée (%s) : %s", error.status_code, error.message)
    except (RequestException, ValueError) as error:  # réseau, ou clés invalides
        logger.warning("Notification non envoyée : %s", error)
    return False


# ── Quoi envoyer, à qui ────────────────────────────────────────────────────

def daily_message(remaining):
    if remaining == 1:
        body = "Il te reste 1 jeu à faire aujourd'hui."
    else:
        body = f"Il te reste {remaining} jeux à faire aujourd'hui."
    return {"title": "Les défis du jour t'attendent", "body": body, "url": "/", "tag": "daily"}


def streak_message(streak, remaining):
    games = "1 jeu" if remaining == 1 else f"{remaining} jeux"
    return {
        "title": f"Ta série de {streak} jours est en danger 🔥",
        "body": f"Encore {games} avant minuit pour la garder.",
        "url": "/",
        "tag": "daily",  # même tag : remplace le rappel du jour s'il est encore affiché
    }


def _is_due(enabled, at, sent_on, now):
    start = now.replace(hour=at.hour, minute=at.minute, second=0, microsecond=0)
    return enabled and sent_on != now.date() and start <= now < start + SEND_WINDOW


def _claim(prefs, field, day):
    """Réserve l'envoi du jour. False si un autre passage du cron l'a déjà fait."""
    return NotificationSettings.objects.filter(
        Q(**{f"{field}__isnull": True}) | ~Q(**{field: day}), pk=prefs.pk
    ).update(**{field: day}) == 1


def send_due_notifications(now=None):
    """Envoie les notifications dues à l'heure de Paris. Renvoie {"daily": n, "streak": n} (joueurs prévenus)."""
    now = timezone.localtime(now)
    day = now.date()
    sent = {"daily": 0, "streak": 0}
    if not public_key() or not DailyChallenge.objects.filter(date=day).exists():
        return sent

    due = []
    for prefs in (
        NotificationSettings.objects.filter(user__push_subscriptions__isnull=False)
        .distinct().select_related("user").prefetch_related("user__push_subscriptions")
    ):
        daily = _is_due(prefs.daily_enabled, prefs.daily_time, prefs.daily_sent_on, now)
        streak = _is_due(prefs.streak_enabled, prefs.streak_time, prefs.streak_sent_on, now)
        if daily or streak:
            due.append((prefs, daily, streak))
    if not due:
        return sent

    users = [prefs.user for prefs, _, _ in due]
    played = {}
    for user_id, slug in Score.objects.filter(
        user__in=users, date=day, is_late=False
    ).values_list("user_id", "game__slug"):
        played.setdefault(user_id, set()).add(slug)
    streaks = streaks_for_users(users, day)

    midnight = timezone.make_aware(datetime.combine(day + timedelta(days=1), time(0)))
    ttl = int((midnight - now).total_seconds())  # inutile après minuit (téléphone éteint...)

    for prefs, daily, streak in due:
        remaining = len(required_games(day) - played.get(prefs.user_id, set()))
        if not remaining:
            continue
        current = streaks[prefs.user_id]["current"]
        streak = streak and current >= MIN_STREAK
        if not (daily or streak):
            continue

        # Les deux en même temps : seulement la série
        kind = "streak" if streak else "daily"
        message = streak_message(current, remaining) if streak else daily_message(remaining)
        fields = [f"{k}_sent_on" for k, is_due in (("daily", daily), ("streak", streak)) if is_due]
        if not all([_claim(prefs, field, day) for field in fields]):
            continue

        results = [send_push(sub, message, ttl) for sub in prefs.user.push_subscriptions.all()]
        if any(results):
            sent[kind] += 1
        else:  # aucun appareil joint : on réessaiera au prochain passage
            NotificationSettings.objects.filter(pk=prefs.pk).update(**{f: getattr(prefs, f) for f in fields})
    return sent


# ── API ────────────────────────────────────────────────────────────────────

def _unauthorized(request):
    if not getattr(request.user, "is_authenticated", False):
        return Response({"error": "Connexion requise."}, status=401)
    return None


def _serialize(prefs):
    return {
        "public_key": public_key(),
        "settings": {
            "daily_enabled": prefs.daily_enabled,
            "daily_time": prefs.daily_time.strftime("%H:%M"),
            "streak_enabled": prefs.streak_enabled,
            "streak_time": prefs.streak_time.strftime("%H:%M"),
        },
    }


def _parse_time(value):
    """'HH:MM' -> time si c'est une heure proposée, sinon None."""
    try:
        parsed = datetime.strptime(value, "%H:%M").time()
    except (TypeError, ValueError):
        return None
    return parsed if parsed.minute in (0, 30) and FIRST_TIME <= parsed <= LAST_TIME else None


def _is_push_endpoint(endpoint):
    if not isinstance(endpoint, str) or len(endpoint) > 1000:
        return False
    try:
        url = urlsplit(endpoint)
        host, port = url.hostname or "", url.port
    except ValueError:
        return False
    return (
        url.scheme == "https" and port in (None, 443) and "@" not in url.netloc
        and (host in PUSH_HOSTS or host.endswith(PUSH_HOST_SUFFIXES))
    )


def _is_key(value, size):
    """Clé du navigateur : base64url qui décode en `size` octets."""
    if not isinstance(value, str) or len(value) > 100:
        return False
    try:
        return len(base64.b64decode(value + "=" * (-len(value) % 4), altchars=b"-_", validate=True)) == size
    except ValueError:
        return False


@api_view(["GET", "PATCH"])
def notification_settings(request):
    """Réglages du joueur : {public_key, settings}. PATCH : {daily_enabled?, daily_time?, streak_enabled?, streak_time?}"""
    if denied := _unauthorized(request):
        return denied
    prefs, _ = NotificationSettings.objects.get_or_create(user=request.user)

    if request.method == "PATCH":
        fields = []
        for field in ("daily_enabled", "streak_enabled"):
            if field in request.data:
                if not isinstance(request.data[field], bool):
                    return Response({"error": "Réglage invalide."}, status=400)
                setattr(prefs, field, request.data[field])
                fields.append(field)
        for field in ("daily_time", "streak_time"):
            if field in request.data:
                value = _parse_time(request.data[field])
                if value is None:
                    return Response({"error": "Heure invalide."}, status=400)
                setattr(prefs, field, value)
                fields.append(field)
        if fields:
            prefs.save(update_fields=fields)
    return Response(_serialize(prefs))


@api_view(["POST"])
def subscribe(request):
    """Abonne cet appareil : {endpoint, keys: {p256dh, auth}} (PushSubscription.toJSON() du navigateur)."""
    if denied := _unauthorized(request):
        return denied
    endpoint, keys = request.data.get("endpoint"), request.data.get("keys")
    if (
        not _is_push_endpoint(endpoint) or not isinstance(keys, dict)
        or not _is_key(keys.get("p256dh"), 65) or not _is_key(keys.get("auth"), 16)
    ):
        return Response({"error": "Abonnement invalide."}, status=400)

    # Même navigateur, autre compte : l'appareil passe au compte connecté
    PushSubscription.objects.update_or_create(
        endpoint=endpoint, defaults={"user": request.user, "p256dh": keys["p256dh"], "auth": keys["auth"]}
    )
    prefs, _ = NotificationSettings.objects.get_or_create(user=request.user)
    kept = request.user.push_subscriptions.order_by("-created_at", "-pk").values_list("pk", flat=True)[:MAX_DEVICES]
    request.user.push_subscriptions.exclude(pk__in=list(kept)).delete()
    return Response(_serialize(prefs))


@api_view(["POST"])
def unsubscribe(request):
    """Désabonne cet appareil : {endpoint}."""
    if denied := _unauthorized(request):
        return denied
    request.user.push_subscriptions.filter(endpoint=str(request.data.get("endpoint"))).delete()
    return Response(status=204)


@api_view(["POST"])
def send_test(request):
    """Envoie une notification de test à cet appareil : {endpoint}."""
    if denied := _unauthorized(request):
        return denied
    subscription = request.user.push_subscriptions.filter(endpoint=str(request.data.get("endpoint"))).first()
    if subscription is None:
        return Response({"error": "Cet appareil n'est pas abonné."}, status=404)
    message = {"title": "Cubdle", "body": "Les notifications fonctionnent sur cet appareil.", "url": "/", "tag": "test"}
    if not public_key() or not send_push(subscription, message, ttl=60):
        return Response({"error": "L'envoi a échoué. Désactive puis réactive les notifications."}, status=502)
    return Response(status=204)
