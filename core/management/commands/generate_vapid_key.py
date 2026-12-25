"""
Génère la clé privée des notifications, à mettre dans VAPID_PRIVATE_KEY (Railway).

    python manage.py generate_vapid_key

À faire une seule fois : changer de clé oblige tous les joueurs à réactiver les
notifications. La clé est secrète : ne pas la mettre sur le repo.
"""
import base64

from django.core.management.base import BaseCommand
from py_vapid import Vapid


class Command(BaseCommand):
    help = "Génère une clé VAPID_PRIVATE_KEY."

    def handle(self, *args, **opts):
        vapid = Vapid()
        vapid.generate_keys()
        raw = vapid.private_key.private_numbers().private_value.to_bytes(32, "big")
        self.stdout.write(base64.urlsafe_b64encode(raw).rstrip(b"=").decode())
