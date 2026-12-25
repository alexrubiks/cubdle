"""Annonces vues : une seule fois par joueur, quel que soit l'appareil."""
from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from core.models import User

URL = "/api/auth/announcements/"


class AnnouncementTests(TestCase):
    def setUp(self):
        self.user = User.objects.create(wca_id="2008MART01", pseudo="Alice")

    def device(self):
        client = APIClient()
        token = AccessToken()
        token["user_id"] = self.user.id
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        return client

    def test_seen_on_one_device_is_seen_on_the_other(self):
        phone, computer = self.device(), self.device()
        self.assertEqual(computer.get("/api/auth/me/").data["seen_announcements"], [])
        for _ in range(2):  # sans doublon
            self.assertEqual(phone.post(URL, {"key": "infinite_new_games"}, format="json").status_code, 200)
        self.assertEqual(computer.get("/api/auth/me/").data["seen_announcements"], ["infinite_new_games"])

    def test_refused(self):
        self.assertEqual(self.device().post(URL, {"key": "profile"}, format="json").status_code, 200)
        self.assertEqual(self.device().post(URL, {"key": "x"}, format="json").status_code, 400)
        self.assertEqual(APIClient().post(URL, {"key": "infinite_new_games"}, format="json").status_code, 401)
