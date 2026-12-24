"""Mode infini « NR » : difficulté par ancienneté, vies, indices, fin du jeu et badge."""
from datetime import date, datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from core import endless, endless_nr
from core.models import Cubeur, CubeurRanking, EndlessRun, Event, NationalRecord, User

LAUNCHED = patch("core.endless_views.is_launched", return_value=True)
OLD_LAUNCH = patch("core.endless.launch_start", return_value=datetime(2026, 8, 1, tzinfo=dt_timezone.utc))
HOLDERS = [f"2010P{i:03d}01" for i in range(12)]


class EndlessNRTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        # 60 records, du plus récent (0) au plus ancien (59), partagés entre 12 personnes
        cls.records = [
            NationalRecord.objects.create(
                wca_id=HOLDERS[i % 12], name=f"Personne {i % 12}", event_id="333", event_name="3x3x3",
                record_type="single", value=400 + i, competition_id=f"Comp{i}", competition_name=f"Comp {i}",
                date=date(2026, 12, 1) - timedelta(days=30 * i),
            )
            for i in range(60)
        ]
        cls.alice = User.objects.create(wca_id="2008MART01", pseudo="Alice")

    def setUp(self):
        for p in (LAUNCHED, OLD_LAUNCH):
            p.start()
            self.addCleanup(p.stop)
        token = AccessToken()
        token["user_id"] = self.alice.id
        self.client = APIClient()
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")

    def start(self, game="nr"):
        return self.client.post("/api/endless/start/", {"game": game}, format="json")

    def guess(self, wca_id):
        return self.client.post("/api/endless/guess/", {"game": "nr", "wca_id": wca_id}, format="json")

    def state(self, game="nr"):
        return self.client.get(f"/api/endless/?game={game}").data

    def active(self):
        return EndlessRun.objects.get(user=self.alice, game="nr", status="active")

    def right(self):
        return endless_nr._current(self.active()).wca_id

    def wrong(self):
        run = self.active()
        return next(h for h in HOLDERS if h != self.right() and h not in run.guesses)

    # --- tirage --------------------------------------------------------------

    def test_window_always_starts_at_the_most_recent(self):
        def pool(level, done=()):
            with patch("core.endless.random.choice", side_effect=lambda items: items):
                return endless.pick_by_age(endless_nr.records_by_age(), level, set(done))
        self.assertEqual(pool(1), self.records[:20])
        self.assertEqual(pool(2), self.records[:40])
        self.assertEqual(pool(50), self.records)
        self.assertEqual(pool(2, [endless_nr._key(self.records[0])]), self.records[1:40])

    def test_tied_records_are_one_question_with_several_answers(self):
        first = self.records[0]
        NationalRecord.objects.create(
            wca_id=HOLDERS[5], name="Personne 5", event_id=first.event_id, event_name="3x3x3", record_type="single",
            value=first.value, competition_id=first.competition_id, competition_name="Comp 0", date=first.date,
        )
        self.assertEqual(len(endless_nr.records_by_age()), 60)
        self.start()
        EndlessRun.objects.update(targets=[first.id])
        self.assertTrue(self.guess(HOLDERS[5]).data["correct"])

    # --- partie --------------------------------------------------------------

    def test_start_asks_a_question_without_leaking_the_answer(self):
        r = self.start()
        self.assertEqual(r.status_code, 201)
        run = r.data["run"]
        self.assertEqual((run["level"], run["lives"], run["max_lives"], run["awaiting_starter"]), (1, 5, 5, False))
        self.assertEqual(set(run["question"]), {"event_id", "event_name", "record_type", "value", "date"})
        self.assertNotIn("answer", run)
        self.assertNotIn(self.right(), str(r.data))

    def test_wrong_guess_costs_a_life_and_hint_after_2(self):
        self.start()
        for n in range(1, 5):
            run = self.guess(self.wrong()).data["run"]
            self.assertEqual(run["lives"], 5 - n)
            self.assertEqual(run["hint"], "" if n < 2 else "P" if n < 4 else "Pe")
        last = self.right()
        run = self.guess(self.wrong()).data["run"]
        self.assertEqual((run["status"], run["answer"]["wca_id"]), ("lost", last))
        self.assertEqual(self.guess(HOLDERS[0]).status_code, 404)

    def test_repeated_or_unknown_guess_is_free(self):
        self.start()
        wrong = self.wrong()
        self.guess(wrong)
        self.assertEqual(self.guess(wrong).status_code, 400)
        self.assertEqual(self.guess("1999XXXX01").status_code, 404)
        self.assertEqual(self.active().lives, 4)

    def test_one_life_back_every_5_levels(self):
        self.start()
        self.guess(self.wrong())
        lives = [self.guess(self.right()).data["run"]["lives"] for _ in range(10)]
        self.assertEqual(lives, [4, 4, 4, 4, 5, 5, 5, 5, 5, 5])

    def test_found_level_is_archived(self):
        self.start()
        self.guess(self.wrong())
        right = self.right()
        r = self.guess(right)
        self.assertTrue(r.data["correct"])
        level = r.data["finished"]
        self.assertEqual(level["answer"]["wca_id"], right)
        self.assertEqual(level, r.data["run"]["history"][0])
        self.assertEqual((level["level"], level["attempts"], len(level["wrong"])), (1, 2, 1))
        self.assertEqual(r.data["run"]["guesses"], [])

    @patch.dict("core.endless.BADGE_STEPS", {"nr": (3, 5, 10)})
    def test_badge_tiers_then_hidden_rainbow(self):
        self.start()
        badges = {}
        for n in range(1, 61):
            data = self.guess(self.right()).data
            if data["new_badge"]:
                badges[n] = data["new_badge"]
        self.assertEqual(badges, {3: "bronze", 5: "silver", 10: "gold", 60: "rainbow"})
        run = data["run"]
        self.assertEqual((run["status"], run["found_count"], run["level"]), ("completed", 60, 60))
        self.assertEqual(len(set(EndlessRun.objects.get(id=run["id"]).targets)), 60)
        self.assertEqual(self.client.get("/api/auth/me/").data["endless_badges"], {"nr": "rainbow"})
        rows = self.client.get("/api/endless/leaderboard/?game=nr").data
        self.assertEqual((rows[0]["level"], rows[0]["endless_badges"]), (60, {"nr": "rainbow"}))
        # une partie moins bonne ne fait pas redescendre le badge
        self.start()
        for _ in range(5):
            self.assertIsNone(self.guess(self.right()).data["new_badge"])

    def test_deleted_record_is_replaced(self):
        self.start()
        deleted = self.active().targets[-1]
        NationalRecord.objects.filter(id=deleted).delete()
        self.assertIn("question", self.state()["run"])
        self.assertNotIn(deleted, self.active().targets)

    # --- séparation des jeux -------------------------------------------------

    def test_games_do_not_share_tokens_runs_or_leaderboard(self):
        cubeur = Cubeur.objects.create(wca_id="2015CUBE01", first_name="A", last_name="B", wca_year=2015)
        event = Event.objects.get_or_create(slug="333", defaults={"name": "3x3x3"})[0]
        CubeurRanking.objects.create(cubeur=cubeur, event=event, result_type="average", national_rank=1)
        self.start("cubeur")
        self.start("nr")
        self.assertEqual(EndlessRun.objects.filter(user=self.alice, status="active").count(), 2)
        self.start("nr")
        self.assertEqual(self.state("nr")["tokens"], 1)
        self.assertEqual(self.state("cubeur")["tokens"], 2)
        self.assertEqual(self.client.get("/api/endless/").data["run"]["game"], "cubeur")  # jeu par défaut
        self.guess(self.right())
        self.assertEqual(self.state("nr")["best"]["found_count"], 1)
        self.assertEqual(self.state("cubeur")["best"]["found_count"], 0)
        self.assertEqual(self.client.get("/api/endless/leaderboard/").data, [])

    def test_unknown_game(self):
        self.assertEqual(self.start("ranking").status_code, 404)
        self.assertEqual(self.client.get("/api/endless/?game=x").status_code, 404)
