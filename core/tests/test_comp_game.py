"""Mode infini des compétitions : import des inscrits, horaires, partie unique, badges et classement."""
from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from core import comp_import
from core.models import CompChallenge, CompRun, Cubeur, User

UTC = dt_timezone.utc
SATURDAY = (datetime(2027, 1, 2, 7, 30, tzinfo=UTC), datetime(2027, 1, 2, 18, 10, tzinfo=UTC))
SUNDAY = (datetime(2027, 1, 3, 8, 0, tzinfo=UTC), datetime(2027, 1, 3, 15, 0, tzinfo=UTC))


def person(wca_id, rank, **extra):
    return {
        "wca_id": wca_id, "name": f"Prénom {wca_id}", "country": "FR", "gender": "m", "wca_year": int(wca_id[:4]),
        "competition_count": 10, "gold_count": 0, "silver_count": 0, "bronze_count": 0,
        "avatar_url": None, "ranks": {"333_average": rank}, **extra,
    }


def client_for(user):
    client = APIClient()
    token = AccessToken()
    token["user_id"] = user.id
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
    return client


class CompGameTests(TestCase):
    IDS = ["2010AAAA01", "2011BBBB01", "2012CCCC01", "2013DDDD01"]

    def setUp(self):
        cache.clear()
        self.challenge = CompChallenge.objects.create(
            wca_id="Anglet2027", name="Anglet 2027", city="Anglet",
            windows=[[t.isoformat() for t in day] for day in (SATURDAY, SUNDAY)],
            starts_at=SATURDAY[0], ends_at=SUNDAY[1], synced_at=SATURDAY[0],
            roster=[person(wca_id, rank) for rank, wca_id in enumerate(self.IDS, 1)],
        )
        # 2e de la liste : il doit donc trouver A, C puis D
        self.bob = User.objects.create(wca_id="2011BBBB01", pseudo="Bob")
        self.other = User.objects.create(wca_id="2015ZZZZ01", pseudo="Pas inscrit")
        self.now = SATURDAY[0] + timedelta(hours=1)
        clock = patch("core.comp_game.timezone.now", side_effect=lambda: self.now)
        clock.start()
        self.addCleanup(clock.stop)

    def state(self, user=None):
        return client_for(user or self.bob).get("/api/comps/Anglet2027/")

    def guess(self, wca_id, user=None):
        return client_for(user or self.bob).post("/api/comps/Anglet2027/guess/", {"wca_id": wca_id}, format="json")

    def home(self, user=None):
        return client_for(user or self.bob).get("/api/comps/").data

    def badge(self):
        self.bob.refresh_from_db()
        return (self.bob.badges or {}).get("comp:Anglet2027")

    def test_only_registered_players(self):
        self.assertEqual(APIClient().get("/api/comps/").data, [])
        self.assertEqual(APIClient().get("/api/comps/Anglet2027/").status_code, 401)
        self.assertEqual(self.home(self.other), [])
        self.assertEqual(self.state(self.other).status_code, 404)
        self.assertEqual(self.guess("2010AAAA01", self.other).status_code, 404)
        self.assertEqual(client_for(self.other).get("/api/comps/Anglet2027/leaderboard/").status_code, 404)
        self.assertEqual([c["id"] for c in self.home()], ["Anglet2027"])

    def test_starts_from_oneself_and_reading_does_not_count_as_playing(self):
        data = self.state().data
        self.assertEqual(data["run"]["base"]["id"], self.bob.wca_id)
        self.assertEqual((data["total"], data["played"], data["run"]["lives"]), (3, False, 10))
        self.assertNotIn("answer", data["run"])
        self.assertFalse(CompRun.objects.exists())
        self.assertIsNone(self.badge())

    def test_invalid_guess_does_not_use_the_only_run(self):
        self.assertEqual(self.guess(self.bob.wca_id).status_code, 400)
        self.assertEqual(self.guess("2015ZZZZ01").status_code, 404)
        self.assertFalse(CompRun.objects.exists())

    def test_best_to_worst_then_gold(self):
        for i, wca_id in enumerate(("2010AAAA01", "2012CCCC01", "2013DDDD01")):
            data = self.guess(wca_id).data
            self.assertTrue(data["correct"], wca_id)
            if i < 2:
                self.assertEqual(data["run"]["base"]["id"], wca_id)
                self.assertEqual((self.badge(), data["new_badges"]), (1, []))
        self.assertEqual((data["run"]["status"], data["run"]["level"]), ("completed", 3))
        self.assertEqual(self.badge(), 2)
        self.assertEqual(data["new_badges"], [
            {"key": "comp:Anglet2027", "type": "comp", "tier": 2, "name": "Anglet 2027", "city": "Anglet", "year": 2027},
        ])
        self.assertEqual(self.guess("2010AAAA01").status_code, 400)

    def test_one_run_only_and_blue_badge_when_lost(self):
        self.guess("2013DDDD01")
        CompRun.objects.update(lives=1)
        data = self.guess("2012CCCC01").data
        self.assertEqual((data["run"]["status"], data["run"]["answer"]["wca_id"]), ("lost", "2010AAAA01"))
        self.assertEqual(data["new_badges"][0]["tier"], 1)
        self.assertEqual(self.guess("2010AAAA01").status_code, 409)
        self.assertEqual(CompRun.objects.count(), 1)

    def test_closed_outside_the_hours(self):
        self.guess("2013DDDD01")
        for now, phase in (
            (SATURDAY[0] - timedelta(seconds=1), "upcoming"), (SATURDAY[1], "paused"), (SUNDAY[1], "over"),
        ):
            self.now = now
            self.assertEqual(self.guess("2010AAAA01").status_code, 403, phase)
            self.assertEqual(self.state().data["phase"], phase)
        # à la fin, la partie en cours s'arrête et la réponse est montrée
        self.assertEqual(self.state().data["run"]["answer"]["wca_id"], "2010AAAA01")
        self.now = SUNDAY[0]
        self.assertTrue(self.guess("2010AAAA01").data["correct"])

    def test_on_the_home_page_until_midnight(self):
        for now, shown in (
            (SATURDAY[0] - timedelta(minutes=1), 0), (SATURDAY[1], 1),
            (datetime(2027, 1, 3, 22, 59, tzinfo=UTC), 1), (datetime(2027, 1, 3, 23, 0, tzinfo=UTC), 0),
        ):
            self.now = now
            self.assertEqual(len(self.home()), shown, now)

    def test_leaderboard(self):
        alice = User.objects.create(wca_id="2010AAAA01", pseudo="Alice")
        self.guess("2013DDDD01")
        self.guess("2011BBBB01", alice)
        data = client_for(self.bob).get("/api/comps/Anglet2027/leaderboard/").data
        self.assertEqual([(r["rank"], r["pseudo"], r["found_count"]) for r in data["rows"]], [(1, "Alice", 1), (2, "Bob", 0)])

    def test_badge_in_profile_and_seen(self):
        self.guess("2013DDDD01")
        client = client_for(self.bob)
        profile = client.get(f"/api/players/{self.bob.id}/").data
        self.assertEqual(profile["owned_badges"][0]["city"], "Anglet")
        self.assertEqual(client.patch("/api/auth/profile/", {"shown_badges": ["comp:Anglet2027"]}, format="json").status_code, 200)
        seen = client.post("/api/badges/seen/", {"key": "comp:Anglet2027", "tier": 1}, format="json")
        self.assertEqual(seen.data["new_badges"], [])


