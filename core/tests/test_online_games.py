"""Jeu en ligne : parties de Coopération et de Versus."""
import json
from datetime import date, timedelta
from unittest.mock import patch

from django.core.cache import cache
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from core import online_coop
from core.models import (
    ChampionshipResult, Competition, Cubeur, EndlessRun, Event, NationalRecord, OnlineMember, OnlineRoom,
    OnlineTeam, TeamRun, User,
)

IDS = [f"2015TEST{i:02}" for i in range(1, 13)]


@override_settings(CUBDLE_ADMIN_WCA_IDS=[IDS[0]], CUBDLE_BETA_WCA_IDS=IDS)
class OnlineGameCase(TestCase):
    mode = None

    @classmethod
    def setUpTestData(cls):
        cls.users = [User.objects.create(wca_id=w, pseudo=f"Joueur {i}") for i, w in enumerate(IDS)]
        cls.outsider = User.objects.create(wca_id="2020AUTR01", pseudo="Autre")
        cls.comps = [
            Competition.objects.create(
                wca_id=f"Comp{n}", name=f"Compet {n}", date_from=date(2026, 6, 1) - timedelta(days=100 * n),
                month="juin", year=str(2026 - n // 4), day_count=2, participant_count=80, latitude=48, longitude=2,
                is_championship=n < 6,
            )
            for n in range(40)
        ]
        cls.records = [
            NationalRecord.objects.create(
                wca_id=f"2010P{i:03}01", name=f"Personne {i}", event_id="333", event_name="3x3x3",
                record_type="single", value=400 + i, competition_id=f"C{i}", competition_name=f"C {i}",
                date=date(2026, 12, 1) - timedelta(days=30 * i),
            )
            for i in range(40)
        ]
        cls.cubeurs = [
            Cubeur.objects.create(wca_id=f"2012CUBE{i:02}", first_name=f"Cub{i}", last_name="Eur", wca_year=2012)
            for i in range(8)
        ]
        event = Event.objects.create(slug="333", name="3x3x3")
        for comp in cls.comps[:6]:
            for position in (1, 2, 3):
                ChampionshipResult.objects.create(
                    competition=comp, event=event, cubeur=cls.cubeurs[position], position=position,
                    best=500 + position, average=600 + position,
                )

    def setUp(self):
        cache.clear()
        self.now = timezone.now()
        clock = patch("django.utils.timezone.now", side_effect=lambda: self.now)
        clock.start()
        self.addCleanup(clock.stop)
        self.clients = [self.client_for(u) for u in self.users]

    def client_for(self, user):
        client = APIClient()
        token = AccessToken()
        token["user_id"] = user.id
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        return client

    def wait(self, seconds, *awake):
        """Le temps passe ; les joueurs `awake` continuent de demander l'état du salon."""
        self.now += timedelta(seconds=seconds)
        OnlineMember.objects.filter(user__in=[self.users[i] for i in awake]).update(last_seen=self.now)

    def join(self, i, **extra):
        return self.clients[i].post(
            "/api/online/join/", {"code": "CUBE", "mode": self.mode, **extra}, format="json")

    def act(self, i, action, **data):
        return self.clients[i].post("/api/online/rooms/CUBE/", {"action": action, **data}, format="json")

    def poll(self, i, **params):
        return self.clients[i].get("/api/online/rooms/CUBE/", params)

    def game(self, i=0):
        return self.poll(i).data["game"]

    @property
    def room(self):
        return OnlineRoom.objects.get(code="CUBE")

    def launch(self, players, **settings):
        for i in range(players):
            self.join(i)
        self.assertEqual(self.act(0, "settings", settings=settings).status_code, 200)
        for i in range(players):
            self.assertEqual(self.act(i, "ready", ready=True).status_code, 200)
        self.wait(3.1)
        return self.poll(0).data


class CoopTests(OnlineGameCase):
    mode = "coop"

    @property
    def run_(self):
        return TeamRun.objects.latest("id")

    def right(self):
        """La bonne réponse du niveau (NR)."""
        return NationalRecord.objects.get(id=self.run_.targets[-1]).wca_id

    def wrong(self, n=0):
        used = self.run_.guesses
        return [r.wca_id for r in self.records if r.wca_id != self.right() and r.wca_id not in used][n]

    def propose(self, i, wca_id, **extra):
        run = self.run_
        return self.act(i, "propose", **{"level": run.level, "starter": run.awaiting_starter, "wca_id": wca_id, **extra})

    def vote(self, i, yes, n=0):
        return self.act(i, "vote", id=self.run_.proposals[n]["id"], yes=yes)

    def test_starts_after_countdown_without_tokens_or_badges(self):
        data = self.launch(3, game="nr")
        self.assertTrue(data["playing"])
        self.assertEqual((data["game"]["lives"], data["game"]["level"], data["game"]["voters"]), (5, 1, 3))
        self.assertFalse(EndlessRun.objects.exists())
        self.assertFalse(OnlineMember.objects.filter(ready=True).exists())
        self.assertEqual(self.act(0, "settings", settings={"game": "cubeur"}).status_code, 409)

    def test_answer_is_sent_when_more_than_half_agree(self):
        self.launch(4, game="nr")
        self.propose(0, self.wrong())
        self.vote(1, True)
        self.assertEqual(self.run_.guesses, [])       # 2 sur 4 : pas encore
        self.vote(2, True)
        self.assertEqual((len(self.run_.guesses), self.run_.lives), (1, 4))
        event = self.game(3)["event"]
        self.assertEqual((event["kind"], event["correct"]), ("sent", False))

    def test_refused_as_soon_as_majority_is_impossible(self):
        self.launch(4, game="nr")
        name = self.wrong()
        self.propose(0, name)
        self.vote(1, False)
        self.assertEqual(len(self.run_.proposals), 1)
        self.vote(2, False)                            # 2 non sur 4 : 3 oui ne sont plus possibles
        self.assertEqual((self.run_.proposals, self.run_.lives), ([], 5))
        self.assertEqual(self.game()["event"]["kind"], "rejected")
        self.assertEqual(self.propose(0, name).status_code, 200)  # un nom refusé peut revenir

    def test_votes_are_anonymous_and_can_be_changed(self):
        self.launch(5, game="nr")
        self.propose(0, self.wrong())
        self.vote(1, False)
        seen = self.game(2)["proposals"][0]
        self.assertEqual((seen["yes"], seen["no"], seen["mine"]), (1, 1, None))
        self.assertEqual(self.game(1)["proposals"][0]["mine"], False)
        self.vote(1, True)
        self.assertEqual(self.game(1)["proposals"][0]["yes"], 2)
        self.vote(1, True)                             # rappuyer annule
        self.assertIsNone(self.game(1)["proposals"][0]["mine"])

    def test_own_cross_removes_the_proposal_and_a_new_one_replaces_it(self):
        self.launch(3, game="nr")
        self.propose(0, self.wrong(0))
        self.propose(0, self.wrong(1))
        self.assertEqual(len(self.run_.proposals), 1)
        self.vote(0, False)
        self.assertEqual(self.run_.proposals, [])

    def test_same_name_twice_counts_as_a_vote(self):
        self.launch(3, game="nr")
        self.propose(0, self.right())
        r = self.propose(1, self.right())
        self.assertEqual(r.data["game"]["found_count"], 1)
        self.assertTrue(r.data["game"]["event"]["finished"])

    def test_already_tried_and_late_proposals_are_refused(self):
        self.launch(2, game="nr")
        name = self.wrong()
        self.propose(0, name)
        self.propose(1, name)
        self.assertEqual(self.propose(0, name).status_code, 400)
        self.assertEqual(self.propose(0, self.wrong(), level=9).status_code, 409)

    def test_disconnected_player_no_longer_counts(self):
        self.launch(3, game="nr")
        self.propose(0, self.right())
        self.wait(16, 0)                               # les deux autres ont disparu
        self.assertEqual(self.game(0)["found_count"], 1)

    def test_starter_is_voted_then_free(self):
        self.launch(2, game="compet")
        self.assertTrue(self.game()["awaiting_starter"])
        for i in (0, 1):
            self.act(i, "propose", level=1, starter=True, competition_id=self.comps[-1].id)
        game = self.game()
        self.assertEqual((game["lives"], game["base"]["id"], game["awaiting_starter"]), (10, self.comps[-1].id, False))
        self.assertEqual(self.run_.stats, {})          # le starter ne compte pas pour les rôles

    def test_podium_needs_every_place(self):
        self.launch(2, game="podium")
        for n, cubeur in enumerate(self.cubeurs[1:4], start=1):
            for i in (0, 1):
                self.act(i, "propose", level=1, starter=False, cubeur_id=cubeur.id)
            self.assertEqual(self.run_.found_count, int(n == 3))

    def test_answer_never_leaks(self):
        self.launch(2, game="nr")
        self.assertNotIn(self.right(), json.dumps(self.game(), default=str))

    def lose(self, players=2):
        while self.run_.status == "active":
            name = self.wrong()
            for i in range(players // 2 + 1):
                self.propose(i, name)

    def test_loss_shows_roles_then_everyone_can_play_again(self):
        self.launch(3, game="nr")
        self.lose(3)
        data = self.poll(2).data
        self.assertFalse(data["playing"])
        self.assertEqual(data["game"]["status"], "lost")
        roles = {r["pseudo"]: r["role"] for r in data["game"]["roles"]}
        self.assertEqual(roles["Joueur 2"], "ghost")
        self.assertIn("ball", roles.values())
        for i in range(3):
            self.act(i, "ready", ready=True)
        self.wait(3.1)
        self.assertEqual(self.poll(0).data["game"]["lives"], 5)
        self.assertEqual(TeamRun.objects.count(), 2)

    def test_everyone_votes_to_play_again(self):
        self.launch(3, game="nr")
        self.lose(3)
        self.assertTrue(self.poll(1).data["on_result"])
        self.assertEqual(self.act(1, "lobby").status_code, 403)  # réservé au créateur
        for i in (0, 1):
            self.act(i, "ready", ready=True)
        data = self.poll(1).data
        self.assertEqual(([p["ready"] for p in data["players"]], data["starts_in"]), ([True, True, False], None))
        self.act(2, "ready", ready=True)
        data = self.poll(1).data
        self.assertEqual((data["on_result"], data["starts_in"]), (True, 3000))
        self.wait(3.1, 0, 1, 2)
        data = self.poll(1).data
        self.assertEqual((data["playing"], data["on_result"], data["game"]["level"]), (True, False, 1))
        self.lose(3)
        self.act(1, "ready", ready=True)
        self.act(0, "lobby")
        data = self.poll(1).data
        self.assertEqual((data["on_result"], data["ready"]), (False, False))

    def test_new_host_decides_if_the_first_one_leaves(self):
        self.launch(3, game="nr")
        self.lose(3)
        self.clients[0].post("/api/online/leave/")
        self.assertTrue(self.poll(1).data["is_host"])
        self.clients[1].post("/api/online/leave/")
        self.assertIsNone(self.act(2, "ready", ready=True).data["starts_in"])  # seul, on ne rejoue pas
        self.wait(100)
        self.assertFalse(self.join(2).data["on_result"])           # salon vide entre-temps

    def test_resumes_within_24_hours(self):
        self.launch(2, game="nr")
        for i in (0, 1):
            self.propose(i, self.right())
        self.wait(20 * 3600)
        r = self.join(1, mode="versus")                # même mauvais menu : la partie en cours l'emporte
        self.assertEqual((r.data["mode"], r.data["playing"], r.data["game"]["found_count"]), ("coop", True, 1))
        self.wait(25 * 3600)
        self.assertFalse(self.join(1).data["playing"])
        self.assertEqual(TeamRun.objects.get().found_count, 1)  # la partie reste au classement

    def test_history_is_sent_once(self):
        self.launch(2, game="nr")
        for i in (0, 1):
            self.propose(i, self.right())
        game = self.game()
        self.assertEqual(len(game["history"]), 1)
        self.assertIsNone(self.poll(0, known=game["history_key"]).data["game"]["history"])

    # ─── Équipes ─────────────────────────────────────────────────────────────

    def teams(self, i=0, game="nr"):
        return self.clients[i].get("/api/online/teams/", {"game": game})

    def test_team_is_who_took_part(self):
        self.launch(3, game="nr")
        for i in (0, 1):
            self.propose(i, self.right())
        row = self.teams().data[0]
        self.assertEqual([m["pseudo"] for m in row["members"]], ["Joueur 0", "Joueur 1"])
        self.assertEqual((row["level"], row["is_me"]), (2, True))
        self.assertFalse(self.teams(2).data[0]["is_me"])

    def test_one_line_per_team_with_its_best_run(self):
        for found in (1, 2):
            self.launch(2, game="nr")
            for _ in range(found):
                name = self.right()
                for i in (0, 1):
                    self.propose(i, name)
            self.lose()
        self.assertEqual([r["level"] for r in self.teams().data], [3])

    def test_alone_is_not_a_team(self):
        self.launch(2, game="nr")
        self.wait(16, 0)
        self.propose(0, self.right())
        self.assertEqual(self.run_.found_count, 1)
        self.assertEqual(self.teams().data, [])

    def test_team_name_is_unique_and_can_be_freed(self):
        self.join(0), self.join(1)
        self.assertEqual(self.act(1, "team", name="  Les  Sub-Zéro ").data["team_name"], "Les Sub-Zéro")
        self.join(2)
        self.assertEqual(self.poll(0).data["team_name"], "")   # à trois, c'est une autre équipe
        r = self.act(2, "team", name="les subzero")
        self.assertEqual((r.status_code, r.data["reason"]), (409, "taken"))
        self.assertEqual(self.act(2, "team", name="x" * 25).status_code, 400)
        team = self.clients[0].get("/api/admin/teams/").data[0]
        self.assertEqual(team["name"], "Les Sub-Zéro")
        self.assertEqual(self.clients[1].get("/api/admin/teams/").status_code, 404)
        self.assertEqual(self.clients[0].delete(f"/api/admin/teams/{team['id']}/").status_code, 200)
        self.assertEqual(self.act(2, "team", name="les subzero").status_code, 200)

    def test_teams_hidden_from_everyone_else(self):
        self.assertEqual(self.client_for(self.outsider).get("/api/online/teams/?game=nr").status_code, 404)


class RoleTests(SimpleTestCase):
    def roles(self, *players):
        stats = {i: {**dict.fromkeys(online_coop.STATS, 0), **p} for i, p in enumerate(players)}
        return list(online_coop.give_roles(stats).values())

    def test_one_role_each_for_as_many_players_as_possible(self):
        self.assertEqual(
            # Le 1er est meilleur en tout : il laisse « Boulet » au 2e, à égalité avec lui
            self.roles({"props": 9, "good": 5, "bad": 4}, {"props": 3, "bad": 4}, {"yes": 9}),
            ["brain", "ball", "sheep"],
        )

    def test_only_real_leaders(self):
        self.assertEqual(self.roles({"props": 5, "good": 3}, {"props": 4, "good": 1}, {"props": 4, "good": 1}),
                         ["brain", "mate", "mate"])

    def test_ghost_must_be_alone(self):
        self.assertEqual(self.roles({"yes": 1}, {"yes": 1}), ["mate", "mate"])
        self.assertEqual(self.roles({"yes": 2}, {"yes": 1}), ["mate", "ghost"])


class VersusTests(OnlineGameCase):
    mode = "versus"

    @property
    def state(self):
        return self.room.versus

    def right(self):
        return NationalRecord.objects.get(id=self.state["targets"]["nr"][-1]).wca_id

    def wrong(self, n=0):
        return [r.wca_id for r in self.records if r.wca_id != self.right()][n]

    def guess(self, i, wca_id, **extra):
        return self.act(i, "guess", **{"round": self.state["round"], "wca_id": wca_id, **extra})

    def lives(self):
        return [p["lives"] for p in self.state["players"]]

    def end_by_timeout(self, players):
        left = (self.state["deadline"] / 1000) - self.now.timestamp()
        self.wait(left + 0.6, *range(players))
        self.poll(0)

    # ─── Course ──────────────────────────────────────────────────────────────

    def test_race_first_to_find_wins_the_round_then_the_game(self):
        self.launch(3, type="race", target=2, games=["nr"])
        first = self.right()
        self.guess(1, first)
        self.assertEqual(self.state["round"], 2)
        event = self.game(0)["event"]
        self.assertEqual((event["winner"], event["answer"]), (self.users[1].id, "Personne " + str(int(first[5:8]))))
        self.assertEqual(event["found"], [self.users[1].id])  # les autres voient la réponse en grand
        self.assertEqual(self.guess(0, first, round=1).status_code, 409)  # trop tard
        r = self.guess(1, self.right())
        self.assertFalse(r.data["playing"])
        self.assertEqual((r.data["game"]["status"], r.data["game"]["winner"]), ("over", self.users[1].id))
        self.assertEqual([p["wins"] for p in r.data["players"]], [0, 1, 0])

    def win(self, i, rounds):
        for _ in range(rounds):
            self.guess(i, self.right())

    def test_race_goes_on_until_enough_players_finish(self):
        self.launch(4, type="race", target=2, finishers=2, games=["nr"])
        self.win(1, 2)
        self.assertEqual((self.state["status"], self.state["event"]["place"]), ("play", 1))
        self.assertEqual(self.guess(1, self.right()).status_code, 403)  # arrivé : il regarde
        self.assertIn("tries", self.game(1)["players"][0])
        self.assertEqual(self.game(0)["skips_needed"], 2)               # 3 joueurs encore en piste
        self.win(3, 1)
        self.win(0, 2)
        game = self.game(2)
        self.assertEqual((game["status"], game["winner"]), ("over", self.users[1].id))
        self.assertEqual(game["ranking"], [self.users[i].id for i in (1, 0, 3, 2)])
        self.assertEqual([m.wins for m in self.room.members.order_by("user_id")], [0, 1, 0, 0])

    def test_race_stops_when_one_player_is_left(self):
        self.launch(3, type="race", target=2, finishers=9, games=["nr"])
        self.win(0, 2)
        self.assertEqual(self.state["status"], "play")
        self.win(2, 2)
        self.assertEqual((self.state["status"], self.state["winner"]), ("over", self.users[0].id))

    def test_race_first_keeps_the_win_when_leaving(self):
        self.launch(3, type="race", target=2, finishers=2, games=["nr"])
        self.win(0, 2)
        self.clients[0].post("/api/online/leave/")
        self.poll(1)
        self.assertEqual(self.state["status"], "play")
        self.win(1, 2)
        game = self.game(2)
        self.assertEqual((game["winner"], game["ranking"][:2]), (self.users[0].id, [self.users[0].id, self.users[1].id]))

    def test_race_skip_needs_more_than_half(self):
        self.launch(4, type="race", games=["nr"])
        for i in (0, 1):
            self.act(i, "skip", round=1, on=True)
        self.assertEqual((self.game()["skips"], self.game()["skips_needed"], self.state["round"]), (2, 3, 1))
        self.act(2, "skip", round=1, on=True)
        self.assertEqual(self.state["round"], 2)
        self.assertTrue(self.state["event"]["passed"])

    def test_wrong_answers_lock_longer_and_longer(self):
        self.launch(2, type="race", games=["nr"])
        self.guess(0, self.wrong(0))
        self.assertEqual(self.guess(0, self.right()).data["reason"], "blocked")
        self.wait(2)
        self.guess(0, self.wrong(1))
        self.assertEqual(self.game()["players"][0]["blocked_ms"], 3000)
        self.guess(1, self.right())                    # nouvelle manche : tout est remis à zéro
        self.assertEqual(self.game()["players"][0]["blocked_ms"], 0)
        self.assertEqual(self.guess(0, self.wrong()).status_code, 200)

    # ─── Battle Royale ───────────────────────────────────────────────────────

    def test_battle_first_starts_the_clock(self):
        self.launch(3, type="battle", lives=5, chrono=20, games=["nr"])
        self.guess(0, self.right())
        game = self.game(1)
        self.assertEqual((game["time_left"], game["hurry"]), (20000, True))
        self.assertEqual(self.lives(), [5, 5, 5])      # jamais plus que les vies de départ
        self.end_by_timeout(3)
        self.assertEqual(self.lives(), [5, 3, 3])
        self.guess(1, self.right())
        self.assertEqual(self.lives(), [5, 4, 3])
        self.assertEqual(self.game(0)["time_left"], 18000)  # 2 s de moins à chaque manche

    def test_battle_perfect_gets_a_life(self):
        self.launch(4, type="battle", lives=5, games=["nr"])
        self.end_by_timeout(4)                         # tout le monde passe à 3 vies
        answer = self.right()
        self.guess(0, self.wrong())
        self.wait(2, 0, 1, 2, 3)
        self.guess(0, answer)                          # premier, mais avec une erreur
        self.assertFalse(self.state["event"]["bonus"])
        for i in (1, 2, 3):
            self.guess(i, answer)                      # sans erreur : une vie, même en dernier
        self.assertEqual((self.lives(), self.state["round"]), ([3, 4, 4, 4], 3))
        self.assertEqual(self.state["event"]["bonus"], [self.users[i].id for i in (1, 2, 3)])

    def test_short_debrief_between_rounds(self):
        self.launch(2, type="race", games=["nr"])
        self.assertEqual(self.game()["starts_in"], 0)
        self.guess(0, self.right())
        game = self.game(1)
        self.assertEqual((game["round"], game["starts_in"], game["time_left"]), (2, 1000, 61000))
        self.wait(1, 0, 1)
        game = self.game(1)
        self.assertEqual((game["starts_in"], game["time_left"]), (0, 60000))

    def test_battle_finding_in_time_never_costs_a_life(self):
        self.launch(3, type="battle", lives=5, games=["nr"])
        answer = self.right()
        for i in (0, 1, 2):
            self.guess(i, answer)
        self.assertEqual((self.lives(), self.state["round"]), ([5, 5, 5], 2))

    def test_battle_answer_at_the_buzzer_is_accepted(self):
        self.launch(2, type="battle", lives=3, chrono=10, games=["nr"])
        self.guess(0, self.right())
        self.wait(10.4, 0, 1)
        self.guess(1, self.right())
        self.assertEqual((self.lives(), self.state["round"]), ([3, 3], 2))

    def test_battle_elimination_and_victory(self):
        self.launch(3, type="battle", lives=3, games=["nr"])
        for _ in range(2):
            answer = self.right()
            self.guess(0, answer), self.guess(1, answer)
            self.end_by_timeout(3)
        self.assertEqual(self.state["players"][2]["out"], 2)
        self.assertEqual(self.guess(2, self.right()).status_code, 403)
        self.guess(0, self.right())
        self.assertEqual(self.lives()[0], 3)           # en duel, pas de vie regagnée
        while self.room.playing:
            if not self.state["players"][0]["found"]:
                self.guess(0, self.right())
            self.end_by_timeout(3)
        game = self.game(2)
        self.assertEqual(game["ranking"], [self.users[i].id for i in (0, 1, 2)])

    def test_only_spectators_see_the_tries(self):
        self.launch(3, type="battle", lives=3, games=["nr"])
        for _ in range(2):
            answer = self.right()
            self.guess(0, answer), self.guess(1, answer)
            self.end_by_timeout(3)
        version = self.poll(2).data["v"]
        self.guess(0, self.wrong())
        self.guess(1, self.right())
        seen = self.poll(2, v=version).data["game"]["players"]  # le 3e est éliminé
        self.assertEqual([[t["good"] for t in p["tries"]] for p in seen], [[False], [True], []])
        self.assertTrue(all(t["name"] for p in seen for t in p["tries"]))
        for i in (0, 1):
            self.assertNotIn("tries", self.game(i)["players"][0])

    def test_battle_duel_costs_one_life(self):
        self.launch(2, type="battle", lives=5, games=["nr"])
        self.guess(0, self.right())
        self.end_by_timeout(2)
        self.assertEqual(self.lives(), [5, 4])

    def test_battle_sudden_death(self):
        self.launch(3, type="battle", lives=3, games=["nr"])
        self.end_by_timeout(3)
        self.end_by_timeout(3)
        self.assertEqual(self.lives(), [1, 1, 1])
        self.assertTrue(self.state["event"]["sudden"])

    # ─── Commun ──────────────────────────────────────────────────────────────

    def test_answers_and_other_boards_stay_secret(self):
        self.launch(2, type="battle", games=["nr"])
        self.guess(1, self.wrong())
        seen = json.dumps(self.game(0), default=str)
        for secret in (self.right(), self.wrong()):
            self.assertNotIn(secret, seen)

    def test_leaving_gives_up_and_latecomers_watch(self):
        self.launch(3, type="race", games=["nr"])
        self.join(3)
        self.assertEqual(self.guess(3, self.right()).status_code, 403)
        self.clients[1].post("/api/online/leave/")
        self.assertTrue(self.poll(0).data["playing"])
        self.clients[2].post("/api/online/leave/")
        data = self.poll(0).data
        self.assertEqual((data["playing"], data["game"]["winner"]), (False, self.users[0].id))
        self.assertEqual([p["wins"] for p in data["players"]], [1, 0])

    def test_rematch_waits_in_the_lobby_for_a_missing_starter(self):
        for i in (0, 1):
            self.join(i)
        self.act(0, "settings", settings={"type": "race", "games": ["compet"], "target": 2})
        for i in (0, 1):
            self.act(i, "starter", game="compet", id=self.comps[-1].id)
            self.act(i, "ready", ready=True)
        self.wait(3.1)
        self.poll(0)
        self.join(2)                                   # spectateur, sans starter
        for n in (1, 2):
            self.act(0, "guess", round=n, competition_id=self.state["targets"]["compet"][-1])
        for i in (0, 1, 2):
            self.act(i, "ready", ready=True)
        data = self.poll(2).data
        self.assertEqual((data["on_result"], data["starts_in"]), (False, None))
        self.act(2, "starter", game="compet", id=self.comps[-2].id)
        self.act(2, "ready", ready=True)
        self.wait(3.1)
        self.assertEqual(len(self.poll(2).data["game"]["players"]), 3)

    def test_starters_are_personal_then_last_answer_is_shared(self):
        for i in (0, 1):
            self.join(i)
        self.act(0, "settings", settings={"type": "race", "games": ["compet"], "difficulty": "extreme"})
        for i in (0, 1):
            self.act(i, "starter", game="compet", id=self.comps[-1 - i].id)
            self.act(i, "ready", ready=True)
        self.wait(3.1)
        self.assertEqual([self.game(i)["board"]["base"]["id"] for i in (0, 1)], [self.comps[-1].id, self.comps[-2].id])
        answer = self.state["targets"]["compet"][0]
        self.assertNotIn(answer, (self.comps[-1].id, self.comps[-2].id))
        self.act(0, "guess", round=1, competition_id=answer)
        self.assertEqual({self.game(i)["board"]["base"]["id"] for i in (0, 1)}, {answer})

    def test_every_game_can_be_played(self):
        self.launch(2, type="race", target=10, games=["podium"])
        for cubeur in self.cubeurs[1:4]:
            self.act(0, "guess", round=1, cubeur_id=cubeur.id)
        self.assertEqual(self.state["players"][0]["wins"], 1)

    def test_hints_can_be_turned_off(self):
        for hints in (True, False):
            self.launch(2, type="race", games=["nr"], hints=hints)
            for n in range(2):
                self.guess(0, self.wrong(n))
                self.wait(5, 0, 1)
            self.assertEqual(bool(self.game()["board"]["hint"]), hints)
            self.clients[1].post("/api/online/leave/")
            self.poll(0)

    def test_answers_come_back_when_everything_has_been_used(self):
        self.launch(2, type="race", target=10, games=["podium"])
        for n in range(9):
            for i in (0, 1):
                self.act(i, "skip", round=n + 1, on=True)
        self.assertEqual(self.state["round"], 10)
        self.assertTrue(self.room.playing)
