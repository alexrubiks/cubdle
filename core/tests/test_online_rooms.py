from datetime import date, timedelta
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from core import online
from core.models import Competition, Cubeur, OnlineMember, OnlineRoom, User

IDS = [f"2015TEST{i:02}" for i in range(1, 13)]


@override_settings(CUBDLE_ADMIN_WCA_IDS=[], CUBDLE_BETA_WCA_IDS=IDS)
class OnlineRoomTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.users = [User.objects.create(wca_id=w, pseudo=f"Joueur {i}") for i, w in enumerate(IDS)]
        cls.outsider = User.objects.create(wca_id="2020AUTR01", pseudo="Autre")
        cls.cubeur = Cubeur.objects.create(wca_id="2020JODU01", first_name="Jo", last_name="Dupont", wca_year=2020)
        cls.comp = Competition.objects.create(
            wca_id="C1", name="Paris Open", month="1", year="2020", day_count=1,
            latitude=48.8, longitude=2.3, date_from=date(2020, 1, 1),
        )

    def client_for(self, user):
        client = APIClient()
        token = AccessToken()
        token["user_id"] = user.id
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        return client

    def setUp(self):
        self.now = timezone.now()
        clock = patch("django.utils.timezone.now", side_effect=lambda: self.now)
        clock.start()
        self.addCleanup(clock.stop)
        self.clients = [self.client_for(u) for u in self.users]

    def wait(self, seconds):
        self.now += timedelta(seconds=seconds)

    def join(self, i, code="cube", mode="coop", **extra):
        return self.clients[i].post("/api/online/join/", {"code": code, "mode": mode, **extra}, format="json")

    def act(self, i, action, code="CUBE", **data):
        return self.clients[i].post(f"/api/online/rooms/{code}/", {"action": action, **data}, format="json")

    def poll(self, i, v="", code="CUBE"):
        return self.clients[i].get(f"/api/online/rooms/{code}/", {"v": v})

    def names(self, response):
        return [p["pseudo"] for p in response.data["players"]]

    # ─── Accès ───────────────────────────────────────────────────────────────

    def test_hidden_from_everyone_else(self):
        self.join(0)
        for client in (self.client_for(self.outsider), APIClient()):
            self.assertEqual(client.post("/api/online/join/", {"code": "CUBE", "mode": "coop"}, format="json").status_code, 404)
            self.assertEqual(client.get("/api/online/rooms/CUBE/").status_code, 404)
            self.assertEqual(client.post("/api/online/rooms/CUBE/", {"action": "ready"}, format="json").status_code, 404)
            self.assertEqual(client.post("/api/online/leave/").status_code, 404)
        self.assertEqual(OnlineMember.objects.count(), 1)

    # ─── Entrer ──────────────────────────────────────────────────────────────

    def test_same_code_same_room(self):
        self.assertTrue(self.join(0, "cube").data["is_host"])
        r = self.join(1, " CuBe ")
        self.assertEqual(self.names(r), ["Joueur 0", "Joueur 1"])
        self.assertFalse(r.data["is_host"])

    def test_bad_codes(self):
        for code in ("abc", "abcdefghi", "a b cd", "éàùç", "", None):
            self.assertEqual(self.join(0, code).status_code, 400, code)

    def test_wrong_mode_lands_in_the_existing_room(self):
        self.join(0, mode="versus")
        self.assertEqual(self.join(1, mode="coop").data["mode"], "versus")

    def test_link_needs_an_existing_room(self):
        r = self.clients[0].post("/api/online/join/", {"code": "CUBE"}, format="json")
        self.assertEqual((r.status_code, r.data["reason"]), (404, "missing"))
        self.join(1)
        self.assertEqual(self.clients[0].post("/api/online/join/", {"code": "CUBE"}, format="json").status_code, 200)

    def test_full_at_ten(self):
        for i in range(10):
            self.assertEqual(self.join(i).status_code, 200)
        r = self.join(10)
        self.assertEqual((r.status_code, r.data["reason"]), (409, "full"))
        self.assertEqual(self.join(3).status_code, 200)  # déjà dedans : autre appareil, même place
        self.clients[3].post("/api/online/leave/")
        self.assertEqual(self.join(10).status_code, 200)

    def test_one_room_at_a_time(self):
        self.join(0, "AAAA"); self.join(1, "AAAA"); self.join(0, "BBBB")
        self.assertEqual(self.names(self.poll(1, code="AAAA")), ["Joueur 1"])
        self.assertTrue(self.poll(1, code="AAAA").data["is_host"])

    def test_old_empty_room_is_forgotten(self):
        self.join(0, mode="versus", settings={"lives": 9})
        self.clients[0].post("/api/online/leave/")
        self.wait(3600)
        self.assertEqual(self.join(1, mode="versus").data["settings"]["lives"], 9)
        self.clients[1].post("/api/online/leave/")
        self.wait(25 * 3600)
        self.assertEqual(self.join(1, mode="versus").data["settings"]["lives"], 5)

    def test_empty_room_can_change_mode(self):
        self.join(0, mode="versus")
        self.clients[0].post("/api/online/leave/")
        self.assertEqual(self.join(1, mode="coop").data["settings"], {"game": "cubeur"})

    # ─── Demandes régulières ─────────────────────────────────────────────────

    def test_poll_says_nothing_when_nothing_changed(self):
        self.join(0)
        v = self.poll(0).data["v"]
        self.assertEqual(self.poll(0, v).data, {"unchanged": True})
        self.join(1)
        self.assertEqual(len(self.poll(0, v).data["players"]), 2)

    def test_poll_is_cheap(self):
        self.join(0); self.join(1)
        v = self.poll(0).data["v"]
        with self.assertNumQueries(3):  # compte, salon, joueurs
            self.poll(0, v)

    def test_disconnected_then_removed(self):
        self.join(0); self.join(1)
        v = self.poll(1).data["v"]
        for _ in range(4):
            self.wait(4); r = self.poll(1, v)
        self.assertEqual([p["connected"] for p in r.data["players"]], [False, True])
        for _ in range(12):
            self.wait(4); r = self.poll(1)
        self.assertEqual(self.names(r), ["Joueur 1"])
        self.assertTrue(r.data["is_host"])
        gone = self.poll(0)
        self.assertEqual((gone.status_code, gone.data["reason"]), (404, "out"))
        self.assertEqual(self.join(0, back=True).status_code, 200)

    # ─── Réglages ────────────────────────────────────────────────────────────

    def test_only_host_changes_settings_and_everyone_is_unready(self):
        self.join(0); self.join(1)
        self.act(1, "ready", ready=True)
        self.assertEqual(self.act(1, "settings", settings={"game": "nr"}).status_code, 403)
        r = self.act(0, "settings", settings={"game": "nr"})
        self.assertEqual(r.data["settings"], {"game": "nr"})
        self.assertFalse(any(p["ready"] for p in r.data["players"]))

    def test_invalid_settings_ignored(self):
        self.join(0, mode="versus", settings={"lives": 99, "chrono": 12, "hints": 0, "games": [], "x": 1, "target": 7})
        room = OnlineRoom.objects.get()
        self.assertEqual(room.settings, {**online.DEFAULTS["versus"], "target": 7})
        self.assertEqual(self.act(0, "settings", settings={"lives": 2}).status_code, 400)
        self.assertEqual(self.act(0, "settings", settings={"lives": True}).status_code, 400)
        r = self.act(0, "settings", settings={"games": ["nr", "cubeur", "xx"]})
        self.assertEqual(r.data["settings"]["games"], ["cubeur", "nr"])

    # ─── Starters ────────────────────────────────────────────────────────────

    def test_starters_required_in_versus(self):
        self.join(0, mode="versus"); self.join(1)
        self.assertEqual(self.act(0, "ready", ready=True).status_code, 400)
        self.act(0, "starter", game="cubeur", id=self.cubeur.id)
        r = self.act(0, "starter", game="compet", id=self.comp.id)
        self.assertEqual(r.data["starters"], {
            "cubeur": {"id": self.cubeur.id, "name": "Jo Dupont"},
            "compet": {"id": self.comp.id, "name": "Paris Open"},
        })
        self.assertTrue(self.act(0, "ready", ready=True).data["ready"])
        self.assertFalse(self.act(0, "starter", game="compet", id=None).data["ready"])
        self.assertEqual(self.act(0, "starter", game="compet", id=999999).status_code, 400)

    def test_starters_come_from_the_profile(self):
        User.objects.filter(pk=self.users[0].pk).update(base_cubeur=self.cubeur)
        r = self.join(0, mode="versus")
        self.assertEqual(r.data["starters"], {"cubeur": {"id": self.cubeur.id, "name": "Jo Dupont"}, "compet": None})
        # En changer dans le salon ne touche pas au profil
        self.act(0, "starter", game="cubeur", id=None)
        self.assertEqual(User.objects.get(pk=self.users[0].pk).base_cubeur, self.cubeur)

    def test_no_starter_for_removed_games(self):
        self.join(0, mode="versus")
        self.assertEqual(self.act(0, "settings", settings={"games": ["nr"]}).data["starters"], {})
        self.assertEqual(self.act(0, "ready", ready=True).status_code, 200)

    # ─── Prêt et décompte ────────────────────────────────────────────────────

    def test_countdown_when_everyone_is_ready(self):
        self.join(0)
        self.assertIsNone(self.act(0, "ready", ready=True).data["starts_in"])  # seul : rien ne démarre
        self.join(1)
        self.assertEqual(self.act(1, "ready", ready=True).data["starts_in"], 3000)
        self.wait(1)
        self.assertEqual(self.poll(0).data["starts_in"], 2000)
        self.assertIsNone(self.act(0, "ready", ready=False).data["starts_in"])

    def test_newcomer_stops_the_countdown(self):
        self.join(0); self.join(1)
        self.act(0, "ready", ready=True); self.act(1, "ready", ready=True)
        self.assertIsNone(self.join(2).data["starts_in"])

    def test_disconnected_player_does_not_block(self):
        self.join(0); self.join(1); self.join(2)
        self.act(0, "ready", ready=True); self.act(1, "ready", ready=True)
        for _ in range(4):
            self.wait(4); self.poll(0); r = self.poll(1)
        self.assertIsNotNone(r.data["starts_in"])

    # ─── Virer ───────────────────────────────────────────────────────────────

    def test_kick(self):
        self.join(0); self.join(1)
        self.assertEqual(self.act(1, "kick", user_id=self.users[0].id).status_code, 403)
        self.assertEqual(self.act(0, "kick", user_id=self.users[0].id).status_code, 404)  # pas soi-même
        self.assertEqual(self.names(self.act(0, "kick", user_id=self.users[1].id)), ["Joueur 0"])
        r = self.poll(1)
        self.assertEqual((r.status_code, r.data["reason"]), (403, "kicked"))
        # Le navigateur ne revient pas tout seul, mais le joueur peut retaper le code
        self.assertEqual(self.join(1, back=True).status_code, 403)
        self.assertEqual(self.join(1).status_code, 200)
        self.assertEqual(self.poll(1).status_code, 200)