def wcif_person(wca_id, rank, country="FR", status="accepted", best=1000, world=5000):
    return {
        "name": f"Nom {wca_id}", "wcaId": wca_id, "countryIso2": country, "gender": "f",
        "avatar": {"url": "https://a/b.jpg"}, "registration": {"status": status, "isCompeting": True},
        "personalBests": [{"eventId": "333", "type": "average", "best": best, "worldRanking": world, "nationalRanking": rank}],
    }


def activity(start, end):
    return {"startTime": start, "endTime": end}


class ImportTests(TestCase):
    NOW = datetime(2027, 1, 1, 21, 0, tzinfo=UTC)
    COMP = {"id": "Anglet2027", "name": "Anglet 2027", "city": "Anglet, Pays basque",
            "start_date": "2027-01-02", "end_date": "2027-01-03", "cancelled_at": None}

    def setUp(self):
        self.comps = [self.COMP]
        self.wcif = {
            "persons": [
                wcif_person("2019CCCC01", 400), wcif_person("2017AAAA01", 2), wcif_person(None, None),
                wcif_person("2018DDDD01", 1, status="deleted"),
                {**wcif_person("2016EEEE01", 1), "registration": None},  # organisateur
                wcif_person("2018VIET01", 5, country="VN", best=1550),
            ],
            "schedule": {"venues": [{"timezone": "Europe/Paris", "rooms": [{"activities": [
                activity("2027-01-02T08:20:00Z", "2027-01-02T09:00:00Z"),
                activity("2027-01-02T07:30:00Z", "2027-01-02T08:00:00Z"),
                activity("2027-01-02T17:10:00Z", "2027-01-02T18:10:00Z"),
                activity("2027-01-03T08:00:00Z", "2027-01-03T15:00:00Z"),
            ]}]}]},
        }
        self.calls = []
        fetch = patch("core.comp_import._get_json", side_effect=self.fetch)
        fetch.start()
        self.addCleanup(fetch.stop)

    def fetch(self, url, **params):
        self.calls.append(url)
        if url.endswith("/wcif/public"):
            return self.wcif
        if "/rank/FR/" in url:
            return {"items": [{"best": 500 + 10 * i, "rank": {"country": i + 1, "world": 50 * (i + 1)}} for i in range(100)]}
        if "/persons/" in url:
            if "2019CCCC01" in url:
                raise ValueError("absent")
            return {"numberOfCompetitions": 12, "medals": {"gold": 1, "silver": 2, "bronze": 3}}
        return self.comps

    def sync(self, now=NOW):
        self.calls.clear()
        comp_import.sync_comps(now=now)
        return CompChallenge.objects.filter(wca_id="Anglet2027").first()

    def test_import(self):
        Cubeur.objects.create(wca_id="2019CCCC01", first_name="C", last_name="C", wca_year=2019, competition_count=7)
        challenge = self.sync()
        self.assertEqual(challenge.city, "Anglet")
        self.assertEqual(challenge.starts_at, SATURDAY[0])
        self.assertEqual(challenge.ends_at, SUNDAY[1])
        self.assertEqual([[datetime.fromisoformat(t) for t in day] for day in challenge.windows], [[*SATURDAY], [*SUNDAY]])
        # débutant, annulé et organisateur absents ; l'étranger à son rang français (au-delà de la liste : estimé)
        self.assertEqual([p["wca_id"] for p in challenge.roster], ["2017AAAA01", "2018VIET01", "2019CCCC01"])
        self.assertEqual([p["country"] for p in challenge.roster], ["FR", "VN", "FR"])
        self.assertEqual(challenge.roster[1]["ranks"], {"333_average": 101})
        self.assertEqual(challenge.roster[2]["competition_count"], 7)  # source en panne : ceux de la base
        self.assertEqual(Cubeur.objects.count(), 1)  # les autres jeux ne voient pas les inscrits

    def test_french_rank(self):
        comp_import._french_ranking.cache_clear()
        self.assertEqual(comp_import.french_rank("333", "average", 500, 50), 1)
        self.assertEqual(comp_import.french_rank("333", "average", 515, 90), 3)
        self.assertEqual(comp_import.french_rank("333", "average", 5000, 20000), 400)

    def test_refreshed_then_frozen_at_the_opening(self):
        self.sync()
        opening = SATURDAY[0]
        wcif = "https://www.worldcubeassociation.org/api/v0/competitions/Anglet2027/wcif/public"
        for now, refreshed in (
            (opening - timedelta(hours=10), True), (opening, False), (opening + timedelta(hours=14), False),
        ):
            self.sync(now)
            self.assertEqual(wcif in self.calls, refreshed, now)

    def test_ignores_other_dates_and_canceled(self):
        for change in ({"start_date": "2027-01-05"}, {"end_date": "2026-12-31"}, {"cancelled_at": "2026-12-30"}):
            self.comps = [{**self.COMP, **change}]
            self.assertIsNone(self.sync(), change)

    def test_one_failure_does_not_stop_the_others(self):
        self.comps = [{**self.COMP, "id": "Cassee", "city": None}, self.COMP]
        self.assertIsNotNone(self.sync())
