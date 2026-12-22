"""
Calcule une fois pour toutes la série 🔥 d'avant la maj de décembre, et l'enregistre
sur chaque joueur (streak_carry, streak_best_before). Voir streak_for_user.

    python manage.py compute_streak_history            # lecture seule : affiche les séries
    python manage.py compute_streak_history --apply    # enregistre

Un jour d'avant décembre compte si ses 5 jeux ont été joués le jour même, sauf le
Podium du 14/11 (3e place introuvable) : validé avec le 1er et le 2e trouvés.
Relançable sans risque : les valeurs sont recalculées et remplacées.
"""
from django.core.management.base import BaseCommand
from django.db import transaction

from core.leaderboards import (
    HISTORY_END, HISTORY_START, history_complete_days, history_streaks, streak_for_user,
)
from core.models import User


class Command(BaseCommand):
    help = "Calcule et enregistre la série 🔥 d'avant le 1er décembre 2026."

    def add_arguments(self, parser):
        parser.add_argument("--apply", action="store_true", help="Enregistre (sinon : lecture seule).")

    def handle(self, *args, **opts):
        apply = opts["apply"]
        complete = history_complete_days()
        users = User.objects.filter(pk__in=set(complete) | set(
            User.objects.filter(streak_carry__gt=0).values_list("pk", flat=True)
        ) | set(
            User.objects.filter(streak_best_before__gt=0).values_list("pk", flat=True)
        )).order_by("pseudo")

        self.stdout.write(f"Période : {HISTORY_START} → {HISTORY_END}")
        changed = 0
        with transaction.atomic():
            for user in users:
                carry, best_before = history_streaks(complete.get(user.pk, set()))
                before = streak_for_user(user)
                user.streak_carry, user.streak_best_before = carry, best_before
                after = streak_for_user(user)
                if apply:
                    user.save(update_fields=["streak_carry", "streak_best_before"])
                if (before["current"], before["best"]) != (after["current"], after["best"]):
                    changed += 1
                self.stdout.write(
                    f"  {user.pseudo} : {len(complete.get(user.pk, ()))} jour(s) complet(s), "
                    f"report au 30/11 = {carry}, meilleure avant déc. = {best_before} | "
                    f"série actuelle {before['current']} → {after['current']}, "
                    f"meilleure {before['best']} → {after['best']}"
                )

        verb = "enregistré" if apply else "lecture seule, relancer avec --apply"
        self.stdout.write(self.style.SUCCESS(
            f"{users.count()} joueur(s), {changed} série(s) modifiée(s) ({verb})"
        ))
