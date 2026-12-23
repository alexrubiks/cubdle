"""Nombre de compétiteurs : rempli depuis les résultats, jamais affiché tant qu'il est inconnu."""
from io import StringIO
from unittest.mock import MagicMock, patch

import requests
from django.core.management import call_command
from django.test import TestCase

from core.models import Competition
from core.views import competition_comparison

GET = "core.management.commands.scrape_missing_data.requests.get"


def results(*person_ids, status=200):
    r = MagicMock(status_code=status)
    r.json.return_value = {"items": [{"personId": p} for p in person_ids]}
    return r


class ParticipantCountTests(TestCase):
    def setUp(self):
        self.new = self.make("New2026", -1)
        self.old = self.make("Old2025", 44)

    def make(self, wca_id, count):
        return Competition.objects.create(
            wca_id=wca_id, name=wca_id, month="mai", year="2026", day_count=1,
            participant_count=count, latitude=48, longitude=2,
        )

    def run_command(self, **mock):
        with patch(GET, **mock) as get:
            call_command("scrape_missing_data", stdout=StringIO())
        self.new.refresh_from_db()
        self.old.refresh_from_db()
        return get

    def test_counts_each_person_once_and_only_for_missing(self):
        get = self.run_command(return_value=results("A", "B", "A", "C"))
        self.assertEqual((self.new.participant_count, self.old.participant_count), (3, 44))
        self.assertEqual(get.call_count, 1)
        self.assertTrue(get.call_args[0][0].endswith("/results/New2026.json"))

    def test_failures_are_retried_later(self):
        for mock in ({"return_value": results(status=404)}, {"return_value": results()},
                     {"side_effect": requests.ConnectionError()}):
            self.run_command(**mock)
            self.assertEqual(self.new.participant_count, -1)
        self.run_command(return_value=results("A"))
        self.assertEqual(self.new.participant_count, 1)

    def test_unknown_count_is_never_sent_to_the_player(self):
        cell = competition_comparison(self.new, self.old)["participant_count"]
        self.assertEqual((cell["value"], cell["status"]), (None, "wrong"))
