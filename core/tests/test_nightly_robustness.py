"""Tâche de nuit : un incident réseau ne doit ni bloquer le défi du jour, ni désactiver les cubeurs."""
from io import StringIO
from unittest.mock import MagicMock, patch

import requests
from django.core.management import call_command
from django.test import TestCase

from core.management.commands.generate_daily_challenge import Command as GenerateCommand
from core.models import Cubeur, Event

CUBEURS = "core.management.commands.import_cubeurs.requests.get"
GENERATE = "core.management.commands.generate_daily_challenge.requests.get"


def ok(payload):
    r = MagicMock(status_code=200)
    r.json.return_value = payload
    r.raise_for_status.return_value = None
    return r


def http_error(status=500):
    r = MagicMock(status_code=status)
    r.raise_for_status.side_effect = requests.HTTPError(f"{status}")
    return r


def person(wca_id):
    return {"country": "FR", "name": f"Prénom {wca_id}", "numberOfCompetitions": 3,
            "medals": {"gold": 0, "silver": 0, "bronze": 0},
            "rank": {"singles": [{"eventId": "333", "rank": {"country": 5}, "best": 900}], "averages": []}}


class ImportCubeursTests(TestCase):
    def setUp(self):
        Event.objects.update_or_create(slug="333", defaults={"name": "3x3x3", "has_avg": False})
        Event.objects.exclude(slug="333").delete()

    def run_import(self, ranked_ids, persons=None, rank_fails=False):
        persons = persons or {}

        def fake_get(url, timeout=None):
            if "/rank/FR/" in url:
                return http_error() if rank_fails else ok(
                    {"items": [{"personId": i, "rank": {"country": n}} for n, i in enumerate(ranked_ids, 1)]})
            wca_id = url.rsplit("/", 1)[-1].removesuffix(".json")
            return persons.get(wca_id) or ok(person(wca_id))

        with patch(CUBEURS, side_effect=fake_get):
            call_command("import_cubeurs", stdout=StringIO())

    def make_active(self, n):
        for i in range(n):
            Cubeur.objects.create(wca_id=f"2010ACTI{i:02d}", first_name="A", last_name="B", wca_year=2010, is_active=True)

    def test_one_failing_cubeur_does_not_stop_the_import(self):
        self.run_import(["2020AAAA01", "2020BBBB01", "2020CCCC01"], persons={"2020BBBB01": http_error()})
        self.assertEqual(set(Cubeur.objects.values_list("wca_id", flat=True)), {"2020AAAA01", "2020CCCC01"})

    def test_normal_run_deactivates_cubeurs_out_of_the_rankings(self):
        self.make_active(2)
        self.run_import(["2020AAAA01", "2020BBBB01", "2020CCCC01"])
        self.assertEqual(Cubeur.objects.filter(is_active=False).count(), 2)

    def test_incomplete_rankings_deactivate_nobody(self):
        self.make_active(5)
        with self.assertRaises(Exception):  # aucune liste du tout : la commande s'arrête sans rien toucher
            self.run_import([], rank_fails=True)
        self.assertEqual(Cubeur.objects.filter(is_active=True).count(), 5)

    def test_suspiciously_short_list_deactivates_nobody(self):
        self.make_active(10)
        self.run_import(["2020AAAA01"])
        self.assertEqual(Cubeur.objects.filter(is_active=False).count(), 0)


class AvatarTests(TestCase):
    def setUp(self):
        self.cubeur = Cubeur.objects.create(wca_id="2010TEST01", first_name="A", last_name="B", wca_year=2010)
        self.cmd = GenerateCommand(stdout=StringIO())

    def test_avatar_from_api(self):
        with patch(GENERATE, return_value=ok({"person": {"avatar": {"url": "https://img/a.jpg"}}})):
            self.assertEqual(self.cmd._get_avatar_url(self.cubeur), "https://img/a.jpg")
        self.cubeur.refresh_from_db()
        self.assertEqual(self.cubeur.avatar_url, "https://img/a.jpg")

    def test_falls_back_to_profile_page(self):
        page = MagicMock(status_code=200, text='<img class="avatar" src="https://img/b.jpg">')
        with patch(GENERATE, side_effect=[ok({"unexpected": True}), page]):
            self.assertEqual(self.cmd._get_avatar_url(self.cubeur), "https://img/b.jpg")

    def test_network_errors_never_break_generation(self):
        with patch(GENERATE, side_effect=requests.ConnectionError()):
            self.assertIsNone(self.cmd._get_avatar_url(self.cubeur))
