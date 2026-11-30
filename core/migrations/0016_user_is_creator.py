from django.db import migrations, models

CREATOR_WCA_ID = "2022TREM02"


def set_creator(apps, schema_editor):
    User = apps.get_model("core", "User")
    User.objects.filter(wca_id=CREATOR_WCA_ID).update(is_creator=True)


class Migration(migrations.Migration):

    dependencies = [
        ("core", "0015_user_created_at"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="is_creator",
            field=models.BooleanField(default=False),
        ),
        migrations.RunPython(set_creator, migrations.RunPython.noop),
    ]
