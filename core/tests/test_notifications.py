"""Notifications : abonnement des appareils, réglages, et envoi (rappel du jour, série en danger)."""
import base64
from datetime import date, datetime, time, timedelta
from types import SimpleNamespace
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.core.management import CommandError, call_command
from django.test import TestCase, override_settings
from pywebpush import WebPushException
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from core.models import DailyChallenge, Game, NotificationSettings, PushSubscription, Score, User
from core.notifications import MAX_DEVICES, public_key, send_due_notifications

PARIS = ZoneInfo("Europe/Paris")
ALL = ["cubeur", "compet", "ranking", "podium", "nr", "location"]
DAY = date(2027, 1, 12)
API = "/api/notifications/"
TEST_KEY = base64.urlsafe_b64encode(bytes(31) + b"\x07").rstrip(b"=").decode()
KEYS = {
    "p256dh": base64.urlsafe_b64encode(b"\x04" + bytes(64)).rstrip(b"=").decode(),
    "auth": base64.urlsafe_b64encode(bytes(16)).rstrip(b"=").decode(),
}


def endpoint(name):
    return f"https://fcm.googleapis.com/fcm/send/{name}"


def at(hour, minute=0, day=DAY):
    return datetime.combine(day, time(hour, minute), tzinfo=PARIS)


def client_for(user):
    client = APIClient()
    token = AccessToken()
    token["user_id"] = user.id
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
    return client


@override_settings(VAPID_PRIVATE_KEY=TEST_KEY)
class SendTests(TestCase):
    def setUp(self):
        self.games = {s: Game.objects.get_or_create(slug=s, defaults={"name": s})[0] for s in ALL}
        for i in range(-1, 2):
            DailyChallenge.objects.create(date=DAY + timedelta(days=i))
        self.user = User.objects.create(wca_id="2008MART01", pseudo="Alice")
        self.prefs = NotificationSettings.objects.create(user=self.user)
        self.phone = PushSubscription.objects.create(user=self.user, endpoint=endpoint("phone"), **KEYS)
        patcher = patch("core.notifications.webpush")
        self.push = patcher.start()
        self.addCleanup(patcher.stop)

    def play(self, day=DAY, games=ALL, late=False):
        for g in games:
            Score.objects.create(user=self.user, game=self.games[g], date=day, score=2, is_late=late)

    def play_previous_days(self, n):
        for i in range(1, n + 1):
            self.play(DAY - timedelta(days=i))

    def test_daily_reminder_once_a_day(self):
        self.play(games=["cubeur", "nr"])
        self.assertEqual(send_due_notifications(at(11, 45)), {"daily": 0, "streak": 0})
        self.assertEqual(send_due_notifications(at(12, 7)), {"daily": 1, "streak": 0})
        self.assertIn("4 jeux", self.push.call_args.kwargs["data"])
        self.assertEqual(send_due_notifications(at(12, 22)), {"daily": 0, "streak": 0})
        self.assertEqual(send_due_notifications(at(12, 7, DAY + timedelta(days=1))), {"daily": 1, "streak": 0})

    def test_utc_server_uses_paris_time_in_summer_and_winter(self):
        utc = ZoneInfo("UTC")
        self.assertEqual(send_due_notifications(datetime(2027, 1, 12, 10, 59, tzinfo=utc))["daily"], 0)
        self.assertEqual(send_due_notifications(datetime(2027, 1, 12, 11, 0, tzinfo=utc))["daily"], 1)
        DailyChallenge.objects.create(date=date(2027, 7, 12))
        self.assertEqual(send_due_notifications(datetime(2027, 7, 12, 10, 0, tzinfo=utc))["daily"], 1)

    def test_too_late_waits_for_tomorrow(self):
        self.assertEqual(send_due_notifications(at(14, 0))["daily"], 0)

    def test_nothing_when_everything_is_played(self):
        self.play_previous_days(3)
        self.play()
        send_due_notifications(at(12))
        send_due_notifications(at(21))
        self.push.assert_not_called()

    def test_streak_in_danger(self):
        self.play_previous_days(3)
        self.play(games=ALL[:5])
        self.assertEqual(send_due_notifications(at(21)), {"daily": 0, "streak": 1})
        data = self.push.call_args.kwargs["data"]
        self.assertIn("3 jours", data)
        self.assertIn("1 jeu ", data)
        self.assertEqual(self.push.call_args.kwargs["ttl"], 3 * 3600)

    def test_no_streak_to_save(self):
        self.play_previous_days(1)
        self.assertEqual(send_due_notifications(at(21)), {"daily": 0, "streak": 0})

    def test_same_time_sends_only_the_streak(self):
        self.play_previous_days(2)
        NotificationSettings.objects.update(daily_time=time(21, 0))
        self.assertEqual(send_due_notifications(at(21)), {"daily": 0, "streak": 1})
        send_due_notifications(at(21, 15))
        self.assertEqual(self.push.call_count, 1)

    def test_disabled(self):
        self.play_previous_days(3)
        NotificationSettings.objects.update(daily_enabled=False, streak_enabled=False)
        send_due_notifications(at(12))
        send_due_notifications(at(21))
        self.push.assert_not_called()

    def test_no_challenge_no_reminder(self):
        DailyChallenge.objects.filter(date=DAY).delete()
        self.assertEqual(send_due_notifications(at(12))["daily"], 0)

    def test_all_devices_and_expired_one_removed(self):
        PushSubscription.objects.create(user=self.user, endpoint=endpoint("old"), **KEYS)

        def push(info, **kwargs):
            if info["endpoint"].endswith("old"):
                raise WebPushException("Gone", response=SimpleNamespace(status_code=410, text="", headers={}))
        self.push.side_effect = push
        self.assertEqual(send_due_notifications(at(12))["daily"], 1)
        self.assertEqual(self.push.call_count, 2)
        self.assertEqual(list(PushSubscription.objects.all()), [self.phone])

    def test_failure_is_retried_and_subscription_kept(self):
        self.push.side_effect = WebPushException(
            "Down", response=SimpleNamespace(status_code=503, text="", headers={}))
        with self.assertLogs("core.notifications", "WARNING"):
            self.assertEqual(send_due_notifications(at(12))["daily"], 0)
        self.push.side_effect = None
        self.assertEqual(send_due_notifications(at(12, 15))["daily"], 1)

    def test_command(self):
        with override_settings(VAPID_PRIVATE_KEY=""), self.assertRaises(CommandError):
            call_command("send_notifications")


