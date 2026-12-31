"""Profil des joueurs : cube, dégradé royal, badges affichés, 1res places."""
from datetime import date, datetime, timedelta, timezone as dt_timezone

from django.core.cache import cache
from django.test import SimpleTestCase, TestCase
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from core.leaderboards import GAME_SORT_ORDER
from core.models import EndlessRun, Game, Score, User
from core.profiles import (
    COLORS, ROYAL_CUBE, ROYAL_ERROR, STARTER_DUOS, compute_victories, default_cube, displayed_badges, is_royal, name_badges,
)
from core.tests.test_dates import at_paris


class CubeTests(SimpleTestCase):
    def test_royal_gradient_in_every_direction(self):
        rows = [ROYAL_CUBE[i:i + 3] for i in (0, 3, 6)]
        for _ in range(4):
            self.assertTrue(is_royal([c for row in rows for c in row]))
            rows = [list(r) for r in zip(*rows[::-1])]  # quart de tour

    def test_close_shades_do_not_get_around_the_rule(self):
        swap = {"rouge": "bordeaux", "vert": "vert-fonce", "bleu-clair": "bleu-fonce"}
        self.assertTrue(is_royal([swap.get(c, c) for c in ROYAL_CUBE]))

    def test_other_cubes_are_allowed(self):
        self.assertFalse(is_royal(ROYAL_CUBE[:8] + ["violet"]))
        self.assertFalse(is_royal(["rouge"] * 9))

    def test_default_cube_is_a_stable_checkerboard_of_two_close_colors(self):
        duos = {frozenset(d) for d in STARTER_DUOS}
        seen = set()
        for n in range(200):
            user = User(wca_id=f"2020TEST{n:02d}")
            cube = default_cube(user)
            self.assertEqual(cube, default_cube(user))
            self.assertEqual((len(set(cube[::2])), len(set(cube[1::2]))), (1, 1))
            self.assertIn(frozenset(cube), duos)
            self.assertTrue(set(cube) <= set(COLORS))
            self.assertFalse(is_royal(cube))
            seen.add(tuple(cube))
        self.assertEqual(len(seen), 2 * len(STARTER_DUOS))

    def test_creator_starts_with_the_royal_cube(self):
        self.assertEqual(default_cube(User(wca_id="2022TREM02", is_creator=True)), ROYAL_CUBE)


class ProfileTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.games = {s: Game.objects.get_or_create(slug=s, defaults={"name": s})[0] for s in GAME_SORT_ORDER}
        cls.alice = User.objects.create(wca_id="2008MART01", pseudo="Alice", is_supporter=True,
                                        endless_badges={"cubeur": "bronze", "nr": "gold"})
        cls.bob = User.objects.create(wca_id="2009DURA01", pseudo="Bob")

    def setUp(self):
        cache.clear()

    def client_for(self, user):
        client = APIClient()
        token = AccessToken(); token["user_id"] = user.id
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        return client

    def score(self, user, slug, value, day, late=False):
        Score.objects.create(user=user, game=self.games[slug], score=value, date=day, is_late=late)

    def patch(self, user, data):
        return self.client_for(user).patch("/api/auth/profile/", data, format="json")

    # --- personnalisation ----------------------------------------------------

    def test_customize(self):
        cube = ["rose", "blanc", "rose"] * 3
        r = self.patch(self.bob, {"avatar": cube, "banner_color": "marron", "banner_pattern": "points"})
        self.assertEqual(r.status_code, 200)
        data = APIClient().get(f"/api/players/{self.bob.id}/").data
        self.assertEqual((data["avatar"], data["banner"]), (cube, {"color": "marron", "pattern": "points"}))
        self.assertEqual(self.client_for(self.bob).get("/api/auth/me/").data["avatar"], cube)
        self.patch(self.bob, {"avatar": None, "banner_color": None})
        self.bob.refresh_from_db()
        self.assertIsNone(self.bob.avatar)
        self.assertEqual(APIClient().get(f"/api/players/{self.bob.id}/").data["avatar"], default_cube(self.bob))

    def test_royal_cube_is_refused_except_for_the_creator(self):
        r = self.patch(self.bob, {"avatar": ROYAL_CUBE})
        self.assertEqual((r.status_code, r.data["error"]), (400, ROYAL_ERROR))
        User.objects.filter(pk=self.bob.pk).update(is_creator=True)
        self.assertEqual(self.patch(self.bob, {"avatar": ROYAL_CUBE}).status_code, 200)

    def test_invalid_values_change_nothing(self):
        for data in ({"avatar": ["rouge"] * 8}, {"avatar": ["#fff"] * 9}, {"avatar": "rouge"}, {"avatar": [["x"]] * 9},
                     {"banner_color": "fluo"}, {"banner_pattern": "rayures"}, {"shown_badges": ["nr"]},
                     {"banner_color": "rose", "shown_badges": "nr"}):
            self.assertEqual(self.patch(self.bob, data).status_code, 400, data)
        self.bob.refresh_from_db()
        self.assertEqual((self.bob.avatar, self.bob.banner_color, self.bob.shown_badges), (None, "", None))

    def test_login_required(self):
        self.assertEqual(APIClient().patch("/api/auth/profile/", {"banner_color": "rose"}, format="json").status_code, 401)

    # --- badges --------------------------------------------------------------

    def test_displayed_badges(self):
        keys = lambda: [b["key"] for b in displayed_badges(self.alice)]
        # sans choix : soutien, puis les modes infinis du meilleur palier au moins bon
        self.assertEqual(keys(), ["supporter", "nr", "cubeur"])
        self.assertEqual(self.patch(self.alice, {"shown_badges": ["cubeur", "supporter"]}).status_code, 200)
        self.alice.refresh_from_db()
        self.assertEqual(keys(), ["cubeur", "supporter"])
        self.alice.is_supporter = False  # badge retiré dans l'admin : il disparaît
        self.assertEqual(keys(), ["cubeur"])
        self.alice.shown_badges = []
        self.assertEqual(keys(), [])

    def test_creator_badge_comes_first(self):
        self.alice.is_creator = True
        self.assertEqual([b["key"] for b in displayed_badges(self.alice)][:2], ["creator", "supporter"])
        self.assertEqual(self.patch(self.bob, {"shown_badges": ["creator"]}).status_code, 400)

    def test_only_the_first_badge_goes_with_the_name(self):
        self.assertEqual([b["key"] for b in name_badges(self.alice)], ["supporter"])
        profile = self.patch(self.alice, {"shown_badges": ["nr", "cubeur", "supporter"]}).json()
        self.assertEqual([b["key"] for b in profile["badges"]], ["nr"])
        self.assertEqual([b["key"] for b in profile["shown_badges"]], ["nr", "cubeur", "supporter"])
        self.assertEqual([b["key"] for b in self.patch(self.alice, {"shown_badges": []}).json()["badges"]], [])

    def test_three_badges_at_most(self):
        User.objects.filter(pk=self.alice.pk).update(is_creator=True)
        self.alice.refresh_from_db()
        for shown in (["creator", "cubeur", "nr", "supporter"], ["nr", "nr"]):
            self.assertEqual(self.patch(self.alice, {"shown_badges": shown}).status_code, 400)

    # --- statistiques --------------------------------------------------------

    def test_victories_follow_the_leaderboard_rules(self):
        monday = date(2026, 12, 7)
        self.score(self.alice, "cubeur", 1, monday)   # coup de bol = perfect : ex æquo
        self.score(self.bob, "cubeur", 2, monday)
        self.score(self.alice, "location", 4000, monday)
        self.score(self.bob, "location", 3000, monday)
        self.score(self.bob, "nr", 1, monday, late=True)          # en décalé : ne compte pas
        self.score(self.bob, "nr", 1, monday + timedelta(days=7))  # semaine en cours
        self.score(self.bob, "podium", 0, monday + timedelta(days=8))  # aujourd'hui
        v = compute_victories(monday + timedelta(days=8))
        self.assertEqual(v[self.alice.id], {"games": {"cubeur": 1, "location": 1}, "days": 1, "weeks": 1})
        self.assertEqual(v[self.bob.id], {"games": {"cubeur": 1, "nr": 1}, "days": 1, "weeks": 0})

    def test_public_profile(self):
        monday = date(2026, 12, 7)
        self.score(self.alice, "cubeur", 2, monday)
        self.score(self.alice, "podium", 3, monday)
        self.score(self.alice, "nr", 1, monday + timedelta(days=1), late=True)
        for found, status in ((12, "lost"), (30, "lost")):
            run = EndlessRun.objects.create(user=self.alice, game="cubeur", status=status, lives=0, found_count=found)
            EndlessRun.objects.filter(pk=run.pk).update(started_at=datetime(2026, 12, 9, tzinfo=dt_timezone.utc))
        with at_paris(2026, 12, 15):
            data = APIClient().get(f"/api/players/{self.alice.id}/").data
        self.assertEqual(data["stats"], {"days_played": 2, "best_streak": 0, "perfects": 1, "weeks_won": 1})
        self.assertEqual((data["top1"]["total"], data["top1"]["days"], data["top1"]["games"]["podium"]), (2, 1, 1))
        self.assertEqual(data["endless"][0], {
            "game": "cubeur", "level": 31, "tier": "bronze", "next": {"tier": "silver", "level": 50},
        })
        self.assertEqual(data["endless"][1]["next"], {"tier": "bronze", "level": 25})
        self.assertIsNone(data["endless"][3]["next"])  # or gagné : l'arc-en-ciel reste secret
        self.assertEqual((data["since"], data["crowned"], data["is_me"]), (monday, True, False))
        self.assertNotIn("2008MART01", str(data))  # l'ID WCA reste privé

    def test_rank_of_the_day_is_separate_from_days_won(self):
        day = date(2026, 12, 8)
        self.score(self.alice, "cubeur", 2, day)
        self.score(self.bob, "cubeur", 4, day)

        def top1(user):
            data = APIClient().get(f"/api/players/{user.id}/").data["top1"]
            return data["today_rank"], data["days"]

        with at_paris(2026, 12, 8):  # journée en cours : un rang, pas encore de victoire
            self.assertEqual((top1(self.alice), top1(self.bob)), ((1, 0), (2, 0)))
        with at_paris(2026, 12, 9):  # terminée : la victoire est comptée, plus de rang tant qu'il n'a pas joué
            self.assertEqual((top1(self.alice), top1(self.bob)), ((None, 1), (None, 0)))

    def test_empty_and_unknown_players(self):
        data = self.client_for(self.bob).get(f"/api/players/{self.bob.id}/").data
        self.assertEqual((data["since"], data["top1"]["total"], data["is_me"]), (None, 0, True))
        self.assertEqual(APIClient().get("/api/players/999999/").status_code, 404)

    def test_leaderboards_give_player_and_badges(self):
        day = date(2026, 12, 1)
        self.score(self.alice, "cubeur", 2, day)
        with at_paris(2026, 12, 3):
            rows = (
                APIClient().get(f"/api/leaderboard/?game=cubeur&date={day}").data[0],
                APIClient().get(f"/api/leaderboard/general/?period=week&date={day}").data["rows"][0],
            )
        for row in rows:
            self.assertEqual(row["user_id"], self.alice.id)
            self.assertEqual([b["key"] for b in row["badges"]], ["supporter"])
