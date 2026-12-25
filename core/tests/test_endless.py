from django.utils import timezone
from datetime import timedelta
from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.core.cache import cache
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from core import endless
from core.models import Cubeur, CubeurRanking, EndlessPlayer, EndlessRun, Event, User

LAUNCHED = patch("core.endless_views.is_launched", return_value=True)
# les parties créées pendant les tests comptent (lancement placé dans le passé)
OLD_LAUNCH = patch("core.endless.launch_start", return_value=datetime(2026, 8, 1, tzinfo=dt_timezone.utc))


class LevelWindowTests(SimpleTestCase):
    def test_level_1_is_top_20(self):
        self.assertEqual(endless.level_window(1, 800), (0, 20))

    def test_window_grows_to_40_then_slides_down(self):
        self.assertEqual(endless.level_window(5, 800), (0, 36))
        self.assertEqual(endless.level_window(6, 800), (0, 40))
        self.assertEqual(endless.level_window(7, 800), (4, 44))
        self.assertEqual(endless.level_window(10, 800), (16, 56))
        self.assertEqual(endless.level_window(20, 800), (56, 96))

    def test_window_stops_at_the_last_cubeurs(self):
        self.assertEqual(endless.level_window(500, 100), (60, 100))
        self.assertEqual(endless.level_window(500, 30), (0, 30))


class TokenTests(TestCase):
    def setUp(self):
        self.t0 = datetime(2026, 12, 1, 12, 0, tzinfo=dt_timezone.utc)
        self.user = User.objects.create(wca_id="2022TREM02", pseudo="Alexis")
        self.player = endless.get_player(self.user, self.t0)

    def test_three_tokens_then_empty(self):
        for _ in range(3):
            self.assertTrue(endless.consume_token(self.player, self.t0))
        self.assertFalse(endless.consume_token(self.player, self.t0))
        self.assertEqual(endless.next_token_at(self.player), self.t0 + timedelta(hours=1))

    def test_one_token_per_hour_keeping_progress(self):
        for _ in range(3):
            endless.consume_token(self.player, self.t0)
        endless.refresh_tokens(self.player, self.t0 + timedelta(minutes=90))
        self.assertEqual(self.player.tokens, 1)
        # la demi-heure entamée n'est pas perdue
        self.assertEqual(endless.next_token_at(self.player), self.t0 + timedelta(hours=2))

    def test_never_more_than_max(self):
        endless.consume_token(self.player, self.t0)
        endless.refresh_tokens(self.player, self.t0 + timedelta(days=2))
        self.assertEqual(self.player.tokens, 3)
        self.assertIsNone(endless.next_token_at(self.player))

    def test_refill_timer_starts_at_first_spent_token(self):
        later = self.t0 + timedelta(hours=5)  # au max depuis longtemps
        endless.consume_token(self.player, later)
        self.assertEqual(endless.next_token_at(self.player), later + timedelta(hours=1))


class EndlessApiTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        event = Event.objects.create(slug="333", name="3x3x3")
        # 60 cubeurs, du plus connu (rang 1) au moins connu
        cls.cubeurs = []
        for i in range(1, 61):
            c = Cubeur.objects.create(
                wca_id=f"2020C{i:03d}01", first_name=f"Prenom{i}", last_name=f"Nom{i}", wca_year=2020,
            )
            CubeurRanking.objects.create(cubeur=c, event=event, result_type="average", national_rank=i)
            cls.cubeurs.append(c)
        cls.alice = User.objects.create(wca_id="2008MART01", pseudo="Alice")
        cls.bob = User.objects.create(wca_id="2009DURA01", pseudo="Bob", is_supporter=True)

    def setUp(self):
        cache.clear()
        LAUNCHED.start()
        self.addCleanup(LAUNCHED.stop)
        OLD_LAUNCH.start()
        self.addCleanup(OLD_LAUNCH.stop)

    def client_for(self, user=None):
        client = APIClient()
        if user:
            token = AccessToken(); token["user_id"] = user.id
            client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        return client

    def start(self, user=None):
        return self.client_for(user or self.alice).post("/api/endless/start/")

    def guess(self, cubeur_id, user=None):
        return self.client_for(user or self.alice).post("/api/endless/guess/", {"cubeur_id": cubeur_id}, format="json")

    def active(self, user=None):
        return EndlessRun.objects.get(user=user or self.alice, status=EndlessRun.STATUS_ACTIVE)

    def wrong_id(self, run):
        taken = {run.target_id, run.base_id, run.starter_id, *run.guesses, *run.targets}
        return next(c.id for c in self.cubeurs if c.id not in taken)

    # --- accès ---------------------------------------------------------------

    def test_login_required(self):
        for method, url in (("get", "/api/endless/"), ("post", "/api/endless/start/"),
                            ("post", "/api/endless/guess/"), ("get", "/api/endless/leaderboard/")):
            self.assertEqual(getattr(self.client_for(), method)(url).status_code, 401, url)

    def test_hidden_before_launch(self):
        with patch("core.endless_views.is_launched", return_value=False):
            self.assertEqual(self.client_for(self.alice).get("/api/endless/").status_code, 404)

    @override_settings(CUBDLE_ADMIN_WCA_IDS=[], CUBDLE_BETA_WCA_IDS=["2009DURA01"])
    def test_beta_testers_can_play_before_launch(self):
        with patch("core.endless_views.is_launched", return_value=False):
            self.assertEqual(self.client_for(self.bob).get("/api/endless/").status_code, 200)
            self.assertEqual(self.client_for(self.alice).get("/api/endless/").status_code, 404)
        me = self.client_for(self.bob).get("/api/auth/me/").data
        self.assertTrue(me["early_access"])
        self.assertNotIn("is_admin", me)
        self.assertEqual(self.client_for(self.bob).get("/api/admin/stats/").status_code, 404)  # pas admin

    @override_settings(CUBDLE_ADMIN_WCA_IDS=["2008MART01"])
    def test_admins_can_play_before_launch(self):
        with patch("core.endless_views.is_launched", return_value=False):
            self.assertEqual(self.client_for(self.alice).get("/api/endless/").status_code, 200)
            self.assertEqual(self.start(self.alice).status_code, 201)
            self.assertEqual(self.client_for(self.bob).get("/api/endless/").status_code, 404)

    def test_runs_before_launch_never_count(self):
        self.play()
        self.guess(self.active().target_id)
        self.guess(self.active().target_id)
        future = datetime(2030, 1, 1, tzinfo=dt_timezone.utc)
        with patch("core.endless.launch_start", return_value=future):
            data = self.client_for(self.alice).get("/api/endless/").data
            self.assertIsNone(data["best"])
            self.assertEqual(data["run"]["level"], 3)  # la partie d'essai reste jouable
            self.assertEqual(self.client_for(self.alice).get("/api/endless/leaderboard/").data, [])

    # --- partie --------------------------------------------------------------

    def play(self, user=None):
        """Lance une partie et donne un starter (le moins connu des cubeurs). Renvoie l'id du starter."""
        self.start(user)
        starter = self.cubeurs[-1].id
        self.guess(starter, user)
        return starter

    def test_start_spends_a_token_and_waits_for_starter(self):
        r = self.start()
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.data["tokens"], 2)
        run = r.data["run"]
        self.assertEqual((run["level"], run["lives"], run["awaiting_starter"]), (1, 10, True))
        self.assertIsNone(run["base"])
        self.assertIsNone(self.active().target_id)  # rien n'est tiré avant le starter

    def test_starter_is_free_then_easy_target_is_drawn(self):
        self.start()
        starter = self.cubeurs[0].id  # même le plus connu ne peut pas être un coup de bol
        r = self.guess(starter)
        self.assertTrue(r.data["starter"])
        self.assertFalse(r.data["correct"])
        run = r.data["run"]
        self.assertFalse(run["awaiting_starter"])
        self.assertEqual((run["lives"], run["errors_total"], run["level"], run["found_count"]), (10, 0, 1, 0))
        self.assertEqual(run["base"]["id"], starter)
        self.assertEqual(run["base"]["kind"], "base")
        target = self.active().target_id
        self.assertNotEqual(target, starter)
        self.assertIn(target, {c.id for c in self.cubeurs[:20]})
        # la proposition suivante coûte une vie
        r = self.guess(self.wrong_id(self.active()))
        self.assertEqual(r.data["run"]["lives"], 9)

    def test_starter_never_drawn_later_nor_proposable(self):
        starter = self.play()
        for _ in range(25):
            self.guess(self.active().target_id)
        run = self.active()
        self.assertNotIn(starter, run.targets)
        self.assertEqual(self.guess(starter).status_code, 400)
        self.assertIn(starter, self.client_for(self.alice).get("/api/endless/").data["run"]["exclude_ids"])

    def test_target_never_leaks_while_active(self):
        self.play()
        run = self.active()
        state = self.client_for(self.alice).get("/api/endless/").data["run"]
        self.assertNotIn("answer", state)
        self.assertNotIn(run.target_id, state["exclude_ids"])
        r = self.guess(self.wrong_id(run))
        self.assertNotIn("answer", r.data["run"])

    def test_wrong_guess_costs_a_life_and_hint_after_3_errors(self):
        self.play()
        for n in range(1, 4):
            r = self.guess(self.wrong_id(self.active()))
            self.assertFalse(r.data["correct"])
            self.assertEqual(r.data["run"]["lives"], 10 - n)
            self.assertEqual(bool(r.data["run"]["hint"]), n >= 3)
        target = self.active().target
        self.assertEqual(r.data["run"]["hint"], target.first_name[0])

    def test_found_cubeur_becomes_base_and_level_is_archived(self):
        starter = self.play()
        wrong = self.wrong_id(self.active())
        self.guess(wrong)
        found = self.active().target
        r = self.guess(found.id)
        self.assertTrue(r.data["correct"])
        self.assertEqual(r.data["found"]["id"], found.id)
        run = r.data["run"]
        self.assertEqual((run["level"], run["found_count"], run["lives"]), (2, 1, 10))  # 9 + 1
        self.assertEqual(run["guesses"], [])
        self.assertEqual(run["base"]["id"], found.id)
        self.assertEqual(run["hint"], "")  # la base ne compte pas comme une erreur
        new_target = self.active().target
        self.assertNotIn(new_target.id, (found.id, starter))
        # la ligne de départ est recalculée par rapport au nouveau cubeur
        self.assertEqual(run["base"]["comparison"]["rankings"]["333_average"]["target"],
                         CubeurRanking.objects.get(cubeur=new_target).national_rank)
        # niveau 1 archivé : départ, mauvaise proposition, cubeur trouvé
        level1 = run["history"][0]
        self.assertEqual((level1["level"], level1["attempts"], level1["target"]["id"]), (1, 2, found.id))
        self.assertEqual([(row["id"], row["kind"]) for row in level1["rows"]],
                         [(starter, "base"), (wrong, "guess"), (found.id, "found")])

    def test_lives_capped_at_10(self):
        self.play()
        r = self.guess(self.active().target_id)
        self.assertEqual(r.data["run"]["lives"], 10)

    def test_cannot_repeat_a_guess_or_the_base(self):
        self.play()
        wrong = self.wrong_id(self.active())
        self.guess(wrong)
        self.assertEqual(self.guess(wrong).status_code, 400)
        found = self.active().target_id
        self.guess(found)
        self.assertEqual(self.guess(found).status_code, 400)
        self.assertEqual(self.active().lives, 10)

    def test_no_cubeur_twice_in_a_run(self):
        self.play()
        for _ in range(30):
            self.guess(self.active().target_id)
        run = self.active()
        self.assertEqual(len(run.targets), len(set(run.targets)))

    def test_losing_reveals_answer_chain_with_attempts_and_last_level(self):
        self.play()
        self.guess(self.wrong_id(self.active()))
        first = self.active().target
        self.guess(first.id)  # trouvé en 2 essais
        target = self.active().target
        for _ in range(10):
            r = self.guess(self.wrong_id(self.active()))
        run = r.data["run"]
        self.assertEqual(run["status"], "lost")
        self.assertEqual(run["answer"]["id"], target.id)
        self.assertEqual(run["chain"], [{"name": f"{first.first_name} {first.last_name}", "attempts": 2}])
        self.assertEqual(run["last_level"]["target"]["id"], target.id)
        self.assertEqual(len(run["last_level"]["rows"]), 11)  # départ + 10 erreurs
        self.assertEqual(self.guess(self.cubeurs[0].id).status_code, 404)  # plus de partie en cours

    def test_restart_abandons_current_run_and_tokens_run_out(self):
        self.play()
        first = self.active()
        self.guess(first.target_id)
        self.start()
        first.refresh_from_db()
        self.assertEqual(first.status, EndlessRun.STATUS_ABANDONED)
        self.assertEqual(EndlessRun.objects.filter(user=self.alice, status="active").count(), 1)
        self.start()
        r = self.start()
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.data["tokens"], 0)
        self.assertIsNotNone(r.data["next_token_at"])

    def test_state_shows_best_and_resumes_active_run(self):
        self.play()
        self.guess(self.active().target_id)
        self.assertIsNotNone(self.active().level_reached_at)  # départage du classement
        self.guess(self.wrong_id(self.active()))
        data = self.client_for(self.alice).get("/api/endless/").data
        self.assertEqual(data["best"], {"found_count": 1, "errors_total": 1, "level": 2})
        self.assertEqual(data["run"]["level"], 2)
        self.assertEqual(len(data["run"]["guesses"]), 1)
        self.assertIsNotNone(data["run"]["base"])
        self.assertEqual(len(data["run"]["history"]), 1)

    # --- classement ----------------------------------------------------------

    def test_leaderboard_best_run_per_player(self):
        target = self.cubeurs[0]
        base = timezone.now()
        def run(user, found, errors, minutes):
            EndlessRun.objects.create(user=user, status="lost", lives=0, found_count=found,
                                      errors_total=errors, target=target, targets=[target.id],
                                      level_reached_at=base + timedelta(minutes=minutes))
        carol = User.objects.create(wca_id="2010ROUX01", pseudo="Carol")
        run(self.alice, 3, 2, 0); run(self.alice, 5, 0, 30)   # meilleure : 5, atteint en dernier
        run(self.bob, 5, 9, 10)                               # 5 aussi, atteint en premier
        run(carol, 5, 4, 20)
        run(carol, 0, 10, 0)
        rows = self.client_for(self.alice).get("/api/endless/leaderboard/").data
        # Niveau, puis date : les erreurs ne comptent plus, pas d'ex æquo
        self.assertEqual([(x["rank"], x["pseudo"], x["found_count"]) for x in rows],
                         [(1, "Bob", 5), (2, "Carol", 5), (3, "Alice", 5)])
        self.assertEqual([b["key"] for b in rows[0]["badges"]], ["supporter"])
        self.assertTrue(rows[2]["is_me"])