@override_settings(VAPID_PRIVATE_KEY=TEST_KEY)
class ApiTests(TestCase):
    def setUp(self):
        self.alice = User.objects.create(wca_id="2008MART01", pseudo="Alice")
        self.bob = User.objects.create(wca_id="2009DURA01", pseudo="Bob")

    def subscribe(self, user, address=endpoint("phone"), keys=KEYS):
        return client_for(user).post(API + "subscribe/", {"endpoint": address, "keys": keys}, format="json")

    def test_login_required(self):
        anonymous = APIClient()
        self.assertEqual(anonymous.get(API).status_code, 401)
        for route in ("subscribe/", "unsubscribe/", "test/"):
            self.assertEqual(anonymous.post(API + route, {}, format="json").status_code, 401)

    def test_settings(self):
        client = client_for(self.alice)
        data = client.get(API).data
        self.assertEqual(data["public_key"], public_key())
        self.assertEqual(data["settings"], {"daily_enabled": True, "daily_time": "12:00",
                                            "streak_enabled": True, "streak_time": "21:00"})
        data = client.patch(API, {"daily_time": "18:30", "streak_enabled": False}, format="json").data
        self.assertEqual(data["settings"]["daily_time"], "18:30")
        self.assertEqual(client.get(API).data["settings"], data["settings"])

    def test_invalid_settings(self):
        client = client_for(self.alice)
        for payload in ({"daily_time": "18:10"}, {"daily_time": "03:00"}, {"daily_time": None},
                        {"streak_time": "x"}, {"daily_enabled": "oui"}):
            self.assertEqual(client.patch(API, payload, format="json").status_code, 400, payload)

    def test_shared_browser_belongs_to_the_last_account(self):
        self.assertEqual(self.subscribe(self.alice).status_code, 200)
        self.assertEqual(self.subscribe(self.alice).status_code, 200)
        self.assertEqual(self.subscribe(self.bob).status_code, 200)
        self.assertEqual(PushSubscription.objects.get().user, self.bob)

    def test_unsubscribe_only_own_device(self):
        self.subscribe(self.alice)
        client_for(self.bob).post(API + "unsubscribe/", {"endpoint": endpoint("phone")}, format="json")
        self.assertEqual(PushSubscription.objects.count(), 1)
        client_for(self.alice).post(API + "unsubscribe/", {"endpoint": endpoint("phone")}, format="json")
        self.assertEqual(PushSubscription.objects.count(), 0)

    def test_only_browser_push_services(self):
        for address in ("http://fcm.googleapis.com/x", "https://localhost/x", "https://evil.com/fcm.googleapis.com",
                        "https://fcm.googleapis.com.evil.com/x", "https://a@fcm.googleapis.com/x",
                        "https://fcm.googleapis.com:8000/x", "https://[bad", None, 3):
            self.assertEqual(self.subscribe(self.alice, address).status_code, 400, address)
        for address in ("https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/wpush/v2/x",
                        "https://wns2-par02p.notify.windows.com/w/?token=x"):
            self.assertEqual(self.subscribe(self.alice, address).status_code, 200, address)
        for keys in (None, {}, {**KEYS, "auth": "court"}, {**KEYS, "p256dh": 3}):
            self.assertEqual(self.subscribe(self.alice, keys=keys).status_code, 400)

    def test_device_limit(self):
        for i in range(MAX_DEVICES + 2):
            self.subscribe(self.alice, endpoint(f"d{i}"))
        kept = set(self.alice.push_subscriptions.values_list("endpoint", flat=True))
        self.assertEqual(kept, {endpoint(f"d{i}") for i in range(2, MAX_DEVICES + 2)})

    def test_send_test(self):
        self.subscribe(self.alice)
        with patch("core.notifications.webpush") as push:
            url, payload = API + "test/", {"endpoint": endpoint("phone")}
            self.assertEqual(client_for(self.bob).post(url, payload, format="json").status_code, 404)
            push.assert_not_called()
            self.assertEqual(client_for(self.alice).post(url, payload, format="json").status_code, 204)
            push.assert_called_once()
