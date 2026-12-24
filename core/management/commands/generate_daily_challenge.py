from django.core.management.base import BaseCommand
from datetime import timedelta
from core.dates import today as paris_today, parse_date
import math
import random
import requests
from bs4 import BeautifulSoup
from core.cubeur_weight import drawable_cubeurs, daily_weights
from core.events import event_counts
from core.models import DailyChallenge, Cubeur, Competition, CubeurRanking, Event, ChampionshipResult, NationalRecord

CUTOFF = paris_today() - timedelta(days=50)
SINGLE_ONLY_EVENTS = {"333bf", "444bf", "555bf", "333mbf"}
WCA_API = "https://www.worldcubeassociation.org/api/v0"
LOCATION_PROXIMITY_KM = 5
LOCATION_CITY_CUTOFF_DAYS = 50

def _get_ranking_result_type(event_slug):
    return "single" if event_slug in SINGLE_ONLY_EVENTS else "average"

class Command(BaseCommand):
    help = "Génère le défi quotidien"

    def add_arguments(self, parser):
        parser.add_argument(
            "--days-ahead", type=int, default=1,
            help="Génère tous les défis manquants d'aujourd'hui jusqu'à J+N (défaut : 1).",
        )
        parser.add_argument(
            "--date", type=str, default=None,
            help="Génère uniquement le défi de cette date (YYYY-MM-DD).",
        )

    def handle(self, *args, **options):
        """
        Les défis sont générés EN AVANCE (par défaut : aujourd'hui + demain,
        s'ils n'existent pas encore). Ainsi, à minuit pile, le défi du jour
        existe déjà, quel que soit l'horaire de la cron ou la durée des imports.
        Les dates sont toujours celles de Paris (jamais date.today(), en UTC).
        """
        if options["date"]:
            target = parse_date(options["date"])
            if target is None:
                self.stderr.write("Date invalide.")
                return
            targets = [target]
        else:
            start = paris_today()
            targets = [start + timedelta(days=i) for i in range(options["days_ahead"] + 1)]

        for target_date in targets:
            existing = DailyChallenge.objects.filter(date=target_date).first()
            if existing:
                self.stdout.write(f"Défi du {target_date} déjà généré.")
                self._complete(existing)
                continue
            self._generate(target_date)

    def _complete(self, challenge):
        """Complète un défi déjà généré avec les champs ajoutés depuis (maj de décembre)."""
        if challenge.ranking_answer_rank is None and challenge.ranking_cubeur_id:
            self._freeze_ranking_answer(challenge)
            challenge.save(update_fields=["ranking_answer_rank", "ranking_answer_score", "ranking_answer_tie_count"])
            self.stdout.write(f"  Réponse du classement figée : rang {challenge.ranking_answer_rank}")

        if challenge.nr_record_id is None:
            challenge.nr_record = self._pick_nr(challenge.date)
            if challenge.nr_record:
                challenge.save(update_fields=["nr_record"])
                self.stdout.write(f"  NR ajouté : {challenge.nr_record}")

    def _freeze_ranking_answer(self, challenge):
        ranking = CubeurRanking.objects.filter(
            cubeur_id=challenge.ranking_cubeur_id,
            event_id=challenge.ranking_event_id,
            result_type=challenge.ranking_result_type,
        ).first()
        if ranking:
            challenge.ranking_answer_rank = ranking.national_rank
            challenge.ranking_answer_score = ranking.score
            challenge.ranking_answer_tie_count = CubeurRanking.objects.filter(
                event_id=challenge.ranking_event_id,
                result_type=challenge.ranking_result_type,
                national_rank=ranking.national_rank,
            ).count()

    def _generate(self, target_date):
        cubeur = self._pick_cubeur(target_date)
        self._get_avatar_url(cubeur)
        competition = self._pick_competition()
        ranking_cubeur, ranking_event, ranking_result_type = self._pick_ranking(cubeur, target_date)
        self._get_avatar_url(ranking_cubeur)
        podium_competition, podium_event = self._pick_podium()
        location_competition = self._pick_location_competition(competition)

        challenge = DailyChallenge(
            date=target_date,
            cubeur=cubeur,
            competition=competition,
            ranking_cubeur=ranking_cubeur,
            ranking_event=ranking_event,
            ranking_result_type=ranking_result_type,
            podium_competition=podium_competition,
            podium_event=podium_event,
            location_competition=location_competition,
            nr_record=self._pick_nr(target_date),
        )
        self._freeze_ranking_answer(challenge)
        challenge.save()

        self.stdout.write(self.style.SUCCESS(f"Défi du {target_date} généré !"))
        self.stdout.write(f"  Cubeur     : {cubeur.first_name} {cubeur.last_name}")
        self.stdout.write(f"  Compet     : {competition.name}")
        self.stdout.write(f"  Classement : {ranking_cubeur.first_name} {ranking_cubeur.last_name} / {ranking_event.name} ({ranking_result_type})")
        self.stdout.write(f"  Podium     : {podium_competition.name} / {podium_event.name}")
        self.stdout.write(f"  Location   : {location_competition.name}")
        if challenge.nr_record:
            self.stdout.write(f"  NR         : {challenge.nr_record}")

    # Devine le NR : poids dégressif avec l'ancienneté (comme les compétitions),
    # avec un plancher pour que les vieux NR sortent encore de temps en temps.
    NR_WEIGHT_MAX_DAYS = 3650
    NR_WEIGHT_FLOOR = 365
    NR_RECENT_DAYS = 50

    def _nr_weight(self, record, ref_date):
        age_days = (ref_date - record.date).days
        return max(self.NR_WEIGHT_FLOOR, self.NR_WEIGHT_MAX_DAYS - age_days)

    def _pick_nr(self, target_date):
        records = list(NationalRecord.objects.all())
        if not records:
            return None

        recent = set(
            DailyChallenge.objects.filter(
                date__gte=target_date - timedelta(days=self.NR_RECENT_DAYS),
                nr_record__isnull=False,
            ).values_list("nr_record_id", flat=True)
        )
        candidates = [r for r in records if r.id not in recent] or records
        weights = [self._nr_weight(r, target_date) for r in candidates]
        return random.choices(candidates, weights=weights, k=1)[0]

    def _get_avatar_url(self, cubeur):
        """
        Photo du cubeur via l'API officielle WCA (person.avatar.url) ; le scraping de la
        page profil ne sert plus que de secours (la WCA y répond parfois 403 depuis Railway).
        Une photo introuvable ne bloque jamais la génération du défi.
        """
        try:
            url = self._avatar_from_api(cubeur.wca_id) or self._avatar_from_profile_page(cubeur.wca_id)
        except Exception as e:
            self.stdout.write(f"la photo du cubeur du jour n'a pas pu être importée : {type(e).__name__}")
            return None
        if not url:
            self.stdout.write("la photo du cubeur du jour n'a pas pu être importée")
            return None
        cubeur.avatar_url = url
        cubeur.save(update_fields=["avatar_url"])
        return url

    def _avatar_from_api(self, wca_id):
        try:
            response = requests.get(f"{WCA_API}/persons/{wca_id}", timeout=15)
            if response.status_code != 200:
                return None
            return response.json()["person"]["avatar"]["url"] or None
        except (requests.RequestException, ValueError, KeyError, TypeError):
            return None

    def _avatar_from_profile_page(self, wca_id):
        headers = {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/140.0.0.0 Safari/537.36"
            ),
            "Accept": (
                "text/html,application/xhtml+xml,application/xml;"
                "q=0.9,image/avif,image/webp,*/*;q=0.8"
            ),
            "Accept-Language": "fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7",
        }
        response = requests.get(f"https://www.worldcubeassociation.org/persons/{wca_id}", headers=headers, timeout=15)
        if response.status_code != 200:
            return None
        img = BeautifulSoup(response.text, "html.parser").find("img", class_="avatar")
        return img.get("src") if img else None

    def _pick_cubeur(self, target_date=None):
        recent = DailyChallenge.objects.filter(date__gte=CUTOFF).values_list('cubeur_id', flat=True)
        eligible = drawable_cubeurs(target_date)
        # Replis pour toujours avoir un défi : tirés récemment, puis tous les actifs
        cubeurs = (
            list(eligible.exclude(id__in=recent))
            or list(eligible)
            or list(Cubeur.objects.filter(is_active=True))
        )
        weights = daily_weights(cubeurs)
        return random.choices(cubeurs, weights=weights, k=1)[0]
    
    def _pick_competition(self):
        recent = list(DailyChallenge.objects.filter(date__gte=CUTOFF).values_list('competition_id', flat=True))
        competitions = list(Competition.objects.filter(participant_count__gt=0).exclude(id__in=recent))
        if not competitions:
            competitions = list(Competition.objects.filter(participant_count__gt=0))
        weights = [self._competition_weight(c) for c in competitions]
        return random.choices(competitions, weights=weights, k=1)[0]

    def _pick_ranking(self, excluded_cubeur, target_date):
        recent_pairs = set(
            DailyChallenge.objects.filter(
                date__gte=paris_today() - timedelta(days=50)
            ).exclude(
                ranking_cubeur__isnull=True
            ).values_list(
                "ranking_cubeur_id",
                "ranking_event_id",
                "ranking_result_type"
            )
        )

        recent_cubeurs = set(
            DailyChallenge.objects.filter(
                date__gte=paris_today() - timedelta(days=15)
            ).exclude(
                ranking_cubeur__isnull=True
            ).values_list(
                "ranking_cubeur_id",
                flat=True
            )
        )

        all_rankings = [
            r for r in CubeurRanking.objects.filter(
                cubeur__is_active=True,
                national_rank__lte=100
            ).select_related("cubeur", "event")
            if event_counts(r.event.slug, target_date)
        ]

        available = []

        for ranking in all_rankings:
            expected_type = _get_ranking_result_type(ranking.event.slug)

            if ranking.result_type != expected_type:
                continue

            if ranking.cubeur_id == excluded_cubeur.id:
                continue

            if ranking.cubeur_id in recent_cubeurs:
                continue

            if (
                ranking.cubeur_id,
                ranking.event_id,
                ranking.result_type
            ) in recent_pairs:
                continue

            available.append(ranking)

        if not available:
            available = [
                r for r in all_rankings
                if r.cubeur_id != excluded_cubeur.id
                and r.result_type == _get_ranking_result_type(r.event.slug)
            ]

        weights = [(101 - r.national_rank) ** 1.5 for r in available]
        ranking = random.choices(available, weights=weights, k=1)[0]

        return (
            ranking.cubeur,
            ranking.event,
            ranking.result_type,
        )

    def _pick_podium(self):
        recent = DailyChallenge.objects.filter(date__gte=CUTOFF).exclude(
            podium_competition__isnull=True
        ).values_list('podium_competition_id', 'podium_event_id')
        recent_pairs = set(recent)

        championships = Competition.objects.filter(is_championship=True)

        valid_pairs = []
        for comp in championships:
            events = ChampionshipResult.objects.filter(
                competition=comp
            ).values_list('event_id', flat=True).distinct()

            for event_id in events:
                if (comp.id, event_id) in recent_pairs:
                    continue

                # Compter les finalistes avec un score valide (ni -1 ni 0)
                valid_results = ChampionshipResult.objects.filter(
                    competition=comp,
                    event_id=event_id,
                    best__gt=0,
                ).count()

                if valid_results >= 3:
                    valid_pairs.append((comp, event_id))

        if not valid_pairs:
            valid_pairs = [
                (comp, event_id)
                for comp in championships
                for event_id in ChampionshipResult.objects.filter(
                    competition=comp,
                    best__gt=0,
                ).values_list('event_id', flat=True).distinct()
            ]

        comp, event_id = random.choice(valid_pairs)
        return comp, Event.objects.get(id=event_id)

    def _competition_weight(self, competition):
        age_days = (paris_today() - competition.date_from).days
        return max(1, 3650 - age_days)

    def _distance_km(self, lat1, lon1, lat2, lon2):
        lat_avg = math.radians((lat1 + lat2) / 2)
        dx = math.radians(lon2 - lon1) * math.cos(lat_avg)
        dy = math.radians(lat2 - lat1)
        return 6371 * math.sqrt(dx ** 2 + dy ** 2)

    def _pick_location_competition(self, competition_du_jour):
        cutoff = paris_today() - timedelta(days=LOCATION_CITY_CUTOFF_DAYS)

        recent_locations = list(
            DailyChallenge.objects.filter(
                date__gte=cutoff
            ).exclude(
                location_competition__isnull=True
            ).values_list('location_competition__latitude', 'location_competition__longitude')
        )
        recent_locations.append((competition_du_jour.latitude, competition_du_jour.longitude))

        recent_ids = list(DailyChallenge.objects.filter(date__gte=CUTOFF).values_list('competition_id', flat=True))
        candidates = Competition.objects.filter(participant_count__gt=0).exclude(id__in=recent_ids).exclude(id=competition_du_jour.id)

        filtered = [
            c for c in candidates
            if all(
                self._distance_km(c.latitude, c.longitude, lat, lon) > LOCATION_PROXIMITY_KM
                for lat, lon in recent_locations
            )
        ]

        if not filtered:
            filtered = [
                c for c in Competition.objects.filter(participant_count__gt=0).exclude(id=competition_du_jour.id)
                if self._distance_km(c.latitude, c.longitude, competition_du_jour.latitude, competition_du_jour.longitude) > LOCATION_PROXIMITY_KM
            ]

        weights = [self._competition_weight(c) for c in filtered]
        return random.choices(filtered, weights=weights, k=1)[0]