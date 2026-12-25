"""Paliers des badges du mode infini, et rattrapage des parties Cubeur déjà jouées."""
from datetime import datetime, timezone as dt_timezone
from importlib import import_module

from django.apps import apps
from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from core import endless
from core.models import EndlessRun, User


class EndlessBadgeTests(TestCase):
    def setUp(self):
        self.user = User.objects.create(wca_id="2008MART01", pseudo="Alice")

    def award(self, game, found, status="active"):
        self.user.endless_badges = {}
        return endless.award_badge(EndlessRun(user=self.user, game=game, status=status, found_count=found, lives=1))

    def test_steps(self):
        """Atteindre le niveau suffit : 29 niveaux réussis = niveau 30."""
        expected = {
            "cubeur": {28: None, 29: "bronze", 48: "bronze", 49: "silver", 99: "gold", 199: "rainbow"},
            "compet": {23: None, 24: "bronze", 48: "bronze", 49: "silver", 74: "gold", 149: "rainbow"},
            "podium": {28: None, 29: "bronze", 49: "silver", 99: "gold", 199: "rainbow"},
            "nr": {48: None, 49: "bronze", 99: "silver", 199: "gold", 499: "rainbow"},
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

    def test_backfill_when_reaching_a_level_became_enough(self):
        runs = {
            "Alice": ("cubeur", 29, {}, {"cubeur": "bronze"}),
            "Bob": ("nr", 48, {}, {}),
            "Carol": ("nr", 99, {"nr": "bronze", "podium": "gold"}, {"nr": "silver", "podium": "gold"}),
            "Dan": ("compet", 49, {"compet": "gold"}, {"compet": "gold"}),  # on ne perd rien
            "Eve": ("compet", 24, {}, {"compet": "bronze"}),
        }
        for i, (pseudo, (game, found, before, _)) in enumerate(runs.items()):
            user, _ = User.objects.update_or_create(pseudo=pseudo, defaults={"endless_badges": before, "wca_id": f"2010TEST0{i}"})
            run = EndlessRun.objects.create(user=user, game=game, status="lost", lives=0, found_count=found)
            EndlessRun.objects.filter(id=run.id).update(started_at=datetime(2026, 12, 10, tzinfo=dt_timezone.utc))
        import_module("core.migrations.0025_badges_at_level_reached").give_badges(apps, None)
        badges = {u.pseudo: u.endless_badges for u in User.objects.all()}
        self.assertEqual(badges, {pseudo: after for pseudo, (*_, after) in runs.items()})

    def test_animation_shown_once_for_badges_already_won(self):
        token = AccessToken()
        token["user_id"] = self.user.id
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        User.objects.filter(id=self.user.id).update(endless_badges={"cubeur": "gold", "nr": "bronze"})
        run = EndlessRun.objects.create(user=self.user, game="cubeur", status="lost", lives=0, found_count=120)
        EndlessRun.objects.filter(id=run.id).update(started_at=datetime(2026, 12, 10, tzinfo=dt_timezone.utc))

        def pending():
            return client.get("/api/endless/?game=podium").data["badges_to_celebrate"]

        def seen(game, tier):
            return client.post("/api/endless/badge-seen/", {"game": game, "tier": tier}, format="json").status_code

        self.assertEqual(pending(), [
            {"game": "cubeur", "tier": "gold", "level": 121, "status": "lost"},
            {"game": "nr", "tier": "bronze", "level": 50, "status": "lost"},
        ])
        self.assertEqual((seen("cubeur", "gold"), seen("nr", "silver"), seen("nr", "?")), (200, 400, 400))
        self.assertEqual([b["game"] for b in pending()], ["nr"])
        self.assertEqual((seen("nr", "bronze"), seen("cubeur", "bronze")), (200, 200))  # un vieux palier ne fait rien revenir
        self.assertEqual(pending(), [])
        User.objects.filter(id=self.user.id).update(endless_badges={"cubeur": "gold", "nr": "silver"})
        self.assertEqual([(b["game"], b["tier"]) for b in pending()], [("nr", "silver")])
