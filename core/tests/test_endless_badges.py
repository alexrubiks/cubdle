"""Paliers des badges du mode infini, et rattrapage des parties Cubeur déjà jouées."""
from datetime import datetime, timezone as dt_timezone
from importlib import import_module

from django.apps import apps
from django.test import TestCase

from core import endless
from core.models import EndlessRun, User


class EndlessBadgeTests(TestCase):
    def setUp(self):
        self.user = User.objects.create(wca_id="2008MART01", pseudo="Alice")

    def award(self, game, found, status="active"):
        self.user.endless_badges = {}
        return endless.award_badge(EndlessRun(user=self.user, game=game, status=status, found_count=found, lives=1))

    def test_steps(self):
        expected = {
            "cubeur": {29: None, 30: "bronze", 50: "silver", 100: "gold", 200: "rainbow"},
            "compet": {29: None, 30: "bronze", 50: "silver", 100: "gold", 200: "rainbow"},
            "podium": {29: None, 30: "bronze", 50: "silver", 100: "gold", 230: "gold"},
            "nr": {49: None, 50: "bronze", 100: "silver", 200: "gold", 800: "gold"},
        }
        for game, steps in expected.items():
            for found, tier in steps.items():
                self.assertEqual(self.award(game, found), tier, (game, found))

    def test_completing_a_game_gives_the_rainbow(self):
        for game in endless.RULES:
            self.assertEqual(self.award(game, 5, status="completed"), "rainbow")

    def test_backfill_uses_best_cubeur_run_since_launch(self):
        bob = User.objects.create(wca_id="2009DURA01", pseudo="Bob")
        carol = User.objects.create(wca_id="2010ROUX01", pseudo="Carol")
        for user, found, day in ((self.user, 33, 10), (self.user, 4, 12), (bob, 29, 10), (carol, 60, None)):
            run = EndlessRun.objects.create(user=user, status="lost", lives=0, found_count=found)
            started = datetime(2026, 12, day, tzinfo=dt_timezone.utc) if day else datetime(2026, 11, 28, tzinfo=dt_timezone.utc)
            EndlessRun.objects.filter(id=run.id).update(started_at=started)
        import_module("core.migrations.0021_backfill_endless_badges").give_badges(apps, None)
        badges = {u.pseudo: u.endless_badges for u in User.objects.all()}
        self.assertEqual(badges, {"Alice": {"cubeur": "bronze"}, "Bob": {}, "Carol": {}})
