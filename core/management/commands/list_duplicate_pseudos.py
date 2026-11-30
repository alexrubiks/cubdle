from collections import defaultdict

from django.core.management.base import BaseCommand

from core.models import User
from core.pseudo import pseudo_key


class Command(BaseCommand):
    help = "Liste les comptes qui partagent un pseudo (sans tenir compte des majuscules ni des accents)."

    def handle(self, *args, **options):
        groups = defaultdict(list)
        for user in User.objects.order_by("id"):
            groups[pseudo_key(user.pseudo)].append(user)
        duplicates = [users for users in groups.values() if len(users) > 1]
        for users in duplicates:
            self.stdout.write(" / ".join(f"#{u.id} {u.wca_id} « {u.pseudo} »" for u in users))
        self.stdout.write(f"{len(duplicates)} pseudo(s) en double.")
