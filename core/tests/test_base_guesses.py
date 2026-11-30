from datetime import date

from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from core.models import Competition, Cubeur, Game, Score, User


class BaseGuessesTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = User.objects.create(wca_id="2008MART01", pseudo="Alice")
        cls.cubeur = Cubeur.objects.create(wca_id="2020TEST01", first_name="Jo", last_name="Dupont", wca_year=2020)
        cls.comp = Competition.objects.create(
            wca_id="C1", name="Paris Open", month="1", year="2020", day_count=1,
            latitude=48.8, longitude=2.3, date_from=date(2020, 1, 1),
        )

    def client_for(self, user):
        client = APIClient()
        token = AccessToken(); token["user_id"] = user.id
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        return client

    def test_set_and_clear(self):
        client = self.client_for(self.user)
        r = client.patch("/api/auth/base-guesses/", {"cubeur_id": self.cubeur.id, "competition_id": self.comp.id}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["base_guesses"], {
            "cubeur": {"id": self.cubeur.id, "name": "Jo Dupont"},
            "competition": {"id": self.comp.id, "name": "Paris Open"},
        })
        # Effacer l'un ne touche pas l'autre
        r = client.patch("/api/auth/base-guesses/", {"cubeur_id": None}, format="json")
        self.assertIsNone(r.data["base_guesses"]["cubeur"])
        self.assertEqual(r.data["base_guesses"]["competition"]["id"], self.comp.id)
        self.assertEqual(client.get("/api/auth/me/").data["base_guesses"], r.data["base_guesses"])

    def test_unknown_id_rejected(self):
        r = self.client_for(self.user).patch("/api/auth/base-guesses/", {"cubeur_id": 999999}, format="json")
        self.assertEqual(r.status_code, 400)
        r = self.client_for(self.user).patch("/api/auth/base-guesses/", {"competition_id": "abc"}, format="json")
        self.assertEqual(r.status_code, 400)
        self.user.refresh_from_db()
        self.assertIsNone(self.user.base_cubeur)

    def test_requires_login(self):
        r = APIClient().patch("/api/auth/base-guesses/", {"cubeur_id": self.cubeur.id}, format="json")
        self.assertEqual(r.status_code, 401)

    def test_me_days_played(self):
        game = Game.objects.get_or_create(slug="cubeur", defaults={"name": "cubeur"})[0]
        compet = Game.objects.get_or_create(slug="compet", defaults={"name": "compet"})[0]
        Score.objects.create(user=self.user, game=game, score=2, date=date(2026, 12, 1))
        Score.objects.create(user=self.user, game=compet, score=3, date=date(2026, 12, 1))
        Score.objects.create(user=self.user, game=game, score=4, date=date(2026, 12, 2))
        Score.objects.create(user=self.user, game=game, score=4, date=date(2026, 7, 1))  # avant le lancement
        data = self.client_for(self.user).get("/api/auth/me/").data
        self.assertEqual(data["days_played"], 2)
        self.assertEqual(data["base_guesses"], {"cubeur": None, "competition": None})
