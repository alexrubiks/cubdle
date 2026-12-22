"""
Badges du mode infini Cubeur pour les parties déjà jouées depuis le lancement.
Les seuils sont recopiés ici (et pas importés) : une migration ne doit jamais changer de sens.
"""
from datetime import datetime
from zoneinfo import ZoneInfo

from django.db import migrations
from django.db.models import Max

LAUNCH = datetime(2026, 12, 1, tzinfo=ZoneInfo("Europe/Paris"))
STEPS = ((200, "rainbow"), (100, "gold"), (50, "silver"), (30, "bronze"))


def give_badges(apps, schema_editor):
    EndlessRun = apps.get_model("core", "EndlessRun")
    User = apps.get_model("core", "User")
    best = (
        EndlessRun.objects.filter(game="cubeur", started_at__gte=LAUNCH)
        .values("user_id").annotate(best=Max("found_count")).filter(best__gte=30).order_by()
    )
    for row in best:
        user = User.objects.get(id=row["user_id"])
        tier = next(tier for step, tier in STEPS if row["best"] >= step)
        user.endless_badges = {**user.endless_badges, "cubeur": tier}
        user.save(update_fields=["endless_badges"])


class Migration(migrations.Migration):

    dependencies = [("core", "0020_endless_games")]

    operations = [migrations.RunPython(give_badges, migrations.RunPython.noop)]
