from datetime import date, timedelta
from io import StringIO
from unittest.mock import MagicMock, patch

from django.core.management import call_command
from django.test import TestCase

from core.models import Competition, Event

OLD = (date.today() - timedelta(days=30)).isoformat()


def feed(*comps):
    r = MagicMock()
    r.json.return_value = {"items": list(comps)}
    return r


def comp(wca_id, name="Open", start=OLD):
    return {
        "id": wca_id, "name": name, "isCanceled": False,
        "date": {"from": start, "till": start, "numberOfDays": 1},
        "organisers": [{"name": "Orga"}], "wcaDelegates": [{"name": "Délégué"}],
        "venue": {"coordinates": {"latitude": 48.8, "longitude": 2.3}},
        "events": ["333"],
    }


class ImportCompsTests(TestCase):
    def setUp(self):
        Event.objects.get_or_create(slug="333", defaults={"name": "3x3x3"})
        # Le mode infini des compétitions (test_comp_game.py) ne bloque jamais l'import, même en panne
        sync = patch("core.management.commands.import_comps.sync_comps", side_effect=OSError("WCA en panne"))
        self.sync = sync.start()
        self.addCleanup(sync.stop)

    def run_import(self, *comps, refresh=False):
        args = ["--refresh"] if refresh else []
        with patch("core.management.commands.import_comps.requests.get", return_value=feed(*comps)):
            call_command("import_comps", *args, stdout=StringIO())

    def test_new_competition_waits_for_its_participant_count(self):
        self.run_import(comp("NewOpen2026"))
        c = Competition.objects.get(wca_id="NewOpen2026")
        self.assertEqual((c.participant_count, c.name, c.organizers), (-1, "Open", ["Orga"]))
        self.sync.assert_called_once()
        self.assertEqual(list(c.events.values_list("slug", flat=True)), ["333"])

    def test_known_competition_is_left_alone(self):
        self.run_import(comp("Known2026"))
        Competition.objects.filter(wca_id="Known2026").update(participant_count=44)
        self.run_import(comp("Known2026", name="Renamed"))
        c = Competition.objects.get(wca_id="Known2026")
        self.assertEqual((c.participant_count, c.name), (44, "Open"))

    def test_refresh_updates_fields_but_keeps_participant_count(self):
        self.run_import(comp("Known2026"))
        Competition.objects.filter(wca_id="Known2026").update(participant_count=44)
        self.run_import(comp("Known2026", name="Renamed"), refresh=True)
        c = Competition.objects.get(wca_id="Known2026")
        self.assertEqual((c.participant_count, c.name), (44, "Renamed"))

    def test_recent_competitions_are_not_imported_yet(self):
        self.run_import(comp("Soon2026", start=date.today().isoformat()))
        self.assertFalse(Competition.objects.filter(wca_id="Soon2026").exists())
