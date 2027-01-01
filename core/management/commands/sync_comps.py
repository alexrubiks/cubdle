"""Récupère les compétitions du moment et leurs inscrits (règles : core/comp_import.py)."""
from django.core.management.base import BaseCommand

from core.comp_import import sync_comps


class Command(BaseCommand):
    help = "Prépare le mode infini des compétitions en cours ou des prochains jours."

    def handle(self, *args, **options):
        sync_comps(log=self.stdout.write)
