"""
Série 🔥 d'avant décembre, calculée une fois (compute_streak_history) et
raccordée à la série depuis le 1er décembre (streak_for_user).
"""
from datetime import date, timedelta
from io import StringIO

from django.core.management import call_command
from django.test import TestCase

from core.leaderboards import history_complete_days, history_streaks, streak_for_user
from core.models import (
    ChampionshipResult, Competition, Cubeur, DailyChallenge, DailyProgress, Event, Game, Score, User,
)

ALL = ["cubeur", "compet", "ranking", "podium", "nr", "location"]
BEFORE_LAUNCH = ["cubeur", "compet", "ranking", "podium", "location"]
BUG_DAY = date(2026, 11, 14)


def days(start, end):
    d = start
    while d <= end:
        yield d
        d += timedelta(days=1)


class StreakHistoryTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.games = {s: Game.objects.get_or_create(slug=s, defaults={"name": s})[0] for s in ALL}
        cls.alice = User.objects.create(wca_id="2008MART01", pseudo="Alice")
        cls.bob = User.objects.create(wca_id="2009DURA01", pseudo="Bob")

        # Podium du 14/11 : 1er, 2e, et un 3e introuvable
        event = Event.objects.create(slug="333", name="3x3x3")
        comp = Competition.objects.create(wca_id="C1", name="Comp", month="11", year="2026",
                                          day_count=1, latitude=48.8, longitude=2.3, date_from=date(2026, 11, 8))
        cls.podium = []
        for pos, name in [(1, "Un"), (2, "Deux"), (3, "Trois")]:
            c = Cubeur.objects.create(wca_id=f"2020PODI0{pos}", first_name=name, last_name=name, wca_year=2020)
            ChampionshipResult.objects.create(competition=comp, event=event, cubeur=c, position=pos)
            cls.podium.append(c)
        DailyChallenge.objects.create(date=BUG_DAY, cubeur=cls.podium[0], competition=comp,
                                      podium_competition=comp, podium_event=event)

    def play(self, user, day, games=None, late=False):
        games = games or (ALL if day >= date(2026, 12, 1) else BEFORE_LAUNCH)
        for g in games:
            Score.objects.create(user=user, game=self.games[g], date=day, score=2, is_late=late)

    def compute(self, user):
        carry, best = history_streaks(history_complete_days().get(user.pk, set()))
        user.streak_carry, user.streak_best_before = carry, best
        return carry, best

    # ── avant décembre ──

    def test_run_up_to_november_30_is_carried(self):
        for d in days(date(2026, 11, 20), date(2026, 11, 30)):
            self.play(self.alice, d)
        self.assertEqual(self.compute(self.alice), (11, 11))

    def test_hole_before_december_resets_carry(self):
        for d in days(date(2026, 11, 1), date(2026, 11, 10)):
            self.play(self.alice, d)
        self.play(self.alice, date(2026, 11, 29))
        self.play(self.alice, date(2026, 11, 30))
        self.assertEqual(self.compute(self.alice), (2, 10))

    def test_late_scores_do_not_count(self):
        self.play(self.alice, date(2026, 11, 30), late=True)
        self.assertEqual(self.compute(self.alice), (0, 0))

    # ── Podium du 14/11 ──

    def play_bug_day(self, user, found):
        self.play(user, BUG_DAY, [g for g in BEFORE_LAUNCH if g != "podium"])
        DailyProgress.objects.create(user=user, date=BUG_DAY,
                                     podium_guesses=[{"id": c.id, "correct": True} for c in found])

    def test_bug_day_validated_with_first_and_second(self):
        for d in days(date(2026, 11, 13), date(2026, 11, 15)):
            if d != BUG_DAY:
                self.play(self.alice, d)
        self.play_bug_day(self.alice, self.podium[:2])
        self.assertIn(BUG_DAY, history_complete_days()[self.alice.pk])

    def test_bug_day_not_validated_without_second(self):
        self.play_bug_day(self.bob, [self.podium[0]])
        self.assertNotIn(BUG_DAY, history_complete_days().get(self.bob.pk, set()))

    def test_bug_day_needs_other_games_on_time(self):
        DailyProgress.objects.create(user=self.bob, date=BUG_DAY,
                                     podium_guesses=[{"id": c.id} for c in self.podium[:2]])
        self.assertNotIn(BUG_DAY, history_complete_days().get(self.bob.pk, set()))

    # ── raccord avec décembre ──

    def test_carry_added_when_december_unbroken(self):
        for d in days(date(2026, 11, 26), date(2026, 12, 3)):
            self.play(self.alice, d)
        self.compute(self.alice)
        s = streak_for_user(self.alice, today=date(2026, 12, 3))
        self.assertEqual(s, {"current": 8, "best": 8, "today_done": True})

    def test_carry_kept_while_today_not_done(self):
        for d in days(date(2026, 11, 28), date(2026, 12, 2)):
            self.play(self.alice, d)
        self.compute(self.alice)
        s = streak_for_user(self.alice, today=date(2026, 12, 3))  # 3/12 pas encore joué
        self.assertEqual((s["current"], s["today_done"]), (5, False))
        s = streak_for_user(self.alice, today=date(2026, 12, 1))  # 1er/12 fait : 1 + report de 3
        self.assertEqual((s["current"], s["today_done"]), (4, True))
        # 1er/12 au matin, pas encore joué : la série de novembre reste en vie
        for d in days(date(2026, 11, 28), date(2026, 11, 30)):
            self.play(self.bob, d)
        self.compute(self.bob)
        s = streak_for_user(self.bob, today=date(2026, 12, 1))
        self.assertEqual((s["current"], s["today_done"]), (3, False))

    def test_carry_dropped_after_december_hole(self):
        for d in days(date(2026, 11, 28), date(2026, 12, 1)):
            self.play(self.alice, d)
        for d in days(date(2026, 12, 3), date(2026, 12, 5)):  # trou le 2/12
            self.play(self.alice, d)
        self.compute(self.alice)
        s = streak_for_user(self.alice, today=date(2026, 12, 5))
        self.assertEqual((s["current"], s["best"]), (3, 4))  # meilleure = 28/11 -> 1er/12

    def test_best_before_december_kept(self):
        for d in days(date(2026, 9, 1), date(2026, 9, 20)):
            self.play(self.alice, d)
        self.play(self.alice, date(2026, 12, 1))
        self.compute(self.alice)
        s = streak_for_user(self.alice, today=date(2026, 12, 1))
        self.assertEqual((s["current"], s["best"]), (1, 20))

    # ── commande ──

    def test_command_dry_run_then_apply(self):
        for d in days(date(2026, 11, 29), date(2026, 12, 1)):
            self.play(self.alice, d)
        out = StringIO()
        call_command("compute_streak_history", stdout=out)
        self.alice.refresh_from_db()
        self.assertEqual(self.alice.streak_carry, 0)  # lecture seule
        self.assertIn("report au 30/11 = 2", out.getvalue())
        call_command("compute_streak_history", "--apply", stdout=StringIO())
        call_command("compute_streak_history", "--apply", stdout=StringIO())  # relançable
        self.alice.refresh_from_db()
        self.assertEqual((self.alice.streak_carry, self.alice.streak_best_before), (2, 2))
