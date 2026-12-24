from django.db import migrations


def add_fto(apps, schema_editor):
    """À faire avant le 9 janvier 2027 : import_comps ignore les épreuves absentes de la table."""
    Event = apps.get_model("core", "Event")
    Event.objects.get_or_create(
        slug="fto", defaults={"name": "Face Turning Octahedron", "has_avg": True},
    )


class Migration(migrations.Migration):

    dependencies = [
        ("core", "0022_user_seen_announcements"),
    ]

    operations = [
        # Pas de suppression au retour arrière : elle emporterait les résultats liés
        migrations.RunPython(add_fto, migrations.RunPython.noop),
    ]
