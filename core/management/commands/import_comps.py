from django.core.management.base import BaseCommand, CommandError
import re
import requests
from datetime import date, timedelta
from core.comp_import import sync_comps
from core.models import Competition, Event

MONTHS_FR = {
    1: "janvier", 2: "février", 3: "mars", 4: "avril",
    5: "mai", 6: "juin", 7: "juillet", 8: "août",
    9: "septembre", 10: "octobre", 11: "novembre", 12: "décembre"
}

# importe 500 comps en quelques secondes
class Command(BaseCommand):
    help = "Importe toutes les compétitions WCA FR"

    def add_arguments(self, parser):
        parser.add_argument(
            "--refresh",
            action="store_true",
            help="Met aussi à jour les compétitions déjà en base (sans toucher au nombre de compétiteurs)",
        )

    def handle(self, *args, **options):
        # Mode infini des compétitions des prochains jours (indépendant de la suite)
        try:
            sync_comps(log=self.stdout.write)
        except Exception as e:
            self.stdout.write(f"Compétitions à venir non mises à jour : {type(e).__name__} {e}")

        self.events = {e.slug: e for e in Event.objects.all()}
        # Une compétition n'est importée qu'une semaine après son début : ses données sont
        # alors définitives. Par défaut, on n'importe donc que les nouvelles.
        self.refresh = options["refresh"]
        self.known = set(Competition.objects.values_list("wca_id", flat=True))
        self.created = 0

        self.stdout.write("Récupération des compétitions FR...")
        try:
            response = requests.get(
                "https://raw.githubusercontent.com/robiningelbrecht/wca-rest-api/refs/heads/v1/competitions/FR.json",
                timeout=60,
            )
            response.raise_for_status()
            data = response.json()
        except (requests.RequestException, ValueError) as e:
            raise CommandError(f"Liste des compétitions indisponible ({type(e).__name__}) : rien n'est modifié.")
        competitions = data["items"]

        total = len(competitions)
        self.stdout.write(f"{len(competitions)} compétitions trouvées, import en cours...")

        skipped_cancelled = 0

        for i, comp in enumerate(competitions, start=1):
            try:
                if not self._import_competition(comp):
                    skipped_cancelled += 1
            except Exception as e:  # une compétition en erreur ne bloque pas les autres
                self.stdout.write(f"\n  ✗ {comp.get('id')} : {type(e).__name__}")

            self.stdout.write(
                f"\rImport compétitions : {i}/{total}",
                ending=""
            )
            self.stdout.flush()
        self.stdout.write("")

        self.stdout.write(f"{skipped_cancelled} compétitions annulées ignorées.")
        self.stdout.write(f"{self.created} nouvelle(s) compétition(s) importée(s).")
        self.stdout.write(self.style.SUCCESS("Import terminé !"))

    def _import_competition(self, comp):
        if comp.get("isCanceled"):
            return False

        date_from_str = comp["date"]["from"]
        date_till_str = comp["date"]["till"]
        parsed_date_from = date.fromisoformat(date_from_str)

        cutoff = date.today() - timedelta(days=7)
        if parsed_date_from > cutoff:
            return True

        if comp["id"] in self.known and not self.refresh:
            return True  # déjà importée, rien ne change

        month_str, year_str = self._format_month_year(date_from_str, date_till_str)

        organizers = [o["name"] for o in comp["organisers"]]
        delegates = [d["name"] for d in comp["wcaDelegates"]]
        coords = comp["venue"]["coordinates"]

        # participant_count : -1 seulement à la création (scrape_missing_data le remplit ensuite) ;
        # on ne l'écrase jamais pour une compétition déjà connue.
        fields = {
            "name": comp["name"].strip(),
            "date_from": parsed_date_from,
            "month": month_str,
            "year": year_str,
            "day_count": comp["date"]["numberOfDays"],
            "latitude": coords["latitude"],
            "longitude": coords["longitude"],
            "organizers": organizers,
            "delegates": delegates,
            "is_championship": self._is_championship(comp["id"]),
        }
        # create_defaults remplace defaults à la création : on y remet tous les champs
        competition, created = Competition.objects.update_or_create(
            wca_id=comp["id"],
            defaults=fields,
            create_defaults={**fields, "participant_count": -1},
        )

        event_objects = [
            self.events[slug]
            for slug in comp["events"]
            if slug in self.events
        ]
        competition.events.set(event_objects)
        if created:
            self.created += 1

        return True

    def _format_month_year(self, date_from, date_till):
        year_from, month_from, _ = date_from.split("-")
        year_till, month_till, _ = date_till.split("-")

        month_from_str = MONTHS_FR[int(month_from)]
        month_till_str = MONTHS_FR[int(month_till)]

        if year_from != year_till:
            return f"{month_from_str}-{month_till_str}", f"{year_from}-{year_till}"
        elif month_from != month_till:
            return f"{month_from_str}-{month_till_str}", year_from
        else:
            return month_from_str, year_from

    def _is_championship(self, wca_id):
        return bool(re.match(r'^(France|FrenchChampionship|FrenchFMCChampionship)\d{4}', wca_id))