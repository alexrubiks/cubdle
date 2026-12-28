"""Jeu en ligne : mode test (joueurs simulés)."""
from unittest.mock import patch

from core.models import NationalRecord, OnlineMember, OnlineRoom, OnlineTeam, TeamRun, User
from core.online_bots import LEVELS, TEST_CODE
from core.tests.test_online_games import OnlineGameCase


class BotCase(OnlineGameCase):
    def join(self, i, **extra):
        return self.clients[i].post(
            "/api/online/join/", {"code": TEST_CODE.lower(), "mode": self.mode, **extra}, format="json")

    def act(self, i, action, **data):
        return self.clients[i].post(f"/api/online/rooms/{TEST_CODE}/", {"action": action, **data}, format="json")

    def poll(self, i, **params):
        return self.clients[i].get(f"/api/online/rooms/{TEST_CODE}/", params)

    def play(self, until, step=1, limit=3000):
        """Laisse les joueurs simulés jouer, le vrai joueur ne fait que départager les votes."""
        for _ in range(limit):
            data = self.poll(0).data
            if until(data):
                return data
            self.wait(step, 0)
            # À 5 oui contre 4 non, c'est le vrai joueur qui départage
            for p in (data["game"] or {}).get("proposals", []):
                if p["mine"] is None and p["yes"] + p["no"] == 9:
                    self.act(0, "vote", id=p["id"], yes=False)
        self.fail("La partie ne finit pas.")


class BotVersusTests(BotCase):
    mode = "versus"

    def test_room_is_filled_and_leaves_nothing_in_the_database(self):
        users = User.objects.count()
        data = self.join(0).data
        self.assertEqual((len(data["players"]), data["test"], data["is_host"]), (10, True, True))
        self.assertEqual(len(self.join(1).data["players"]), 10)  # un vrai joueur prend la place d'un autre
        self.act(0, "kick", user_id=-1)
        self.assertNotIn(-1, [p["user_id"] for p in self.poll(0).data["players"]])
        self.assertEqual((OnlineMember.objects.count(), User.objects.count()), (2, users))
        self.assertEqual(self.client_for(self.outsider).post(
            "/api/online/join/", {"code": TEST_CODE, "mode": "versus"}, format="json").status_code, 404)

    def test_other_rooms_have_no_bots(self):
        r = self.clients[0].post("/api/online/join/", {"code": "TEST3137", "mode": "versus"}, format="json")
        self.assertEqual((len(r.data["players"]), r.data["test"]), (1, False))

    def test_full_games_end(self):
        for kind in ("race", "battle"):
            with self.subTest(kind):
                self.launch(1, type=kind, games=["nr", "podium"], lives=3)
                data = self.play(lambda d: d["on_result"])
                self.assertLess(data["game"]["winner"], 0)
                self.act(0, "ready", ready=True)
                self.wait(3.1, 0)
                self.assertTrue(self.poll(0).data["playing"])
                self.clients[0].post("/api/online/leave/")

    def test_level_can_be_changed_only_here(self):
        self.join(0)
        self.assertEqual(self.act(0, "settings", settings={"bots": "extreme"}).data["settings"]["bots"], "extreme")
        self.assertEqual(self.act(0, "settings", settings={"bots": "dieu"}).status_code, 400)
        r = self.clients[1].post(
            "/api/online/join/", {"code": "AUTRE", "mode": "versus", "settings": {"bots": "easy"}}, format="json")
        self.assertNotIn("bots", r.data["settings"])

    def test_stronger_bots_find_faster(self):
        seconds = {}
        for level in ("easy", "extreme"):
            self.launch(1, type="race", games=["nr"], target=10, bots=level)
            start = self.now
            self.play(lambda d: d["on_result"])
            seconds[level] = (self.now - start).total_seconds()
            self.act(0, "lobby")
        self.assertLess(seconds["extreme"], seconds["easy"])

    def test_bots_hurry_when_the_clock_starts(self):
        found = {}
        for level in ("easy", "extreme"):
            total = 0
            for _ in range(6):
                with patch.dict("core.online_bots.LEVELS", {level: LEVELS[level]._replace(first=(90_000, 90_000))}):
                    self.launch(1, type="battle", games=["nr"], lives=10, chrono=5, bots=level)
                    wca_id = NationalRecord.objects.get(id=OnlineRoom.objects.get(code=TEST_CODE).versus["targets"]["nr"][-1]).wca_id
                    self.act(0, "guess", round=1, wca_id=wca_id)
                    data = self.play(lambda d: d["game"]["round"] == 2, step=0.4)
                total += sum(p["lives"] == 10 for p in data["game"]["players"][1:])
                self.clients[0].post("/api/online/leave/")
            found[level] = total / 6
        self.assertGreater(found["extreme"], 7)
        self.assertTrue(0 < found["easy"] < 5, found)

    def test_bots_follow_a_skip(self):
        with patch.dict("core.online_bots.LEVELS", normal=LEVELS["normal"]._replace(first=(90_000, 90_000))):
            self.launch(1, type="race", games=["nr"])
            self.act(0, "skip", round=1, on=True)
            data = self.play(lambda d: d["game"]["round"] == 2)
        self.assertTrue(data["game"]["event"]["passed"])

    def test_starts_from_scratch_each_time(self):
        self.launch(1, type="race", games=["nr"])
        self.act(0, "kick", user_id=-1)
        self.clients[0].post("/api/online/leave/")
        data = self.join(0, mode="coop").data
        self.assertEqual((data["mode"], data["playing"], len(data["players"])), ("coop", False, 10))


class BotCoopTests(BotCase):
    mode = "coop"

    def test_every_game_is_played_and_nothing_is_ranked(self):
        for game in ("nr", "podium", "compet"):
            with self.subTest(game):
                self.launch(1, game=game)
                data = self.play(lambda d: d["on_result"])
                self.assertEqual(len(data["game"]["roles"]), 10)
                self.assertFalse(data["game"]["ranked"])
                self.act(0, "lobby")
        self.assertFalse(OnlineTeam.objects.exists())

    def test_bots_vote_on_a_real_proposal(self):
        self.launch(1, game="nr")
        with patch.dict("core.online_bots.LEVELS", normal=LEVELS["normal"]._replace(yes_right=1, yes_wrong=1)):
            wca_id = self.records[0].wca_id
            self.act(0, "propose", level=1, starter=False, wca_id=wca_id)
            data = self.play(lambda d: d["game"]["event"])
        self.assertEqual((data["game"]["event"]["kind"], data["game"]["event"]["by"]), ("sent", self.users[0].id))

    def test_two_real_players_are_not_ranked_either(self):
        self.launch(2, game="nr")
        for i in (0, 1):
            self.act(i, "propose", level=1, starter=False, wca_id=self.records[i].wca_id)
        self.assertIsNone(TeamRun.objects.get().team)
