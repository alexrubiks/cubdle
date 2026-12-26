from datetime import date, datetime, timezone as dt_timezone
from unittest.mock import patch

from django.test import TestCase, override_settings
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from core.models import Cubeur, DailyProgress, EndlessRun, Game, Score, User
from core.tests.test_dates import at_paris


@override_settings(CUBDLE_ADMIN_WCA_IDS=["2022TREM02"])
class AdminApiTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.games = {s: Game.objects.get_or_create(slug=s, defaults={"name": s})[0] for s in ("cubeur", "location", "nr")}
        cls.admin = User.objects.create(wca_id="2022TREM02", pseudo="Alexis")
        cls.alice = User.objects.create(wca_id="2008MART01", pseudo="Alice")
        cls.bob = User.objects.create(wca_id="2009DURA01", pseudo="Bob",
                                      created_at=datetime(2026, 12, 2, 10, tzinfo=dt_timezone.utc))

        def score(user, slug, value, d, late=False):
            Score.objects.create(user=user, game=cls.games[slug], score=value, date=d, is_late=late)

        score(cls.alice, "cubeur", 2, date(2026, 11, 20))     # 1er score d'Alice : novembre
        score(cls.alice, "cubeur", 5, date(2026, 12, 2))
        score(cls.alice, "location", 5000, date(2026, 12, 2))
        score(cls.bob, "cubeur", 1, date(2026, 12, 2))
        score(cls.bob, "nr", 3, date(2026, 12, 1), late=True)
        score(cls.alice, "cubeur", 4, date(2026, 7, 1))       # avant le lancement : ignoré
        DailyProgress.objects.create(user=cls.admin, date=date(2026, 12, 2), cubeur_guesses=[{"id": 1}])
        target = Cubeur.objects.create(wca_id="2010XXXX01", first_name="A", last_name="B", wca_year=2010)
        EndlessRun.objects.create(user=cls.alice, status="lost", lives=0, found_count=6, target=target)

    def setUp(self):
        p = patch("core.endless.launch_start", return_value=datetime(2026, 8, 1, tzinfo=dt_timezone.utc))
        p.start()
        self.addCleanup(p.stop)

    def client_for(self, user=None):
        client = APIClient()
        if user:
            token = AccessToken(); token["user_id"] = user.id
            client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        return client

    def test_404_for_everyone_else(self):
        for user in (None, self.alice):
            client = self.client_for(user)
            self.assertEqual(client.get("/api/admin/stats/").status_code, 404)
            self.assertEqual(client.get("/api/admin/users/").status_code, 404)
            self.assertEqual(client.patch(f"/api/admin/users/{self.bob.id}/", {"is_supporter": True}, format="json").status_code, 404)
        self.assertNotIn("is_admin", self.client_for(self.alice).get("/api/auth/me/").data)
        self.assertTrue(self.client_for(self.admin).get("/api/auth/me/").data["is_admin"])

    def test_day_stats(self):
        with at_paris(2026, 12, 3):
            data = self.client_for(self.admin).get("/api/admin/stats/?period=day&date=2026-12-02").data
        t = data["totals"]
        self.assertEqual((t["active_players"], t["games_completed"], t["late_games"]), (2, 3, 0))
        self.assertEqual(t["new_players"], 1)  # Bob (compte créé le 2), Alice a commencé en novembre
        cubeur = next(g for g in data["per_game"] if g["slug"] == "cubeur")
        self.assertEqual((cubeur["players"], cubeur["avg_score"], cubeur["perfects"], cubeur["abandoned"]), (2, 3.0, 1, 1))
        location = next(g for g in data["per_game"] if g["slug"] == "location")
        self.assertEqual(location["perfects"], 1)

    def test_month_stats_and_series(self):
        with at_paris(2026, 12, 3):
            data = self.client_for(self.admin).get("/api/admin/stats/?period=month&date=2026-12-02").data
        t = data["totals"]
        self.assertEqual((t["active_players"], t["games_completed"], t["late_games"]), (2, 3, 1))
        self.assertEqual(str(data["end"]), "2026-12-03")  # pas au-delà d'aujourd'hui
        days = {str(p["date"]): p for p in data["series"]}
        self.assertEqual(days["2026-12-02"]["players"], 2)
        self.assertEqual(days["2026-12-02"]["games"]["cubeur"], 2)
        self.assertEqual(days["2026-11-20"]["players"], 1)

    def test_hours_of_play(self):
        """Heure de Paris ; un joueur compte une fois par heure et par jour, en jeu quotidien ou infini."""
        def at(day, hour, minute=0):
            return datetime(2026, 12, day, hour, minute, tzinfo=dt_timezone.utc)

        Score.objects.update(played_at=None)
        mine = Score.objects.filter(user=self.alice, date=date(2026, 12, 2))
        mine.filter(game__slug="cubeur").update(played_at=at(2, 20, 5))    # 21 h 05 à Paris
        mine.filter(game__slug="location").update(played_at=at(2, 20, 40))  # même heure : un seul passage
        Score.objects.filter(user=self.bob, is_late=True).update(played_at=at(2, 23, 30))  # 0 h 30 le 3
        Score.objects.filter(user=self.bob, is_late=False).update(played_at=at(9, 10))  # réparé une semaine après : ignoré
        for hour, day in ((20, 2), (8, 5)):
            run = EndlessRun.objects.create(user=self.alice, game="cubeur", status="lost", lives=0)
            EndlessRun.objects.filter(pk=run.pk).update(started_at=at(day, hour, 50))

        with at_paris(2026, 12, 10):
            hours = self.client_for(self.admin).get("/api/admin/stats/?period=day&date=2026-12-10").data["hours"]
        self.assertEqual([h["hour"] for h in hours], list(range(24)))
        found = {h["hour"]: (h["players"], h["games"]) for h in hours if h["players"] or h["games"]}
        self.assertEqual(found, {0: (1, 1), 9: (1, 0), 21: (1, 2)})

    def test_players_who_saw_the_announcement(self):
        User.objects.filter(id=self.bob.id).update(seen_announcements=["infinite_new_games"])
        for period in ("day", "month"):
            data = self.client_for(self.admin).get(f"/api/admin/stats/?period={period}&date=2026-12-02").data
            self.assertEqual((data["announcement_seen"], data["profile_news_seen"]), (1, 0))
        User.objects.update(seen_announcements=["infinite_new_games", "profile"])
        data = self.client_for(self.admin).get("/api/admin/stats/?period=day&date=2026-12-02").data
        self.assertEqual(data["profile_news_seen"], User.objects.count())

    def test_players_who_saw_the_badges_announcement(self):
        User.objects.filter(pk=self.alice.pk).update(seen_announcements=["profile", "badges"])
        User.objects.filter(pk=self.bob.pk).update(seen_announcements=["profile"])
        data = self.client_for(self.admin).get("/api/admin/stats/?period=day&date=2026-12-02").data
        self.assertEqual((data["badges_news_seen"], data["profile_news_seen"]), (1, 2))

    def test_endless_stats_per_game(self):
        for user, game, found, status, day in (
            (self.alice, "cubeur", 6, "lost", 2), (self.alice, "cubeur", 9, "lost", 2), (self.bob, "cubeur", 0, "active", 2),
            (self.bob, "nr", 40, "completed", 2), (self.bob, "podium", 5, "lost", 1),
        ):
            run = EndlessRun.objects.create(user=user, game=game, status=status, lives=0, found_count=found)
            EndlessRun.objects.filter(id=run.id).update(started_at=datetime(2026, 12, day, 12, tzinfo=dt_timezone.utc))
        with at_paris(2026, 12, 3):
            data = self.client_for(self.admin).get("/api/admin/stats/?period=day&date=2026-12-02").data
        self.assertEqual((data["totals"]["endless_runs"], data["totals"]["endless_players"]), (4, 2))
        self.assertEqual([(g["game"], g["runs"], g["players"], g["best_level"]) for g in data["per_endless_game"]], [
            ("cubeur", 3, 2, 10), ("compet", 0, 0, None), ("podium", 0, 0, None), ("nr", 1, 1, 40),
        ])

    def test_customized_profiles(self):
        def count():
            return self.client_for(self.admin).get("/api/admin/stats/?period=day&date=2026-12-02").data["profiles_customized"]

        self.assertEqual(count(), 0)
        User.objects.filter(id=self.bob.id).update(banner_color="rose", shown_badges=[])
        self.assertEqual(count(), 1)
        User.objects.filter(id=self.admin.id).update(avatar=["rose"] * 9)
        self.assertEqual(count(), 2)

    def test_nothing_before_launch(self):
        with at_paris(2026, 12, 3):
            data = self.client_for(self.admin).get("/api/admin/stats/?period=month&date=2026-07-15").data
        self.assertEqual(data["totals"]["games_completed"], 0)

    def test_users_list_and_updates(self):
        client = self.client_for(self.admin)
        rows = client.get("/api/admin/users/").data
        alice = next(r for r in rows if r["pseudo"] == "Alice")
        self.assertEqual(alice["days_played"], 2)
        self.assertEqual({e["game"]: e["best_level"] for e in alice["endless"]},
                         {"cubeur": 7, "compet": None, "podium": None, "nr": None})
        self.assertEqual((alice["days_live"], alice["days_late"]), (2, 0))
        bob = next(r for r in rows if r["pseudo"] == "Bob")
        self.assertEqual((bob["days_played"], bob["days_live"], bob["days_late"]), (2, 1, 1))  # 01/12 rattrapé
        self.assertEqual([r["pseudo"] for r in client.get("/api/admin/users/?q=dura").data], ["Bob"])

        r = client.patch(f"/api/admin/users/{self.bob.id}/", {"is_supporter": True, "pseudo": "  Bobby  "}, format="json")
        self.assertEqual(r.status_code, 200)
        self.bob.refresh_from_db()
        self.assertEqual((self.bob.is_supporter, self.bob.pseudo), (True, "Bobby"))
        r = client.patch(f"/api/admin/users/{self.bob.id}/", {"pseudo": "Bob ❤️"}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_give_back_endless_tokens_for_one_game(self):
        from core.models import EndlessPlayer
        client = self.client_for(self.admin)
        url = f"/api/admin/users/{self.bob.id}/"
        for game, tokens in (("cubeur", 0), ("nr", 1)):
            EndlessPlayer.objects.create(user=self.bob, game=game, tokens=tokens,
                                         tokens_refreshed_at=datetime.now(dt_timezone.utc))

        def tokens():
            row = next(r for r in client.get("/api/admin/users/?q=DURA").data)
            return {e["game"]: e["tokens"] for e in row["endless"]}

        self.assertEqual(tokens(), {"cubeur": 0, "compet": 3, "podium": 3, "nr": 1})
        r = client.patch(url, {"endless_tokens": 3, "game": "nr"}, format="json")
        self.assertEqual({e["game"]: e["tokens"] for e in r.data["endless"]}, tokens())
        self.assertEqual(tokens(), {"cubeur": 0, "compet": 3, "podium": 3, "nr": 3})
        # jeu absent ou inconnu, nombre impossible : refusé, rien ne change
        for body in ({"endless_tokens": 3}, {"endless_tokens": 3, "game": "x"}, {"endless_tokens": 9, "game": "cubeur"}):
            self.assertEqual(client.patch(url, body, format="json").status_code, 400)
        self.assertEqual(tokens()["cubeur"], 0)

    def test_users_list_streaks(self):
        # Même calcul que le badge 🔥 des joueurs, y compris le report d'avant décembre
        from core.leaderboards import streak_for_user
        all_games = ["cubeur", "compet", "ranking", "podium", "nr", "location"]
        games = {s: Game.objects.get_or_create(slug=s, defaults={"name": s})[0] for s in all_games}
        carol = User.objects.create(wca_id="2015CARO01", pseudo="Carol", streak_carry=4, streak_best_before=9)
        for day in (1, 2, 3):
            for s in all_games:
                Score.objects.create(user=carol, game=games[s], score=1, date=date(2026, 12, day))
        with at_paris(2026, 12, 3):
            rows = self.client_for(self.admin).get("/api/admin/users/").data
            expected = streak_for_user(carol)
        row = next(r for r in rows if r["pseudo"] == "Carol")
        self.assertEqual((row["streak_current"], row["streak_best"], row["streak_today_done"]), (7, 9, True))
        self.assertEqual((expected["current"], expected["best"], expected["today_done"]), (7, 9, True))
        alice = next(r for r in rows if r["pseudo"] == "Alice")
        self.assertEqual((alice["streak_current"], alice["streak_best"]), (0, 0))
