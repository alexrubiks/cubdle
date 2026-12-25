"""Badges de collection : chaque règle, le 1er calcul silencieux et l'attribution à l'envoi d'un score."""
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from core import badges
from core.leaderboards import GAME_SORT_ORDER
from core.models import Cubeur, DailyChallenge, Game, Score, User
from core.tests.test_dates import at_paris

PARIS = ZoneInfo("Europe/Paris")
PERFECT = {"cubeur": 2, "compet": 2, "ranking": 0, "podium": 0, "nr": 1, "location": 5000}
PLAIN = {"cubeur": 6, "compet": 6, "ranking": 9, "podium": 4, "nr": 5, "location": 3000}
DAY = date(2026, 12, 10)


class BadgeCase(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.games = {s: Game.objects.get_or_create(slug=s, defaults={"name": s})[0] for s in GAME_SORT_ORDER}

    def setUp(self):
        self.user = User.objects.create(wca_id="2008MART01", pseudo="Alice")

    def play(self, day=DAY, at="12:00", late=False, skip=(), played_on=None, **scores):
        """Une journée complète (sauf `skip`), à l'heure `at` ; scores banals sauf ceux donnés."""
        hour, minute = map(int, at.split(":"))
        when = datetime.combine(played_on or day, datetime.min.time(), PARIS).replace(hour=hour, minute=minute)
        for slug, score in {**PLAIN, **scores}.items():
            if slug in skip:
                continue
            row = Score.objects.create(user=self.user, game=self.games[slug], date=day, score=score, is_late=late)
            Score.objects.filter(pk=row.pk).update(played_at=when)

    def play_days(self, first, count, **kwargs):
        for i in range(count):
            self.play(first + timedelta(days=i), **kwargs)

    def earned(self):
        return badges.earned_badges(self.user)

    def assertWon(self, key, tier=1):
        self.assertEqual(self.earned().get(key), tier)

    def assertNotWon(self, key):
        self.assertNotIn(key, self.earned())


class RuleTests(BadgeCase):
    def test_nothing_for_an_ordinary_day(self):
        self.play()
        self.assertEqual(self.earned(), {})

    def test_streak_tiers(self):
        for best, tier in ((14, None), (15, 1), (30, 2), (99, 2), (100, 3), (365, 4)):
            self.user.streak_best_before = best
            self.assertEqual(self.earned().get("streak"), tier, best)

    def test_perfect_tiers(self):
        self.play_days(DAY, 1, **PERFECT)
        self.assertNotWon("perfects")
        self.play(DAY + timedelta(days=1), **PERFECT)
        self.assertWon("perfects", 1)
        for value, tier in ((9, 0), (10, 1), (49, 1), (50, 2), (200, 3), (500, 4)):
            self.assertEqual(badges.tier_for(value, badges.PERFECT_STEPS), tier)

    def test_first_try(self):
        self.play(cubeur=2, compet=1)
        self.assertNotWon("coup-de-bol")
        self.play(DAY + timedelta(days=1), cubeur=1)
        self.assertWon("coup-de-bol")

    def test_bullseye_needs_five_days_in_a_row(self):
        self.play_days(DAY, 4, location=5000)
        self.play(DAY + timedelta(days=4), location=4999)
        self.play_days(DAY + timedelta(days=5), 4, location=5000)
        self.assertNotWon("dans-le-mille")
        self.play(DAY + timedelta(days=9), location=5000)
        self.assertWon("dans-le-mille")

    def test_full_card(self):
        self.play(**{**PERFECT, "nr": 2})
        self.assertNotWon("carton-plein")
        self.play(DAY + timedelta(days=1), **PERFECT)
        self.assertWon("carton-plein")

    def test_full_card_needs_six_games_so_not_before_december(self):
        self.play(date(2026, 11, 30), skip=["nr"], **{**PERFECT, "ranking": 1})
        self.assertNotWon("carton-plein")
        self.play(date(2026, 12, 1), **PERFECT)
        self.assertWon("carton-plein")

    def test_being_the_answer_counts_from_january_first(self):
        me = Cubeur.objects.create(wca_id=self.user.wca_id, first_name="A", last_name="B", wca_year=2008)
        for day, won in ((date(2026, 12, 31), False), (date(2027, 1, 1), True)):
            DailyChallenge.objects.update_or_create(date=day, defaults={"cubeur": me})
            self.play(day)
            self.assertEqual("cest-moi" in self.earned(), won, day)

    def test_owl(self):
        self.play(at="00:15")
        self.assertNotWon("noctambule")
        self.play(DAY + timedelta(days=1), at="00:14")
        self.assertWon("noctambule")

    def test_ninja(self):
        self.play(at="23:44")
        # Défi de la veille fini juste après minuit (accepté pour la série) : trop tard pour le ninja
        self.play(DAY + timedelta(days=1), at="00:01", played_on=DAY + timedelta(days=2))
        self.assertNotWon("ninja")
        self.assertNotWon("noctambule")
        self.play(DAY + timedelta(days=3), at="23:45")
        self.assertWon("ninja")

    def test_ninja_needs_every_game_in_the_window(self):
        self.play(at="23:50", skip=["nr"])
        Score.objects.create(user=self.user, game=self.games["nr"], date=DAY, score=3)
        Score.objects.filter(game=self.games["nr"]).update(played_at=datetime(2026, 12, 10, 18, tzinfo=PARIS))
        self.assertNotWon("ninja")

    def test_snail(self):
        self.play(cubeur=19)
        self.assertNotWon("escargot")
        self.play(DAY + timedelta(days=1), cubeur=20)
        self.assertWon("escargot")

    def test_month_needs_every_day(self):
        self.play_days(date(2027, 2, 1), 27)
        self.assertNotWon("2027-02")
        self.play(date(2027, 2, 28))
        self.assertWon("2027-02")

    def test_month_lost_when_a_day_is_caught_up_late(self):
        self.play_days(date(2027, 2, 1), 27)
        self.play(date(2027, 2, 28), late=True)
        self.assertNotWon("2027-02")

    def test_december_is_handled(self):
        self.play_days(date(2027, 12, 1), 31)
        self.assertWon("2027-12")
        self.assertWon("2027-noel")

    def test_special_day(self):
        self.play(date(2027, 3, 28), skip=["location"])
        self.assertNotWon("2027-paques")
        self.play(date(2027, 4, 1))
        self.assertWon("2027-poisson-avril")

    def test_any_single_day_is_enough_for_worlds(self):
        self.play(date(2027, 7, 21))
        self.assertNotWon("2027-worlds")
        self.play(date(2027, 7, 24))
        self.assertWon("2027-worlds")

    def test_late_games_never_count(self):
        self.play(late=True, at="00:05", **{**PERFECT, "cubeur": 1})
        self.assertEqual(self.earned(), {})

    def test_christmas_2026_gives_nothing(self):
        self.play(date(2026, 12, 25))
        self.assertEqual(self.earned(), {})


class AwardTests(BadgeCase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        token = AccessToken()
        token["user_id"] = self.user.id
        token["wca_id"] = self.user.wca_id
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")

    def submit(self, slug, score, now):
        with at_paris(*now):
            return self.client.post("/api/scores/submit/", {"game": slug, "score": score}, format="json")

    def test_first_computation_is_silent(self):
        self.play(cubeur=1)
        data = self.client.get("/api/auth/me/").data
        self.assertEqual(data["badges"], {"coup-de-bol": 1})
        self.assertEqual(data["new_badges"], [])

    def test_a_score_gives_the_badge_until_it_is_seen(self):
        badges.refresh(self.user)
        won = [{"key": "coup-de-bol", "tier": 1}]
        now = (2026, 12, 10, 12)
        self.assertEqual(self.submit("cubeur", 1, now).data["new_badges"], won)
        # Renvoyé (2e appareil, réseau) : toujours là tant que l'animation n'a pas été vue
        self.assertEqual(self.submit("cubeur", 1, now).data["new_badges"], won)
        self.assertEqual(self.client.post("/api/badges/seen/", {"key": "coup-de-bol", "tier": 1}, format="json").data["new_badges"], [])
        self.assertEqual(self.submit("compet", 5, now).data["new_badges"], [])

    def test_seen_rejects_badges_not_owned(self):
        badges.refresh(self.user)
        for body in ({"key": "ninja", "tier": 1}, {"key": ["x"], "tier": 1}, {"key": "ninja", "tier": "1"}, {}):
            self.assertEqual(self.client.post("/api/badges/seen/", body, format="json").status_code, 400, body)

    def test_badges_are_kept_for_life(self):
        self.play(cubeur=1)
        badges.refresh(self.user)
        Score.objects.all().delete()
        badges.refresh(self.user)
        self.assertEqual(self.user.badges, {"coup-de-bol": 1})

    def test_404(self):
        self.assertEqual(APIClient().post("/api/badges/404/").status_code, 401)
        self.assertEqual(self.client.post("/api/badges/404/").data["new_badges"], [{"key": "404", "tier": 1}])

    def test_badges_can_be_shown_next_to_the_name(self):
        self.play(cubeur=1)
        data = self.client.get(f"/api/players/{self.user.id}/").data
        self.assertEqual(data["owned_badges"], [{"key": "coup-de-bol", "type": "collection", "tier": 1}])
        self.assertEqual(data["badges"], data["owned_badges"])
        answer = self.client.patch("/api/auth/profile/", {"shown_badges": ["ninja"]}, format="json")
        self.assertEqual(answer.status_code, 400)

    def test_every_key_is_listed_once(self):
        self.assertEqual(len(badges.KEYS), 2 + 8 + 12 + 12)
        self.assertEqual(len(set(badges.KEYS)), len(badges.KEYS))
