"""Modes infinis « Compét » (même moteur que Cubeur) et « Podium » (même famille que NR)."""
from datetime import date, datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from core import endless_grid, endless_podium
from core.models import ChampionshipResult, Competition, Cubeur, EndlessRun, Event, User


def make_competition(n, **kwargs):
    defaults = {
        "name": f"Compet {n}", "date_from": date(2026, 6, 1) - timedelta(days=200 * n), "month": "juin",
        "year": str(2026 - n // 2), "day_count": 2, "participant_count": 80, "latitude": 48, "longitude": 2,
    }
    return Competition.objects.create(wca_id=f"Comp{n}", **{**defaults, **kwargs})


class Base(TestCase):
    game = None

    def setUp(self):
        cache.clear()
        for p in (patch("core.endless_views.is_launched", return_value=True),
                  patch("core.endless.launch_start", return_value=datetime(2026, 8, 1, tzinfo=dt_timezone.utc))):
            p.start()
            self.addCleanup(p.stop)
        self.user = User.objects.create(wca_id="2008MART01", pseudo="Alice")
        token = AccessToken()
        token["user_id"] = self.user.id
        self.client = APIClient()
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")

    def start(self):
        return self.client.post("/api/endless/start/", {"game": self.game}, format="json")

    def guess(self, **answer):
        return self.client.post("/api/endless/guess/", {"game": self.game, **answer}, format="json")

    def active(self):
        return EndlessRun.objects.get(user=self.user, game=self.game, status="active")


class EndlessCompetTests(Base):
    game = "compet"

    def setUp(self):
        super().setUp()
        self.comps = [make_competition(n) for n in range(50)]

    def play(self, competition):
        return self.guess(competition_id=competition if isinstance(competition, int) else competition.id)

    def test_order_recent_big_and_championships_first(self):
        order = endless_grid.competition_order()
        self.assertEqual(order, [c.id for c in self.comps])
        cache.clear()
        champ = make_competition(60, date_from=self.comps[5].date_from, is_championship=True, participant_count=300)
        future = make_competition(61, date_from=date(2099, 1, 1))
        order = endless_grid.competition_order()
        self.assertLess(order.index(champ.id), order.index(self.comps[5].id))
        self.assertNotIn(future.id, order)

    def test_starter_then_found_competition_becomes_base(self):
        run = self.start().data["run"]
        self.assertEqual((run["lives"], run["awaiting_starter"]), (10, True))
        r = self.play(self.comps[-1])
        self.assertTrue(r.data["starter"])
        self.assertEqual(r.data["run"]["base"]["id"], self.comps[-1].id)
        self.assertIn(self.active().targets[-1], [c.id for c in self.comps[:20]])

        target = self.active().targets[-1]
        wrong = next(c.id for c in self.comps if c.id not in (target, self.comps[-1].id))
        r = self.play(wrong)
        self.assertEqual((r.data["correct"], r.data["run"]["lives"]), (False, 9))
        self.assertEqual(set(r.data["guess"]["comparison"]),
                         {"month", "year", "participant_count", "events", "organizers", "delegates"})
        self.assertEqual(self.play(wrong).status_code, 400)

        r = self.play(target)
        self.assertTrue(r.data["correct"])
        run = r.data["run"]
        self.assertEqual((run["level"], run["lives"], run["base"]["id"]), (2, 10, target))
        self.assertEqual([row["kind"] for row in run["history"][0]["rows"]], ["base", "guess", "found"])

    def test_never_twice_and_can_be_completed(self):
        self.start()
        self.play(self.comps[0])
        for _ in range(49):
            run = self.play(self.active().targets[-1]).data["run"]
        self.assertEqual((run["status"], run["level"]), ("completed", 49))
        targets = EndlessRun.objects.get(id=run["id"]).targets
        self.assertEqual(len(set(targets)), 49)
        self.assertNotIn(self.comps[0].id, targets)

    def test_losing_shows_answer(self):
        self.start()
        self.play(self.comps[-1])
        target = self.active().targets[-1]
        for c in [c for c in self.comps[:-1] if c.id != target][:10]:
            run = self.play(c).data["run"]
        self.assertEqual((run["status"], run["answer"]["id"]), ("lost", target))
        self.assertEqual(len(run["last_level"]["rows"]), 11)


class EndlessPodiumTests(Base):
    game = "podium"

    def setUp(self):
        super().setUp()
        self.cubeurs = [Cubeur.objects.create(wca_id=f"2015C{i:03d}01", first_name=f"Prenom{i}", last_name="Nom",
                                              wca_year=2015, is_active=False) for i in range(30)]
        self.events = [Event.objects.update_or_create(slug=s, defaults={"name": s})[0] for s in ("333", "222", "pyram")]
        # 10 championnats × 3 épreuves, finales de 5 personnes
        self.champs = [make_competition(n, is_championship=True) for n in range(10)]
        for c in self.champs:
            for e in self.events:
                for pos in range(1, 6):
                    self.result(c, e, self.cubeurs[pos], pos)

    def result(self, competition, event, cubeur, position):
        return ChampionshipResult.objects.create(competition=competition, event=event, cubeur=cubeur,
                                                 position=position, best=1000 + position, average=1100 + position)

    def play(self, index):
        return self.guess(cubeur_id=self.cubeurs[index].id)

    def level_up(self):
        for index in (1, 2, 3):
            r = self.play(index)
        return r

    def test_order_is_most_recent_championship_first(self):
        keys = [key for key, _ in endless_podium.podiums_by_age()]
        self.assertEqual(len(keys), 30)
        self.assertEqual({k.split(":")[0] for k in keys[:3]}, {str(self.champs[0].id)})
        self.assertEqual({k.split(":")[0] for k in keys[-3:]}, {str(self.champs[-1].id)})

    def test_a_level_is_the_whole_podium(self):
        run = self.start().data["run"]
        self.assertEqual((run["lives"], run["question"]["positions"]), (10, [1, 2, 3]))
        self.assertNotIn("Prenom", str(run))
        r = self.play(2)
        self.assertTrue(r.data["correct"])
        self.assertNotIn("finished", r.data)
        self.assertEqual((r.data["run"]["level"], r.data["run"]["guesses"][0]["slot"]), (1, 1))
        self.play(1)
        r = self.play(3)
        self.assertEqual(r.data["run"]["level"], 2)
        self.assertEqual(r.data["finished"]["attempts"], 0)
        self.assertEqual(len(r.data["finished"]["rows"]), 3)
        self.assertEqual(r.data["run"]["guesses"], [])

    def test_only_people_off_the_podium_cost_a_life(self):
        self.start()
        self.play(1)
        run = self.play(4).data["run"]  # finaliste, 4e
        self.assertEqual(run["lives"], 9)
        self.assertEqual((run["guesses"][1]["in_final"], run["guesses"][1]["position"]), (True, 4))
        run = self.play(10).data["run"]  # pas en finale
        self.assertEqual((run["lives"], run["guesses"][2]["in_final"]), (8, False))
        self.assertEqual(run["hint"], ["", "", ""])
        self.assertEqual(self.play(11).data["run"]["hint"], ["P", "P", "P"])
        self.assertEqual(self.play(11).status_code, 400)

    def test_ties_give_one_line_per_person(self):
        ChampionshipResult.objects.filter(position=4).update(position=3)
        self.assertEqual(self.start().data["run"]["question"]["positions"], [1, 2, 3, 3])
        self.assertNotIn("finished", self.level_up().data)
        self.assertIn("finished", self.play(4).data)

    def test_one_life_back_every_5_levels(self):
        self.start()
        self.play(10)
        self.assertEqual([self.level_up().data["run"]["lives"] for _ in range(6)], [9, 9, 9, 9, 10, 10])

    def test_losing_shows_the_full_podium(self):
        self.start()
        self.play(1)
        for index in range(10, 20):
            run = self.play(index).data["run"]
        self.assertEqual(run["status"], "lost")
        self.assertEqual([p["name"] for p in run["answer"]["podium"]], ["Prenom1 Nom", "Prenom2 Nom", "Prenom3 Nom"])
        self.assertEqual(sum(row["correct"] for row in run["guesses"]), 3)

    @patch.dict("core.endless.BADGE_STEPS", {"podium": (5, 10, 20)})
    def test_complete_game(self):
        self.start()
        badges = [b for b in (self.level_up().data["new_badge"] for _ in range(30)) if b]
        self.assertEqual(badges, ["bronze", "silver", "gold", "rainbow"])
        self.assertEqual(EndlessRun.objects.get(user=self.user).status, "completed")

    def test_no_podium_available_keeps_the_token(self):
        ChampionshipResult.objects.all().delete()
        self.assertEqual(self.start().status_code, 503)
        self.assertEqual(self.client.get("/api/endless/?game=podium").data["tokens"], 3)
