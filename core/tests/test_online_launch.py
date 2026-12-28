"""Ouverture du jeu en ligne à tous, à minuit (heure de Paris) le jour prévu."""
from datetime import date, datetime, timedelta
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.test import TestCase, override_settings
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from core.models import OnlineTeam, TeamRun, User

OPENING = datetime(2027, 1, 1, tzinfo=ZoneInfo("Europe/Paris"))


@override_settings(CUBDLE_ADMIN_WCA_IDS=[], CUBDLE_BETA_WCA_IDS=["2015BETA01"])
@patch("core.dates.ONLINE_LAUNCH_DATE", date(2027, 1, 1))
class OnlineLaunchTests(TestCase):
    def setUp(self):
        self.beta = self.client_for(User.objects.create(wca_id="2015BETA01", pseudo="Bêta"))
        self.player = self.client_for(User.objects.create(wca_id="2015JOUE01", pseudo="Joueur"))
        self.visitor = APIClient()
        self.now = OPENING - timedelta(seconds=1)
        clock = patch("django.utils.timezone.now", side_effect=lambda: self.now)
        clock.start()
        self.addCleanup(clock.stop)

    def client_for(self, user):
        client = APIClient()
        token = AccessToken()
        token["user_id"] = user.id
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        return client

    def join(self, client, code="ABCD"):
        return client.post("/api/online/join/", {"code": code, "mode": "coop"}, format="json")

    def is_open(self):
        return self.visitor.get("/api/online/status/").data["open"]

    def test_opens_at_midnight_in_paris(self):
        self.assertFalse(self.is_open())
        self.assertEqual(self.join(self.player).status_code, 404)
        self.assertEqual(self.join(self.visitor).status_code, 404)
        self.assertEqual(self.join(self.beta).status_code, 200)
        self.now = OPENING
        self.assertTrue(self.is_open())
        self.assertEqual(self.join(self.player).status_code, 200)
        self.assertEqual(self.join(self.visitor).status_code, 401)

    def test_can_be_postponed(self):
        self.now = OPENING
        with patch("core.dates.ONLINE_LAUNCH_DATE", date(2027, 1, 5)):
            self.assertFalse(self.is_open())
            self.assertEqual(self.join(self.player).status_code, 404)

    def test_test_room_stays_private(self):
        self.now = OPENING
        self.assertEqual(self.join(self.beta, "TEST3136").status_code, 200)
        for code in ("TEST3136", "test 3136"):
            self.assertIn(self.join(self.player, code).status_code, (400, 403))
        self.assertEqual(self.player.get("/api/online/rooms/TEST3136/").status_code // 100, 4)

    def test_leaderboard_restarts_at_opening(self):
        url = "/api/online/teams/?game=cubeur"
        team = OnlineTeam.objects.create(name="Les essais", key="essais")
        old = TeamRun.objects.create(game="cubeur", team=team, found_count=30, status="lost", lives=0)
        TeamRun.objects.filter(pk=old.pk).update(started_at=self.now)
        self.assertEqual(self.visitor.get(url).status_code, 404)
        self.assertIn("Les essais", str(self.beta.get(url).data))
        self.now = OPENING + timedelta(hours=1)
        self.assertEqual(self.visitor.get(url).status_code, 200)
        self.assertNotIn("Les essais", str(self.visitor.get(url).data))
        TeamRun.objects.filter(pk=old.pk).update(started_at=OPENING)
        self.assertIn("Les essais", str(self.visitor.get(url).data))
