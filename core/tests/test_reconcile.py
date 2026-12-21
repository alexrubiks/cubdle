from datetime import date

from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from core.models import (
    ChampionshipResult, Competition, Cubeur, DailyChallenge, DailyProgress, Event, Game, Score, User,
)
from core.tests.test_dates import at_paris

DAY = date(2026, 11, 10)  # ancien défi accessible (J-10 et plus)


class ReconcileDoneTests(TestCase):
    """Progression perdue en route : Score déjà là, ou Podium complet sans « terminé »."""

    @classmethod
    def setUpTestData(cls):
        cls.user = User.objects.create(wca_id="2008MART01", pseudo="Alice")
        event = Event.objects.get_or_create(slug="333", defaults={"name": "3x3"})[0]
        comp = Competition.objects.create(
            wca_id="CDF1", name="CDF", month="1", year="2015", day_count=2,
            latitude=48.8, longitude=2.3, date_from=date(2015, 1, 1), is_championship=True,
        )
        cls.people = []
        for i, pos in enumerate([1, 2, 3, 4]):
            c = Cubeur.objects.create(wca_id=f"2010TEST{i:02d}", first_name=f"P{i}", last_name=f"N{i}", wca_year=2010)
            ChampionshipResult.objects.create(competition=comp, cubeur=c, event=event, position=pos, best=25, average=28)
            cls.people.append(c)
        DailyChallenge.objects.create(
            date=DAY, cubeur=cls.people[0], competition=comp, ranking_cubeur=cls.people[0], ranking_event=event,
            podium_competition=comp, podium_event=event, location_competition=comp,
        )
        cls.location = Game.objects.get_or_create(slug="location", defaults={"name": "location"})[0]

    def api(self):
        client = APIClient()
        token = AccessToken(); token["user_id"] = self.user.id
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        return client

    def get_progress(self):
        with at_paris(2026, 12, 1):
            return self.api().get(f"/api/progress/?date={DAY}").data

    def test_score_marks_game_done(self):
        DailyProgress.objects.create(user=self.user, date=DAY)
        Score.objects.create(user=self.user, game=self.location, score=80, date=DAY)
        self.assertTrue(self.get_progress()["location_done"])
        self.assertTrue(DailyProgress.objects.get(user=self.user, date=DAY).location_done)

    def test_complete_podium_marks_done(self):
        guesses = [{"id": p.id, "correct": True, "slot": i} for i, p in enumerate(self.people[:3])]
        guesses.insert(1, {"id": self.people[3].id, "correct": False, "slot": None})
        DailyProgress.objects.create(user=self.user, date=DAY, podium_guesses=guesses)
        Game.objects.get_or_create(slug="podium", defaults={"name": "Podium"})
        self.assertTrue(self.get_progress()["podium_done"])  # terminé + Score créé
        self.assertTrue(Score.objects.filter(user=self.user, game__slug="podium", date=DAY).exists())

    def test_incomplete_podium_stays_open(self):
        guesses = [{"id": p.id, "correct": True} for p in self.people[:2]]
        DailyProgress.objects.create(user=self.user, date=DAY, podium_guesses=guesses)
        self.assertFalse(self.get_progress()["podium_done"])

    def test_summary_includes_scored_games(self):
        Score.objects.create(user=self.user, game=self.location, score=80, date=DAY)
        with at_paris(2026, 12, 1):
            data = self.api().get("/api/progress/summary/").data
        self.assertEqual(data[str(DAY)], ["location"])

    def test_command_fixes_existing_rows(self):
        DailyProgress.objects.create(user=self.user, date=DAY)
        Score.objects.create(user=self.user, game=self.location, score=80, date=DAY)
        call_command("reconcile_progress", stdout=open("/dev/null", "w"))
        self.assertTrue(DailyProgress.objects.get(user=self.user, date=DAY).location_done)


class RefreshPodiumScoresTests(TestCase):
    """Anciennes propositions (avant le 27/11) : moyenne 0 en Best of -> « DNF »."""

    def test_best_of_final_rescored_as_single(self):
        user = User.objects.create(wca_id="2008MART01", pseudo="Alice")
        event = Event.objects.get_or_create(slug="333fm", defaults={"name": "FMC"})[0]
        comp = Competition.objects.create(
            wca_id="CDF2", name="CDF", month="1", year="2015", day_count=2,
            latitude=48.8, longitude=2.3, date_from=date(2015, 1, 1), is_championship=True,
        )
        people = []
        for i in range(3):
            c = Cubeur.objects.create(wca_id=f"2011FMC{i:03d}", first_name=f"F{i}", last_name=f"M{i}", wca_year=2011)
            ChampionshipResult.objects.create(competition=comp, cubeur=c, event=event, position=i + 1, best=25 + i, average=0)
            people.append(c)
        DailyChallenge.objects.create(
            date=DAY, cubeur=people[0], competition=comp, ranking_cubeur=people[0], ranking_event=event,
            podium_competition=comp, podium_event=event, location_competition=comp,
        )
        old = [{"id": people[0].id, "correct": True, "position": 1, "score": 0}]
        DailyProgress.objects.create(user=user, date=DAY, podium_guesses=old)

        client = APIClient()
        token = AccessToken(); token["user_id"] = user.id
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        with at_paris(2026, 12, 1):
            data = client.get(f"/api/progress/?date={DAY}").data
        self.assertEqual(data["podium_guesses"][0]["score"], 25)
        self.assertEqual(data["podium_guesses"][0]["score_type"], "single")
        saved = DailyProgress.objects.get(user=user, date=DAY).podium_guesses[0]
        self.assertEqual((saved["score"], saved["score_type"]), (25, "single"))
