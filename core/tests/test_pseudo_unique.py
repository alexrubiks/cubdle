from io import StringIO

from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from core.models import User
from core.pseudo import pseudo_key, unique_pseudo


class PseudoUniquenessTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.samuel = User.objects.create(wca_id="2015JEHA01", pseudo="Samuel Jehanno")
        cls.other = User.objects.create(wca_id="2016JEHA01", pseudo="Maman")

    def api(self, user):
        client = APIClient()
        token = AccessToken(); token["user_id"] = user.id
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        return client

    def rename(self, user, pseudo):
        return self.api(user).patch("/api/auth/update-pseudo/", {"pseudo": pseudo}, format="json")

    def test_key_ignores_case_accents_spaces(self):
        self.assertEqual(pseudo_key("Samuel  Jéhanno"), pseudo_key("samuel jehanno"))

    def test_taken_pseudo_rejected(self):
        for pseudo in ("Samuel Jehanno", "samuel jehanno", "Samuel Jéhanno"):
            r = self.rename(self.other, pseudo)
            self.assertEqual(r.status_code, 400, pseudo)
            self.assertEqual(r.data["error"], "Ce pseudo est déjà pris.")
        self.other.refresh_from_db()
        self.assertEqual(self.other.pseudo, "Maman")

    def test_own_pseudo_can_change_case(self):
        r = self.rename(self.samuel, "SAMUEL Jehanno")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["pseudo"], "SAMUEL Jehanno")

    def test_unique_pseudo_adds_suffix(self):
        self.assertEqual(unique_pseudo("Samuel Jehanno"), "Samuel Jehanno 2")
        User.objects.create(wca_id="2017JEHA01", pseudo="Samuel Jehanno 2")
        self.assertEqual(unique_pseudo("samuel jehanno"), "samuel jehanno 3")
        self.assertEqual(unique_pseudo("Personne Libre"), "Personne Libre")

    def test_list_duplicates_command(self):
        User.objects.filter(pk=self.other.pk).update(pseudo="samuel jéhanno")
        out = StringIO()
        call_command("list_duplicate_pseudos", stdout=out)
        self.assertIn("2015JEHA01", out.getvalue())
        self.assertIn("1 pseudo(s) en double.", out.getvalue())
