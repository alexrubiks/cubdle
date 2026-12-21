"""
Refonte de la sauvegarde (janvier 2027) :
- routes guess/* sans état (ni session, ni écriture en base) ;
- une seule fusion pour POST /progress/ et l'ancienne route /progress/sync/ ;
- « terminé » vient uniquement des Score.
"""
from datetime import date

from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from core.models import Competition, Cubeur, CubeurRanking, DailyChallenge, DailyProgress, Event, Game, Score, User
from core.tests.test_dates import at_paris

DAY = date(2026, 12, 1)


class SaveRefonteTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        event = Event.objects.create(slug="333", name="3x3x3")
        cls.people = [
            Cubeur.objects.create(wca_id=f"2020TEST{i:02d}", first_name="Al", last_name=f"Bob{i}", wca_year=2020)
            for i in range(8)
        ]
        cls.target = cls.people[0]
        CubeurRanking.objects.create(cubeur=cls.target, event=event, result_type="average", score=700, national_rank=3)
        comp = Competition.objects.create(wca_id="C1", name="Comp", month="1", year="2020",
                                          day_count=1, latitude=48.8, longitude=2.3, date_from=date(2020, 1, 1))
        for d in [date(2026, 11, 20), DAY]:
            DailyChallenge.objects.create(
                date=d, cubeur=cls.target, competition=comp,
                ranking_cubeur=cls.target, ranking_event=event,
                podium_competition=comp, podium_event=event, location_competition=comp,
            )
        cls.cubeur_game = Game.objects.create(slug="cubeur", name="Cubeur")
        cls.user = User.objects.create(wca_id="2022TREM02", pseudo="Alexis")

    def api(self):
        client = APIClient()
        token = AccessToken(); token["user_id"] = self.user.id
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        return client

    def guess_cubeur(self, client, cubeur, previous=()):
        with at_paris(2026, 12, 1):
            return client.post("/api/guess/cubeur/",
                               {"cubeur_id": cubeur.id, "previous_ids": [c.id for c in previous]},
                               format="json")

    # ── guess/* sans état ──

    def test_guess_writes_nothing(self):
        client = self.api()
        self.guess_cubeur(client, self.people[1])
        self.guess_cubeur(client, self.target, previous=[self.people[1]])
        self.assertFalse(DailyProgress.objects.exists())
        self.assertFalse(Score.objects.exists())

    def test_hint_counts_only_declared_guesses(self):
        # 4 erreurs déclarées + l'essai en cours = 5 erreurs -> première lettre
        client = APIClient()
        r = self.guess_cubeur(client, self.people[5], previous=self.people[1:5])
        self.assertEqual(r.data["hint"], "A")
        # Même essai sans rien déclarer : 1 seule erreur, pas d'indice
        r = self.guess_cubeur(APIClient(), self.people[5])
        self.assertEqual(r.data["hint"], "")

    def test_repeated_declared_guess_counts_once(self):
        r = self.guess_cubeur(APIClient(), self.people[1], previous=[self.people[1]] * 6)
        self.assertEqual(r.data["hint"], "")

    # ── une seule fusion ──

    def push(self, data, url="/api/progress/"):
        with at_paris(2026, 12, 1):
            r = self.api().post(url, data, format="json")
        self.assertEqual(r.status_code, 200)
        return r.data

    def test_old_sync_route_merges_by_union(self):
        self.push({"cubeur_guesses": [{"id": self.people[1].id}]})
        # L'ancienne règle ignorait le local dès qu'un jeu était commencé en base
        data = self.push({"local_progress": {"cubeur_guesses": [{"id": self.people[2].id}]}}, url="/api/progress/sync/")
        self.assertEqual({g["id"] for g in data["cubeur_guesses"]}, {self.people[1].id, self.people[2].id})

    # ── « terminé » = Score ──

    def test_done_claim_creates_score(self):
        data = self.push({
            "cubeur_guesses": [{"id": self.target.id, "correct": True}, {"id": self.people[1].id}],
            "cubeur_done": True,
        })
        self.assertTrue(data["cubeur_done"])
        self.assertFalse(data["cubeur_done_late"])
        self.assertEqual(Score.objects.get(user=self.user, game=self.cubeur_game, date=DAY).score, 2)

    def test_done_claim_without_data_is_not_done(self):
        data = self.push({"cubeur_done": True})
        self.assertFalse(data["cubeur_done"])
        self.assertFalse(Score.objects.exists())

    def test_existing_score_wins_over_column(self):
        Score.objects.create(user=self.user, game=self.cubeur_game, date=DAY, score=4)
        data = self.push({})
        self.assertTrue(data["cubeur_done"])

    def test_late_flag_comes_from_score(self):
        Score.objects.create(user=self.user, game=self.cubeur_game, date=date(2026, 11, 20), score=4, is_late=True)
        with at_paris(2026, 12, 1):
            r = self.api().post("/api/progress/?date=2026-11-20", {}, format="json")
        self.assertTrue(r.data["cubeur_done"])
        self.assertTrue(r.data["cubeur_done_late"])
