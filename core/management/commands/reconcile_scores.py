"""
Liste (et répare avec --apply) les jeux « terminés » dans DailyProgress sans Score.

    python manage.py reconcile_scores            # lecture seule : liste les cas
    python manage.py reconcile_scores --apply    # crée les Score manquants
    python manage.py reconcile_scores --exclude 2026-11-14:podium   # saute ce défi (répétable)

L'heure réelle de ces anciennes parties est inconnue. Avant le lancement des
archives (1er décembre 2026), on ne pouvait jouer que le défi du jour : les scores
réparés sont créés « en direct » (classements du jour et série). Après, « en retard ».
Jamais de modification ni de suppression d'un score existant.
"""
from collections import Counter
from datetime import date

from django.core.management.base import BaseCommand, CommandError
from django.db.models import Q

from core.dates import ARCHIVE_START, LAUNCH_DATE
from core.models import DailyProgress, Score
from core.score_repair import DONE_FIELD, repair_old_progress


def parse_exclude(values):
    """["2026-11-14:podium", ...] -> {(date(2026, 11, 14), "podium"), ...}"""
    result = set()
    for value in values or []:
        try:
            day, slug = value.split(":")
            result.add((date.fromisoformat(day), slug))
        except ValueError:
            raise CommandError(f"--exclude attend AAAA-MM-JJ:jeu, reçu « {value} »")
        if slug not in DONE_FIELD:
            raise CommandError(f"--exclude : jeu inconnu « {slug} » (choix : {', '.join(DONE_FIELD)})")
    return result


class Command(BaseCommand):
    help = "Crée les Score manquants pour les jeux terminés dans DailyProgress."

    def add_arguments(self, parser):
        parser.add_argument("--apply", action="store_true", help="Écrit en base (sinon : lecture seule).")
        parser.add_argument("--exclude", action="append", metavar="AAAA-MM-JJ:jeu",
                            help="Défi à ne pas réparer (répétable).")

    def handle(self, *args, **opts):
        apply = opts["apply"]
        exclude = parse_exclude(opts["exclude"])

        any_done = Q()
        for field in DONE_FIELD.values():
            any_done |= Q(**{field: True})

        # Repérage en 2 requêtes, sans aller-retour par ligne (rapide même à distance)
        scored = set(
            Score.objects.filter(date__gte=ARCHIVE_START).values_list("user_id", "date", "game__slug")
        )
        candidates = [
            pk
            for pk, user_id, day, *flags in DailyProgress.objects.filter(any_done, date__gte=ARCHIVE_START)
            .values_list("pk", "user_id", "date", *DONE_FIELD.values())
            if any(done and (user_id, day, slug) not in scored for slug, done in zip(DONE_FIELD, flags))
        ]

        rows = DailyProgress.objects.filter(pk__in=candidates).select_related("user").order_by("date", "user_id")

        fixed, skipped = Counter(), Counter()
        for progress in rows:
            for slug, value, reason in repair_old_progress(progress, apply=apply, exclude=exclude):
                who = getattr(progress.user, "pseudo", progress.user_id)
                if reason:
                    skipped[slug] += 1
                    self.stdout.write(f"  ignoré  {progress.date} {who} {slug} : {reason}")
                else:
                    fixed[slug] += 1
                    timing = "retard" if progress.date >= LAUNCH_DATE else "direct"
                    self.stdout.write(
                        f"  {'créé' if apply else 'à créer'}  {progress.date} {who} {slug} = {value} ({timing})"
                    )

        verb = "créés" if apply else "à créer (lecture seule, relancer avec --apply)"
        self.stdout.write(self.style.SUCCESS(
            f"{sum(fixed.values())} score(s) {verb} {dict(fixed)} ; {sum(skipped.values())} ignoré(s) {dict(skipped)}"
        ))
