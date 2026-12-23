import time

from django.core.management.base import BaseCommand
import requests
from core.models import Competition, Cubeur

WCA_API = "https://www.worldcubeassociation.org/api/v0"
RESULTS_API = "https://raw.githubusercontent.com/robiningelbrecht/wca-rest-api/refs/heads/v1/results"
RETRY_DELAY = 5  # secondes avant le 2e essai (429 / erreur réseau)


class Command(BaseCommand):
    help = "Remplit les données manquantes (participant_count et gender)"

    def add_arguments(self, parser):
        parser.add_argument(
            "--recheck-other",
            action="store_true",
            help="Revérifie aussi les cubeurs en genre 'o' (mal classés par l'ancien scraping HTML)",
        )

    def handle(self, *args, **options):
        self._fill_participant_counts()
        self._scrape_genders(recheck_other=options["recheck_other"])
        self.stdout.write(self.style.SUCCESS("Scraping terminé !"))

    def _fill_participant_counts(self):
        """
        Nombre de compétiteurs = personnes différentes dans les résultats de la compétition.
        Même source que les imports : le site WCA répond 403 au serveur, on ne le lit plus.
        """
        competitions = Competition.objects.filter(participant_count__lte=0)
        total = competitions.count()
        self.stdout.write(f"{total} compétitions sans participant_count")

        for i, competition in enumerate(competitions, start=1):
            count = self._count_participants(competition)
            if count is None:
                continue  # résultats pas encore publiés ou erreur : réessai à la prochaine exécution
            competition.participant_count = count
            competition.save(update_fields=["participant_count"])
            self.stdout.write(f"  ✓ {competition.name} : {count} ({i}/{total})")

    def _count_participants(self, competition):
        """Renvoie le nombre de compétiteurs, ou None si l'info n'a pas pu être récupérée."""
        try:
            response = requests.get(f"{RESULTS_API}/{competition.wca_id}.json", timeout=30)
            if response.status_code != 200:
                self.stdout.write(f"  ✗ {competition.name} (HTTP {response.status_code})")
                return None
            count = len({result["personId"] for result in response.json()["items"]})
        except requests.RequestException as e:
            self.stdout.write(f"  ✗ {competition.name} (erreur réseau : {type(e).__name__})")
            return None
        except (ValueError, KeyError, TypeError):
            self.stdout.write(f"  ? {competition.name} : résultats illisibles")
            return None

        if count == 0:
            self.stdout.write(f"  ? {competition.name} : aucun résultat")
            return None
        return count

    def _scrape_genders(self, recheck_other=False):
        # API officielle WCA : person.gender vaut déjà "m" / "f" / "o".
        # (L'ancien scraping HTML ne marche plus depuis la refonte des profils WCA.)
        statuses = ["?", "o"] if recheck_other else ["?"]
        cubeurs = Cubeur.objects.filter(gender__in=statuses)
        total = cubeurs.count()
        self.stdout.write(f"{total} cubeurs à vérifier (genre {' / '.join(statuses)})")

        for i, cubeur in enumerate(cubeurs, start=1):
            gender = self._fetch_gender(cubeur.wca_id)
            if gender is None:
                # échec : on laisse tel quel, réessai à la prochaine exécution
                continue

            if gender != cubeur.gender:
                cubeur.gender = gender
                cubeur.save(update_fields=["gender"])
            self.stdout.write(f"  ✓ {cubeur.first_name} {cubeur.last_name} : {gender} ({i}/{total})")

    def _fetch_gender(self, wca_id):
        """Renvoie "m" / "f" / "o", ou None si l'info n'a pas pu être récupérée."""
        url = f"{WCA_API}/persons/{wca_id}"
        for attempt in range(2):
            try:
                response = requests.get(url, timeout=15)
            except requests.RequestException as e:
                self.stdout.write(f"  ✗ {wca_id} (erreur réseau : {e.__class__.__name__})")
                response = None
            else:
                if response.status_code == 200:
                    break
                self.stdout.write(f"  ✗ {wca_id} (HTTP {response.status_code})")
                if response.status_code != 429:
                    return None
            if attempt == 0:
                time.sleep(RETRY_DELAY)
        else:
            return None

        try:
            gender = response.json()["person"]["gender"]
        except (ValueError, KeyError, TypeError):
            self.stdout.write(f"  ? {wca_id} : réponse API inattendue")
            return None

        if gender not in ("m", "f", "o"):
            self.stdout.write(f"  ? {wca_id} : genre inconnu ({gender!r})")
            return None
        return gender