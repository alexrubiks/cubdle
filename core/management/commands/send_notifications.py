"""
Envoie les notifications dues (rappel du jour, série en danger).

    python manage.py send_notifications

À lancer par un cron Railway toutes les 15 minutes (*/15 * * * *). Les heures sont
comparées à l'heure de Paris, et chaque notification part une fois par jour au plus :
un passage en retard ou lancé deux fois est sans conséquence.
"""
from django.core.management.base import BaseCommand, CommandError

from core.notifications import public_key, send_due_notifications


class Command(BaseCommand):
    help = "Envoie les notifications dues à cette heure."

    def handle(self, *args, **opts):
        if not public_key():
            raise CommandError("VAPID_PRIVATE_KEY manquante (python manage.py generate_vapid_key).")
        sent = send_due_notifications()
        self.stdout.write(f"Rappels du jour : {sent['daily']} · Séries en danger : {sent['streak']}")
