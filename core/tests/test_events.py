"""Calendrier des épreuves : arrivée du FTO (janvier 2027), départ du Clock (après les Worlds)."""
from datetime import date
from io import StringIO
from unittest.mock import MagicMock, patch

from django.core.management import call_command
from django.test import SimpleTestCase, TestCase

from core.cubeur_weight import base_score, counting_groups, drawable_cubeurs, scores_for
from core.events import event_counts
from core.management.commands.generate_daily_challenge import Command as GenerateCommand
from core.models import Competition, Cubeur, CubeurRanking, Event
from core.tests.test_dates import at_paris
from core.views import cubeur_comparison

FTO_EVE, FTO_DAY = date(2027, 1, 14), date(2027, 1, 15)
CLOCK_LAST, CLOCK_END = date(2027, 7, 25), date(2027, 7, 26)


class CalendarTests(SimpleTestCase):
    def test_fto_counts_from_january_15(self):
        self.assertFalse(event_counts("fto", FTO_EVE))
        self.assertTrue(event_counts("fto", FTO_DAY))

    def test_clock_counts_until_the_last_day_of_worlds(self):
        self.assertTrue(event_counts("clock", CLOCK_LAST))
        self.assertFalse(event_counts("clock", CLOCK_END))

    def test_other_events_always_count(self):
        for day in (FTO_EVE, FTO_DAY, CLOCK_END):
            self.assertTrue(event_counts("333", day))

    def test_default_day_is_paris_day(self):
        with at_paris(2027, 1, 14, 23, 59):
            self.assertFalse(event_counts("fto"))
        with at_paris(2027, 1, 15, 0, 1):
            self.assertTrue(event_counts("fto"))


class ScoreTests(SimpleTestCase):
    SIZES = {"333": 1000, "fto": 300, "clock": 1000}

    def score(self, ranks, day):
        return base_score(ranks, self.SIZES, day=day)

    def test_fto_ignored_then_counted(self):
        self.assertEqual(self.score({"fto": 1}, FTO_EVE), 1)
        self.assertGreater(self.score({"fto": 1}, FTO_DAY), 300)

    def test_clock_counted_then_ignored(self):
        self.assertGreater(self.score({"clock": 1}, CLOCK_LAST), 300)
        self.assertEqual(self.score({"clock": 1}, CLOCK_END), 1)

    def test_versatility_is_shared_between_counting_groups_only(self):
        self.assertEqual([len(counting_groups(d)) for d in (FTO_EVE, FTO_DAY, CLOCK_END)], [12, 13, 12])
        self.assertEqual(self.score({"333": 30}, FTO_EVE), self.score({"333": 30}, CLOCK_END))


class DatabaseTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.events = {"fto": Event.objects.get(slug="fto")}  # créé par la migration 0023
        for slug in ("333", "clock"):
            cls.events[slug] = Event.objects.get_or_create(slug=slug, defaults={"name": slug})[0]
        cls.cubeurs = {}
        for n, slug in enumerate(("333", "clock", "fto")):
            cls.cubeurs[slug] = c = Cubeur.objects.create(
                wca_id=f"2020T{n:03d}01", first_name="A", last_name=slug, wca_year=2020)
            CubeurRanking.objects.create(cubeur=c, event=cls.events[slug], result_type="average", national_rank=1)

    def picked_events(self, day):
        """Épreuves que « Devine le classement » peut tirer ce jour-là."""
        seen = {}
        other = Cubeur(id=0)
        with patch("core.management.commands.generate_daily_challenge.random.choices",
                   side_effect=lambda items, weights, k: seen.update(items=items) or items[:1]):
            GenerateCommand()._pick_ranking(other, day)
        return {r.event.slug for r in seen["items"]}

    def test_ranking_game_follows_the_challenge_day(self):
        self.assertEqual(self.picked_events(FTO_EVE), {"333", "clock"})
        self.assertEqual(self.picked_events(FTO_DAY), {"333", "clock", "fto"})
        self.assertEqual(self.picked_events(CLOCK_END), {"333", "fto"})

    def test_scores_follow_today(self):
        fto = self.cubeurs["fto"].id
        with at_paris(2027, 1, 14):
            self.assertEqual(scores_for([fto])[fto], 1)
        with at_paris(2027, 1, 15):
            self.assertGreater(scores_for([fto])[fto], 1)

    def test_daily_cubeur_needs_a_counting_event(self):
        names = lambda day: set(drawable_cubeurs(day).values_list("last_name", flat=True))
        self.assertEqual(names(FTO_EVE), {"333", "clock"})
        self.assertEqual(names(FTO_DAY), {"333", "clock", "fto"})
        self.assertEqual(names(CLOCK_END), {"333", "fto"})

    def test_fto_is_compared_in_the_cubeur_grid(self):
        comparison = cubeur_comparison(self.cubeurs["fto"], self.cubeurs["333"])
        self.assertEqual(comparison["rankings"]["fto_average"], {"value": 1, "target": None, "status": "wrong"})

    def imported_rank_files(self, *day):
        """Classements lus par l'import des cubeurs, et rangs enregistrés pour un cubeur."""
        urls = []

        def fake_get(url, timeout=None):
            urls.append(url)
            r = MagicMock(status_code=200)
            rank = [{"eventId": s, "rank": {"country": 7}, "best": 900} for s in ("333", "fto", "clock")]
            r.json.return_value = (
                {"items": [{"personId": "2020NEWW01", "rank": {"country": 1}}]} if "/rank/FR/" in url else
                {"country": "FR", "name": "A B", "numberOfCompetitions": 1,
                 "medals": {"gold": 0, "silver": 0, "bronze": 0}, "rank": {"singles": rank, "averages": rank}})
            return r

        with at_paris(*day), patch("core.management.commands.import_cubeurs.requests.get", side_effect=fake_get):
            call_command("import_cubeurs", stdout=StringIO())
        return {u.rsplit("/", 1)[-1].removesuffix(".json") for u in urls if "/rank/FR/" in u}

    def test_import_pool_follows_the_calendar_but_ranks_are_always_saved(self):
        self.assertEqual(self.imported_rank_files(2027, 1, 14) & {"fto", "clock"}, {"clock"})
        self.assertTrue(CubeurRanking.objects.filter(cubeur__wca_id="2020NEWW01", event__slug="fto").exists())
        self.assertEqual(self.imported_rank_files(2027, 1, 15) & {"fto", "clock"}, {"clock", "fto"})
        self.assertEqual(self.imported_rank_files(2027, 7, 26) & {"fto", "clock"}, {"fto"})

    def test_competition_import_keeps_fto_and_clock(self):
        comp = {
            "id": "EspritCubizarreAnglet2027", "name": "Anglet", "isCanceled": False,
            "date": {"from": "2027-01-02", "till": "2027-01-03", "numberOfDays": 2},
            "organisers": [], "wcaDelegates": [], "events": ["333", "clock", "fto"],
            "venue": {"coordinates": {"latitude": 43.5, "longitude": -1.5}},
        }
        response = MagicMock(status_code=200)
        response.json.return_value = {"items": [comp]}
        with patch("core.management.commands.import_comps.requests.get", return_value=response), \
             patch("core.management.commands.import_comps.sync_comps"), \
             patch("core.management.commands.import_comps.date", wraps=date) as fake_date:
            fake_date.today.return_value = date(2027, 1, 9)
            call_command("import_comps", stdout=StringIO())
        saved = Competition.objects.get(wca_id=comp["id"])
        self.assertEqual(set(saved.events.values_list("slug", flat=True)), {"333", "clock", "fto"})
