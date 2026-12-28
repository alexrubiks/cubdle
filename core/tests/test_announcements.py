"""Nouveautés cochées : les mêmes sur tous les appareils du joueur."""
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

    def seen(self):
        return self.device().get("/api/auth/me/").data["seen_announcements"]

    def test_checked_on_one_device_is_checked_on_the_other(self):
        phone = self.device()
        for _ in range(2):  # sans doublon
            self.assertEqual(phone.post(URL, {"keys": ["news_online", "new_year"]}, format="json").status_code, 200)
        self.assertEqual(self.seen(), ["news_online", "new_year"])

    def test_uncheck_keeps_the_others(self):
        User.objects.update(seen_announcements=["profile", "news_online", "news_badges"])
        self.device().post(URL, {"keys": ["news_online"], "seen": False}, format="json")
        self.assertEqual(self.seen(), ["profile", "news_badges"])

    def test_refused(self):
        for body in ({"keys": ["x"]}, {"keys": []}, {"keys": "news_online"}, {"keys": [["a"]]}, {"key": "profile"}):
            self.assertEqual(self.device().post(URL, body, format="json").status_code, 400)
        self.assertEqual(APIClient().post(URL, {"keys": ["news_online"]}, format="json").status_code, 401)
        self.assertEqual(self.seen(), [])
