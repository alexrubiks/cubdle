"""
Badges du mode infini : un palier se gagne en atteignant son niveau, plus en le réussissant,
et les paliers de Compétition sont plus bas (l'arc-en-ciel de Podium et NR a aussi un niveau).
On complète les badges des parties déjà jouées ; personne n'en perd.
Les seuils sont recopiés ici (et pas importés) : une migration ne doit jamais changer de sens.
"""
from datetime import datetime
from zoneinfo import ZoneInfo

from django.db import migrations
from django.db.models import Max

LAUNCH = datetime(2026, 12, 1, tzinfo=ZoneInfo("Europe/Paris"))
TIERS = ("bronze", "silver", "gold", "rainbow")
STEPS = {
    "cubeur": (30, 50, 100, 200),
    "compet": (25, 50, 75, 150),
    "podium": (30, 50, 100, 200),
    "nr": (50, 100, 200, 500),
}


def give_badges(apps, schema_editor):
    EndlessRun = apps.get_model("core", "EndlessRun")
    User = apps.get_model("core", "User")
    # Parties terminées en trouvant tout : déjà récompensées par l'arc-en-ciel
    best = (
        EndlessRun.objects.filter(started_at__gte=LAUNCH, found_count__gte=24).exclude(status="completed")
        .values("user_id", "game").annotate(best=Max("found_count")).order_by()
    )
    for row in best:
        reached = sum(row["best"] + 1 >= step for step in STEPS.get(row["game"], ()))
        user = User.objects.get(id=row["user_id"])
        current = user.endless_badges.get(row["game"])
        if reached > (TIERS.index(current) + 1 if current else 0):
            user.endless_badges = {**user.endless_badges, row["game"]: TIERS[reached - 1]}
            user.save(update_fields=["endless_badges"])


class Migration(migrations.Migration):

    dependencies = [("core", "0024_user_profile")]

    operations = [migrations.RunPython(give_badges, migrations.RunPython.noop)]
