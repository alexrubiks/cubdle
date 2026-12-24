from django.core.management.base import BaseCommand, CommandError
import requests
from core.events import event_counts
from core.models import Cubeur, CubeurRanking, Event

SINGLE_ONLY_EVENTS = {"333bf", "444bf", "555bf", "333mbf"}
REST_API = "https://raw.githubusercontent.com/robiningelbrecht/wca-rest-api/refs/heads/v1"
TIMEOUT = 30  # secondes par requête : une requête bloquée ne doit pas figer la tâche de nuit
# Garde-fou : si la liste récupérée fait moins de la moitié des cubeurs actifs,
# c'est un incident côté source -> on ne désactive personne.
MIN_ACTIVE_RATIO = 0.5


# environ 120 cubeurs importés / minute
class Command(BaseCommand):
    help = "Importe les cubeurs FR top 100 par event"

    def handle(self, *args, **kwargs):
        self.events = {e.slug: e for e in Event.objects.all()}
        self.stdout.write("Récupération des WCA IDs...")
        cubers_id, complete = self._fetch_cubers_ids()
        if not cubers_id:
            raise CommandError("Aucun cubeur récupéré (source indisponible ?) : rien n'est modifié.")

        total = len(cubers_id)
        failed = []
        self.stdout.write(f"{total} cubeurs trouvés, import en cours...")
        for i, wca_id in enumerate(sorted(cubers_id), start=1):
            try:
                self._import_cubeur(wca_id)
            except Exception as e:  # un cubeur en erreur ne doit pas arrêter l'import des autres
                failed.append(wca_id)
                self.stdout.write(f"\n  ✗ {wca_id} : {type(e).__name__}")
            self.stdout.write(f"\rImport cubeurs : {i}/{total}", ending="")
            self.stdout.flush()
        self.stdout.write("")
        if failed:
            self.stdout.write(self.style.WARNING(f"{len(failed)} cubeur(s) non mis à jour : {', '.join(failed)}"))

        self._update_active(cubers_id, complete)
        self.stdout.write(self.style.SUCCESS("Import terminé !"))

    def _update_active(self, cubers_id, complete):
        Cubeur.objects.filter(wca_id__in=cubers_id).update(is_active=True)

        currently_active = Cubeur.objects.filter(is_active=True).count()
        if not complete:
            self.stdout.write(self.style.WARNING(
                "Liste des classements incomplète : aucun cubeur désactivé cette nuit."
            ))
            return
        if len(cubers_id) < MIN_ACTIVE_RATIO * currently_active:
            self.stdout.write(self.style.WARNING(
                f"Liste anormalement courte ({len(cubers_id)} cubeurs pour {currently_active} actifs) : "
                "aucun cubeur désactivé cette nuit."
            ))
            return
        Cubeur.objects.exclude(wca_id__in=cubers_id).update(is_active=False)

    def _get_json(self, url):
        response = requests.get(url, timeout=TIMEOUT)
        response.raise_for_status()
        return response.json()

    def _fetch_cubers_ids(self):
        """Renvoie (ids, complète) : complète = tous les fichiers de classement ont été lus."""
        cubers_id = set()
        complete = True
        for event in self.events.values():
            if not event_counts(event.slug):
                continue  # les rangs restent importés (colonnes de la grille), pas les cubeurs
            for metric in ["single", "average"]:
                if metric == "average" and not event.has_avg:
                    continue
                try:
                    data = self._get_json(f"{REST_API}/rank/FR/{metric}/{event.slug}.json")
                except (requests.RequestException, ValueError) as e:
                    complete = False
                    self.stdout.write(f"  ✗ classement {event.slug} {metric} : {type(e).__name__}")
                    continue
                for person in data["items"]:
                    if person["rank"]["country"] <= 100:
                        cubers_id.add(person["personId"])
        return cubers_id, complete

    def _import_cubeur(self, wca_id):
        person = self._get_json(f"{REST_API}/persons/{wca_id}.json")
        if person["country"] != "FR":
            return

        cubeur, _ = Cubeur.objects.update_or_create(
            wca_id=wca_id,
            defaults={
                "first_name": person["name"].split(" ")[0],
                "last_name": " ".join(person["name"].split(" ")[1:]),
                "wca_year": int(wca_id[:4]),
                "competition_count": person["numberOfCompetitions"],
                "gold_count": person["medals"]["gold"],
                "silver_count": person["medals"]["silver"],
                "bronze_count": person["medals"]["bronze"],
            }
        )

        self._import_rankings(cubeur, person)

    def _import_rankings(self, cubeur, person):
        for key, result_type in (("singles", "single"), ("averages", "average")):
            for item in person["rank"][key]:
                event = self.events.get(item["eventId"])
                if event is None:
                    continue

                national_rank = item["rank"]["country"]
                if national_rank < 1:
                    continue

                CubeurRanking.objects.update_or_create(
                    cubeur=cubeur,
                    event=event,
                    result_type=result_type,
                    defaults={
                        "national_rank": national_rank,
                        "score": item["best"],
                    }
                )
