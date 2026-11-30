from django.core.management.base import BaseCommand

from core.dates import ARCHIVE_START
from core.models import DailyChallenge, DailyProgress, Score
from core.reconcile import reconcile_done


class Command(BaseCommand):
    help = "Recale les « terminé » des progressions : jeu avec un Score, ou Podium complet."

    def handle(self, *args, **options):
        scored = {}
        for user_id, day, slug in Score.objects.filter(date__gte=ARCHIVE_START).values_list("user_id", "date", "game__slug"):
            scored.setdefault((user_id, day), set()).add(slug)
        challenges = {c.date: c for c in DailyChallenge.objects.filter(date__gte=ARCHIVE_START)}

        fixed = 0
        for progress in DailyProgress.objects.filter(date__gte=ARCHIVE_START).iterator():
            changed = reconcile_done(
                progress,
                challenge=challenges.get(progress.date),
                scored=scored.get((progress.user_id, progress.date), set()),
            )
            if changed:
                fixed += 1
                self.stdout.write(f"  {progress.user_id} {progress.date} : {', '.join(changed)}")
        self.stdout.write(f"{fixed} progression(s) recalée(s).")
