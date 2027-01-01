import math
import unicodedata
from datetime import date, timedelta
from urllib.parse import urlencode

from django.db import transaction
from django.utils import timezone
from django.conf import settings
from django.shortcuts import redirect, get_object_or_404
from requests_oauthlib import OAuth2Session
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.response import Response
from rest_framework_simplejwt.tokens import AccessToken
from rest_framework.permissions import AllowAny
from .authentication import CubdleJWTAuthentication

from core.news import ANNOUNCEMENTS
from core.pseudo import pseudo_taken, unique_pseudo, validate_pseudo
from core.models import (
    ChampionshipResult,
    Competition,
    Cubeur,
    CubeurRanking,
    DailyChallenge,
    DailyProgress,
    NationalRecord,
    User,
    Score,
    Game,
)
from core.serializers import (
    CompetitionSearchSerializer,
    CubeurSearchSerializer,
    DailyChallengeSerializer,
)

from .dates import (
    ARCHIVE_START,
    ChallengeDateError,
    is_launched,
    is_playable,
    parse_date,
    get_challenge_date,
    resolve_challenge_date,
    today as paris_today,
)
from .leaderboards import GAME_SORT_ORDER, crowned_user_ids, effective_score, game_points, general_leaderboard, streak_for_user
from .reconcile import reconcile_done
from . import badges
from .profiles import cube_of, name_badges, player_card
from .score_repair import ensure_scores, score_timing
from .progress import (
    client_skipped,
    merge_progress,
    get_podium_entries,
    guessed_keys,
    get_podium_ranked_by,
    podium_display_score,
)


def _already_scored(request, game_slug, day):
    """Joueur connecté qui a déjà un Score pour ce jeu ce jour-là (= partie terminée)."""
    if not getattr(request.user, "is_authenticated", False):
        return False
    return Score.objects.filter(user=request.user, game__slug=game_slug, date=day).exists()

# SINGLE_ONLY_EVENTS : voir core/progress.py

################################################################################
#####  AUTH WCA  ###############################################################
################################################################################

def serialize_base_guesses(user):
    cubeur, compet = user.base_cubeur, user.base_competition
    return {
        "cubeur": {"id": cubeur.id, "name": f"{cubeur.first_name} {cubeur.last_name}"} if cubeur else None,
        "competition": {"id": compet.id, "name": compet.name} if compet else None,
    }


@api_view(["GET"])
def me(request):
    badges.ensure_computed(request.user)
    return Response({
        "user_id": request.user.id,
        "wca_id": request.user.wca_id,
        "pseudo": request.user.pseudo,
        "avatar": cube_of(request.user),
        "is_supporter": request.user.is_supporter,
        "is_creator": request.user.is_creator,
        "endless_badges": request.user.endless_badges,
        "badges": request.user.badges,
        "new_badges": badges.new_badges(request.user),
        "seen_announcements": request.user.seen_announcements,
        # Jours joués depuis le lancement (même calcul que la page /admin)
        "days_played": Score.objects.filter(user=request.user, date__gte=ARCHIVE_START)
            .values("date").distinct().count(),
        "base_guesses": serialize_base_guesses(request.user),
        # seulement pour les admins (les autres ne voient même pas la clé)
        **({"is_admin": True} if request.user.wca_id in settings.CUBDLE_ADMIN_WCA_IDS else {}),
        **({"early_access": True} if request.user.wca_id in settings.CUBDLE_BETA_WCA_IDS else {}),
    })

def wca_login(request):
    client = OAuth2Session(
        settings.WCA_CLIENT_ID,
        redirect_uri=settings.WCA_REDIRECT_URI,
    )

    authorization_url, state = client.authorization_url(
        "https://www.worldcubeassociation.org/oauth/authorize"
    )

    request.session["oauth_state"] = state

    return redirect(authorization_url)


def wca_callback(request):

    # 1) Reprendre la session OAuth créée au login
    client = OAuth2Session(
        settings.WCA_CLIENT_ID,
        state=request.session["oauth_state"],
        redirect_uri=settings.WCA_REDIRECT_URI,
    )

    # 2) Échanger le code WCA contre un token WCA
    client.fetch_token(
        "https://www.worldcubeassociation.org/oauth/token",
        client_secret=settings.WCA_CLIENT_SECRET,
        authorization_response=request.build_absolute_uri(),
    )

    # 3) Récupérer les informations du cubeur connecté
    response = client.get(
        "https://www.worldcubeassociation.org/api/v0/me"
    )

    # 4) Créer ou récupérer le cubeur dans ta base
    wca_data = response.json()
    wca_user = wca_data["me"]

    user = User.objects.filter(wca_id=wca_user["wca_id"]).first()
    if user is None:
        user = User.objects.create(
            wca_id=wca_user["wca_id"],
            # Nom WCA, avec un suffixe s'il est déjà pris comme pseudo (« Nom 2 »)
            pseudo=unique_pseudo(wca_user["name"]),
            created_at=timezone.now(),
        )

    # 5) Créer notre JWT Cubdle
    token = AccessToken()

    token["user_id"] = user.id
    token["wca_id"] = user.wca_id
    token["pseudo"] = user.pseudo

    # 6) Rediriger vers React avec le token
    params = urlencode({
        "token": str(token),
    })

    return redirect(
        f"https://cubdle.fr/auth/callback?{params}"
    )

@api_view(["PATCH"])
def update_pseudo(request):
    pseudo, error = validate_pseudo(request.data.get("pseudo", ""))
    if error:
        return Response({"error": error}, status=400)

    user = request.user
    # Un pseudo = un seul compte (sans tenir compte des majuscules ni des accents)
    if pseudo_taken(pseudo, exclude_user_id=user.pk):
        return Response({"error": "Ce pseudo est déjà pris."}, status=400)
    user.pseudo = pseudo
    user.save(update_fields=["pseudo"])

    return Response({
        "wca_id": user.wca_id,
        "pseudo": user.pseudo,
        "is_supporter": user.is_supporter,
        "is_creator": user.is_creator,
    })

@api_view(["PATCH"])
def update_base_guesses(request):
    """Guess de base Cubeur / Compétition : {cubeur_id?, competition_id?}, null pour effacer."""
    user = request.user
    if not getattr(user, "is_authenticated", False):
        return Response({"error": "Connexion requise."}, status=401)

    fields = []
    for key, attr, model in (("cubeur_id", "base_cubeur", Cubeur), ("competition_id", "base_competition", Competition)):
        if key not in request.data:
            continue
        value = request.data[key]
        if value is None:
            setattr(user, attr, None)
        else:
            obj = model.objects.filter(pk=value).first() if str(value).isdigit() else None
            if obj is None:
                return Response({"error": "Choix introuvable."}, status=400)
            setattr(user, attr, obj)
        fields.append(attr)

    if fields:
        user.save(update_fields=fields)
    return Response({"base_guesses": serialize_base_guesses(user)})


@api_view(["POST"])
def mark_announcement_seen(request):
    """Coche (ou décoche) des nouveautés, sur tous les appareils du joueur : {keys: [...], seen}."""
    if not getattr(request.user, "is_authenticated", False):
        return Response({"error": "Connexion requise."}, status=401)

    keys = request.data.get("keys")
    if not isinstance(keys, list) or not keys or any(k not in ANNOUNCEMENTS for k in map(str, keys)):
        return Response({"error": "Nouveauté inconnue."}, status=400)
    with transaction.atomic():  # deux cases cochées à la suite ne s'écrasent pas
        user = User.objects.select_for_update().get(pk=request.user.pk)
        kept = [k for k in user.seen_announcements if k not in keys]
        user.seen_announcements = kept + (list(dict.fromkeys(keys)) if request.data.get("seen", True) else [])
        user.save(update_fields=["seen_announcements"])
    return Response({"seen_announcements": user.seen_announcements})

################################################################################
#####  DAILY  ##################################################################
################################################################################

def _get_challenge(request):
    """
    Résout la date demandée (?date= / body "date", défaut : aujourd'hui à Paris)
    et renvoie (challenge, error_response).
    """
    try:
        day = resolve_challenge_date(request)
    except ChallengeDateError as e:
        return None, Response({"error": str(e)}, status=403)

    challenge = DailyChallenge.objects.filter(date=day).first()
    if challenge is None:
        return None, Response({"error": "Aucun défi disponible pour cette date"}, status=404)
    return challenge, None


@api_view(['GET'])
def daily_challenge(request):
    challenge, error = _get_challenge(request)
    if error:
        return error

    serializer = DailyChallengeSerializer(challenge)
    data = {**serializer.data, "date": str(challenge.date), "today": str(paris_today())}

    # Places du podium, ex æquo compris (ex : [1, 2, 2]) : une ligne par personne
    if challenge.podium_competition is not None:
        data["podium_positions"] = [e.position for e in get_podium_entries(challenge)]
        data["podium_ranked_by"] = get_podium_ranked_by(challenge)

    # Devine le NR : uniquement à partir du lancement, sans nom ni compétition
    nr = challenge.nr_record
    if is_launched() and nr is not None:
        data["nr"] = {
            "event_id": nr.event_id,
            "event_name": nr.event_name,
            "record_type": nr.record_type,
            "value": nr.value,
            "date": str(nr.date),
        }

    return Response(data)


@api_view(['GET'])
def yesterday_challenge(request):
    try:
        day = resolve_challenge_date(request)
    except ChallengeDateError as e:
        return Response({"error": str(e)}, status=403)
    yesterday = day - timedelta(days=1)
    challenge = DailyChallenge.objects.filter(date=yesterday).first()
    if not challenge:
        return Response({"cubeur": None, "competition": None})
    
    return Response({
        "cubeur": f"{challenge.cubeur.first_name} {challenge.cubeur.last_name}" if challenge.cubeur else None,
        "competition": challenge.competition.name if challenge.competition else None,
    })

################################################################################
#####  SEARCH  #################################################################
################################################################################

def normalize(s):
    return ''.join(
        c for c in unicodedata.normalize('NFD', s)
        if unicodedata.category(c) != 'Mn'
    ).lower()


def build_hint(text, mistakes, first_at=5, every=5):
    if mistakes < first_at:
        return ""

    letters_to_reveal = 1 + (mistakes - first_at) // every

    revealed = []
    count = 0

    for char in text:
        if count >= letters_to_reveal:
            break
        revealed.append(char)
        if char.isalpha():
            count += 1

    return "".join(revealed)


@api_view(['GET'])
def cubeur_detail(request, pk):
    cubeur = get_object_or_404(Cubeur, id=pk)

    return Response({
        "id": cubeur.id,
        "wca_id": cubeur.wca_id,
        "name": f"{cubeur.first_name} {cubeur.last_name}",
        "avatar_url": cubeur.avatar_url,
    })


@api_view(['GET'])
def competition_detail(request, pk):
    competition = get_object_or_404(Competition, id=pk)

    return Response({
        "id": competition.id,
        "name": competition.name,
        "wca_id": competition.wca_id,
    })


@api_view(['GET'])
def cubeur_search(request):
    query = request.query_params.get("q", "").strip()
    if len(query) < 2:
        return Response([])

    query_norm = normalize(query)
    terms = query_norm.split()

    active_only = request.query_params.get("active_only", "true").lower() == "true"
    exclude_ids = request.query_params.get("exclude_ids", "")
    exclude_ids = [int(i) for i in exclude_ids.split(",") if i.strip().isdigit()]

    cubeurs = Cubeur.objects.all()

    if active_only:
        cubeurs = cubeurs.filter(is_active=True)

    if exclude_ids:
        cubeurs = cubeurs.exclude(id__in=exclude_ids)

    results = []

    for cubeur in cubeurs:
        full = normalize(f"{cubeur.first_name} {cubeur.last_name}")

        if not all(term in full for term in terms):
            continue

        words = full.split()

        if full.startswith(query_norm):
            category = 0
        elif all(any(word.startswith(term) for word in words) for term in terms):
            category = 1
        else:
            category = 2

        position = min(full.find(term) for term in terms)
        results.append((category, position, full, cubeur))

    results.sort(key=lambda x: (x[0], x[2]))

    serializer = CubeurSearchSerializer(
        [cubeur for _, _, _, cubeur in results[:10]],
        many=True
    )
    return Response(serializer.data)


@api_view(['GET'])
def competition_search(request):
    query = request.query_params.get('q', '').strip()
    if len(query) < 2:
        return Response([])

    query_norm = normalize(query)
    terms = query_norm.split()

    exclude_ids = request.query_params.get("exclude_ids", "")
    exclude_ids = [int(i) for i in exclude_ids.split(",") if i.strip().isdigit()]

    competitions = Competition.objects.all()

    if exclude_ids:
        competitions = competitions.exclude(id__in=exclude_ids)

    results = []

    for competition in competitions:
        full = normalize(competition.name)

        if not all(term in full for term in terms):
            continue

        words = full.split()

        if full.startswith(query_norm):
            category = 0
        elif all(any(word.startswith(term) for word in words) for term in terms):
            category = 1
        else:
            category = 2

        position = min(full.find(term) for term in terms)
        results.append((category, position, full, competition))

    results.sort(key=lambda x: (x[0], x[2]))

    serializer = CompetitionSearchSerializer(
        [competition for _, _, _, competition in results[:10]],
        many=True
    )
    return Response(serializer.data)

################################################################################
#####  GUESSCUBEUR  ############################################################
################################################################################

@api_view(['POST'])
def guess_cubeur(request):
    challenge, error = _get_challenge(request)
    if error:
        return error

    if challenge.cubeur is None:
        return Response({"error": "Aucun défi disponible"}, status=404)

    guessed_id = request.data.get('cubeur_id')

    if guessed_id is None:
        return Response({"error": "cubeur_id requis"}, status=400)

    try:
        guessed = Cubeur.objects.get(id=guessed_id)
    except Cubeur.DoesNotExist:
        return Response({"error": "Cubeur introuvable"}, status=404)

    target = challenge.cubeur
    correct = guessed.id == target.id

    comparison = cubeur_comparison(guessed, target)

    return Response({
        "correct": correct,
        "guessed_name": f"{guessed.first_name} {guessed.last_name}",
        "comparison": comparison,
        "hint": None if correct else build_hint(
            f"{target.first_name} {target.last_name}",
            len(guessed_keys(request, guessed.id) - {target.id}) + client_skipped(request),
            first_at=5,
            every=5,
        ),
    })

def cubeur_comparison(guessed, target):
    """Cases de « Devine le cubeur » (jeu du jour et mode illimité)."""
    return {
        "gender": _compare_categorical(guessed.gender, target.gender),
        "wca_year": _compare_numeric(guessed.wca_year, target.wca_year, threshold=1),
        "competition_count": _compare_numeric(guessed.competition_count, target.competition_count),
        "gold_count": _compare_numeric(guessed.gold_count, target.gold_count),
        "silver_count": _compare_numeric(guessed.silver_count, target.silver_count),
        "bronze_count": _compare_numeric(guessed.bronze_count, target.bronze_count),
        "rankings": compare_ranks(_ranks_of(guessed), _ranks_of(target)),
    }


def _compare_categorical(guessed_value, target_value):
    return {
        "value": guessed_value,
        "status": "correct" if guessed_value == target_value else "wrong",
    }

def _compare_numeric(guessed_value, target_value, threshold=5):
    if guessed_value is None and target_value is None:
        return {"value": None, "status": "correct"}
    if guessed_value is None or target_value is None:
        return {"value": guessed_value, "status": "wrong"}
    if guessed_value == target_value:
        status = "correct"
    elif abs(guessed_value - target_value) <= threshold:
        status = "near"
    else:
        status = "wrong"
    return {
        "value": guessed_value,
        "target": target_value,  # gardé pour les chevrons côté frontend
        "status": status,
    }

ALL_RANKINGS = [
    ('333', 'average'),
    ('222', 'average'),
    ('444', 'average'),
    ('555', 'average'),
    ('666', 'average'),
    ('777', 'average'),
    ('333bf', 'single'),
    ('333fm', 'average'),
    ('333oh', 'average'),
    ('clock', 'average'),
    ('fto', 'average'),
    ('minx', 'average'),
    ('pyram', 'average'),
    ('skewb', 'average'),
    ('sq1', 'average'),
    ('444bf', 'single'),
    ('555bf', 'single'),
    ('333mbf', 'single'),
]

def _ranks_of(cubeur):
    """{(épreuve, single ou average): rang national}. Inscrits d'une compétition : déjà calculés (core/comp_import.py)."""
    if not isinstance(cubeur, Cubeur):
        return cubeur.ranks
    return {
        (r.event.slug, r.result_type): r.national_rank
        for r in CubeurRanking.objects.filter(cubeur=cubeur).select_related('event')
    }


def compare_ranks(guessed_rankings, target_rankings):
    result = {}

    for event_slug, result_type in ALL_RANKINGS:
        key = f"{event_slug}_{result_type}"
        guessed_rank = guessed_rankings.get((event_slug, result_type))
        target_rank  = target_rankings.get((event_slug, result_type))

        if guessed_rank is None and target_rank is None:
            status = "correct"
        elif guessed_rank is None or target_rank is None:
            status = "wrong"
        elif guessed_rank == target_rank:
            status = "correct"
        elif abs(guessed_rank - target_rank) <= 5:
            status = "near"
        else:
            status = "partial"

        result[key] = {
            "value":  guessed_rank,
            "target": target_rank,  # gardé pour les chevrons
            "status": status,
        }
    return result


################################################################################
#####  GUESSCOMPET  ############################################################
################################################################################

@api_view(['POST'])
def guess_compet(request):
    challenge, error = _get_challenge(request)
    if error:
        return error

    if challenge.competition is None:
        return Response({"error": "Aucun défi disponible"}, status=404)

    guessed_id = request.data.get('competition_id')

    if guessed_id is None:
        return Response({"error": "competition_id requis"}, status=400)

    try:
        guessed = Competition.objects.get(id=guessed_id)
    except Competition.DoesNotExist:
        return Response({"error": "Compétition introuvable"}, status=404)

    target = challenge.competition
    correct = guessed.id == target.id

    comparison = competition_comparison(guessed, target)

    return Response({
        "correct": correct,
        "guessed_name": guessed.name,
        "comparison": comparison,
        "hint": None if correct else build_hint(
            target.name,
            len(guessed_keys(request, guessed.id) - {target.id}) + client_skipped(request),
            first_at=5,
            every=5,
        ),
    })

def _known_count(count):
    """Nombre de compétiteurs, ou None s'il n'est pas encore connu (-1 en base)."""
    return count if count > 0 else None


def competition_comparison(guessed, target):
    """Cases de « Devine la compétition » (jeu du jour et mode infini)."""
    return {
        "month": _compare_set_string(guessed.month, target.month),
        "year": _compare_set_string(guessed.year, target.year),
        "participant_count": _compare_numeric(
            _known_count(guessed.participant_count),
            _known_count(target.participant_count),
        ),
        "events": _compare_events(
            [e.slug for e in guessed.events.all()],
            [e.slug for e in target.events.all()],
        ),
        "organizers": _compare_list(
            guessed.organizers,
            target.organizers
        ),
        "delegates": _compare_list(
            guessed.delegates,
            target.delegates
        ),
    }


def _compare_events(guessed_events, target_events):
    guessed_set = set(guessed_events)
    target_set  = set(target_events)
    per_slug = {}
    for slug in target_set | guessed_set:
        g_has = slug in guessed_set
        t_has = slug in target_set
        per_slug[slug] = {
            "value":  g_has,
            "status": g_has == t_has,
        }
    return per_slug

def _compare_set_string(guessed_value, target_value):
    """Compare des strings type 'avril' ou 'avril-mai' / '2023' ou '2022-2023'"""

    guessed_values = guessed_value.split("-")
    target_values = target_value.split("-")

    guessed_set = set(guessed_values)
    target_set = set(target_values)

    if guessed_set == target_set:
        status = "correct"
    elif guessed_set & target_set:
        status = "partial"
    else:
        status = "wrong"

    months = {
        "janvier": 1,
        "février": 2,
        "mars": 3,
        "avril": 4,
        "mai": 5,
        "juin": 6,
        "juillet": 7,
        "août": 8,
        "septembre": 9,
        "octobre": 10,
        "novembre": 11,
        "décembre": 12,
    }

    def get_value(value):
        if value.isdigit():
            return int(value)
        return months.get(value)

    direction = None

    guessed_min = get_value(guessed_values[0])
    target_min = get_value(target_values[0])

    if guessed_min is not None and target_min is not None:
        diff = guessed_min - target_min

        if abs(diff) == 1 and status == "wrong":
            status = "near"

        if diff < 0:
            direction = "up"
        elif diff > 0:
            direction = "down"

    def format_display_value(value):
        abbreviations = {
            "janvier": "jan",
            "février": "févr",
            "mars": "mars",
            "avril": "avr",
            "mai": "mai",
            "juin": "juin",
            "juillet": "juil",
            "août": "août",
            "septembre": "sept",
            "octobre": "oct",
            "novembre": "nov",
            "décembre": "déc",
        }

        if "-" not in value:
            return value

        return "-".join(
            abbreviations.get(part, part)
            for part in value.split("-")
        )

    return {
        "status": status,
        "direction": direction,
        "value": guessed_value,
        "display_value": format_display_value(guessed_value),
    }

def _compare_list(guessed_list, target_list):
    """Compare deux listes (events, organizers, delegates)"""
    guessed_set = set(guessed_list)
    target_set = set(target_list)
    if guessed_set == target_set:
        status = "correct"
    elif guessed_set & target_set:
        status = "partial"
    else:
        status = "wrong"
    return {"status": status, "value": guessed_list}

################################################################################
#####  GUESSRANKING  ###########################################################
################################################################################

@api_view(['POST'])
def guess_ranking(request):
    challenge, error = _get_challenge(request)
    if error:
        return error

    if challenge.ranking_cubeur is None:
        return Response({"error": "Aucun défi disponible"}, status=404)

    return _guess_ranking_single(request, challenge)


def _ranking_answer(challenge):
    """
    Renvoie (rang, score, nb d'ex æquo) de la bonne réponse.
    Figés à la génération ; à défaut (anciens défis), classement actuel.
    """
    rankings = CubeurRanking.objects.filter(
        event=challenge.ranking_event,
        result_type=challenge.ranking_result_type,
    )

    if challenge.ranking_answer_rank is not None:
        rank, score = challenge.ranking_answer_rank, challenge.ranking_answer_score
        tie_count = challenge.ranking_answer_tie_count
    else:
        ranking = rankings.get(cubeur=challenge.ranking_cubeur)
        rank, score, tie_count = ranking.national_rank, ranking.score, None

    if not tie_count:
        tie_count = rankings.filter(national_rank=rank).count()

    return rank, score, max(1, tie_count)


def ranking_distance(guessed_rank, target_rank, tie_count):
    """
    Écart entre le rang proposé et la bonne réponse.
    Un groupe de N ex æquo classés R occupe les places R à R+N-1 :
    viser n'importe laquelle de ces places donne un écart de 0,
    sinon on mesure la distance jusqu'au bord le plus proche du groupe.
    """
    low = target_rank
    high = target_rank + tie_count - 1
    if guessed_rank < low:
        return low - guessed_rank
    if guessed_rank > high:
        return guessed_rank - high
    return 0


def _guess_ranking_single(request, challenge):
    """
    Nouveau mode (maj de décembre) : un seul guess, score = écart (cf. ranking_distance).
    Pas d'archive pour ce jeu (le classement national évolue en permanence).
    """
    if challenge.date != paris_today():
        return Response({"error": "Ce jeu n'est pas disponible pour les anciens défis."}, status=403)

    if _already_scored(request, "ranking", challenge.date):
        return Response({"error": "Tu as déjà joué au classement aujourd'hui."}, status=409)

    try:
        guessed_rank = int(request.data.get("rank"))
    except (TypeError, ValueError):
        return Response({"error": "rank doit être un entier"}, status=400)

    if not (1 <= guessed_rank <= 100):
        return Response({"error": "rank doit être entre 1 et 100"}, status=400)

    target_rank, target_score, tie_count = _ranking_answer(challenge)
    distance = ranking_distance(guessed_rank, target_rank, tie_count)

    # Toutes les personnes entre le guess et la bonne réponse (bornes incluses).
    # Le groupe visé est celui du rang occupé <= guess (ex : 13 -> les 12e ex æquo).
    guessed_block = _get_persons_at_rank(
        challenge.ranking_event,
        challenge.ranking_result_type,
        guessed_rank,
    )
    guessed_block_rank = guessed_block["resolved_rank"] or guessed_rank

    rank_min = min(target_rank, guessed_block_rank)
    rank_max = max(target_rank, guessed_rank)

    persons = [
        {
            "id": r.cubeur.id,
            "name": f"{r.cubeur.first_name} {r.cubeur.last_name}",
            "score": r.score,
            "rank": r.national_rank,
            "is_answer_group": r.national_rank == target_rank,
            "is_answer": r.cubeur_id == challenge.ranking_cubeur_id,
        }
        for r in CubeurRanking.objects.filter(
            event=challenge.ranking_event,
            result_type=challenge.ranking_result_type,
            national_rank__gte=rank_min,
            national_rank__lte=rank_max,
        ).select_related("cubeur").order_by("national_rank", "cubeur__last_name")
    ]

    return Response({
        "guessed_rank": guessed_rank,
        "rank": target_rank,
        "score": target_score,
        "tie_count": tie_count,
        "distance": distance,
        "persons": persons,
    })


def _get_persons_at_rank(event, result_type, guessed_rank):
    rank = guessed_rank

    while rank >= 1:
        rankings = CubeurRanking.objects.filter(
            event=event,
            result_type=result_type,
            national_rank=rank,
        ).select_related('cubeur')

        if rankings.exists():
            return {
                "persons": [
                    {
                        "id": r.cubeur.id,
                        "name": f"{r.cubeur.first_name} {r.cubeur.last_name}",
                        "score": r.score,
                        "rank": r.national_rank,
                    }
                    for r in rankings
                ],
                "resolved_rank": rank,
            }

        rank -= 1

    return {
        "persons": [],
        "resolved_rank": None,
    }

################################################################################
#####  GUESSPODIUM  ############################################################
################################################################################

@api_view(['POST'])
def guess_podium(request):
    challenge, error = _get_challenge(request)
    if error:
        return error
    if challenge.podium_competition is None:
        return Response({"error": "Aucun défi disponible"}, status=404)

    guessed_id = request.data.get('cubeur_id')
    if guessed_id is None:
        return Response({"error": "cubeur_id requis"}, status=400)

    try:
        guessed = Cubeur.objects.get(id=guessed_id)
    except Cubeur.DoesNotExist:
        return Response({"error": "Cubeur introuvable"}, status=404)

    result = ChampionshipResult.objects.filter(
        competition=challenge.podium_competition,
        event=challenge.podium_event,
        cubeur=guessed,
    ).first()

    # Podium = toutes les personnes classées 3e ou mieux (ex æquo compris)
    entries = get_podium_entries(challenge)
    slot = next((i for i, e in enumerate(entries) if e.cubeur_id == guessed.id), None)
    correct = slot is not None

    # nombre d'essais qui n'ont touché aucune ligne du podium
    podium_ids = {e.cubeur_id for e in entries}
    wrong_count = len(guessed_keys(request, guessed.id) - podium_ids) + client_skipped(request)

    # un indice par ligne du podium (même ordre que podium_positions)
    hints = [
        build_hint(f"{e.cubeur.first_name} {e.cubeur.last_name}", wrong_count, first_at=5, every=5)
        for e in entries
    ]

    if result is None:
        return Response({
            "correct": False,
            "in_final": False,
            "name": f"{guessed.first_name} {guessed.last_name}",
            "hints": hints,
        })

    score, score_type = podium_display_score(result, get_podium_ranked_by(challenge))

    return Response({
        "correct": correct,
        "in_final": True,
        "name": f"{guessed.first_name} {guessed.last_name}",
        "position": result.position,
        "slot": slot,
        "score": score,
        "score_type": score_type,
        "hints": hints,
    })

################################################################################
#####  GUESSLOCATION  ##########################################################
################################################################################

@api_view(['POST'])
def guess_location(request):
    challenge, error = _get_challenge(request)
    if error:
        return error
    if challenge.location_competition is None:
        return Response({"error": "Aucun défi disponible"}, status=404)

    try:
        guessed_lat = float(request.data.get('latitude'))
        guessed_lng = float(request.data.get('longitude'))
    except (TypeError, ValueError):
        return Response({"error": "latitude et longitude requis"}, status=400)

    target = challenge.location_competition
    distance_m = _haversine(guessed_lat, guessed_lng, target.latitude, target.longitude)
    score = _location_score(distance_m)

    return Response({
        "distance_m": round(distance_m, 1),
        "score": score,
        "correct_location": {
            "latitude": target.latitude,
            "longitude": target.longitude,
            "name": target.name,
        },
    })


def _haversine(lat1, lon1, lat2, lon2):
    """Distance en m entre deux points GPS"""
    R = 6371000
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


def _location_score(distance_m, max_score=5000, scale=100000):
    if distance_m <= 15:
        return max_score

    adjusted_distance = distance_m - 15

    return round(
        max_score * math.exp(-adjusted_distance / scale)
    )

@api_view(['GET'])
@authentication_classes([CubdleJWTAuthentication])
@permission_classes([AllowAny])
def location_guesses(request):
    challenge, error = _get_challenge(request)
    if error:
        return error
    if challenge.location_competition is None:
        return Response({"error": "Aucun défi disponible"}, status=404)

    progresses = DailyProgress.objects.filter(
        date=challenge.date,
        location_done=True,
    ).exclude(
        location_guess={},
    )

    if getattr(request.user, "is_authenticated", False):
        progresses = progresses.exclude(user=request.user)

    progresses = progresses.select_related('user')

    guesses = [
        {
            "pseudo": p.user.pseudo,
            "badges": name_badges(p.user),
            "latitude": p.location_guess["latitude"],
            "longitude": p.location_guess["longitude"],
        }
        for p in progresses
        if p.location_guess.get("latitude") is not None and p.location_guess.get("longitude") is not None
    ]

    return Response(guesses)


################################################################################
#####  DEVINE LE NR  ###########################################################
################################################################################

def _nr_holders():
    """Toutes les personnes ayant détenu au moins un NR : {wca_id: nom}."""
    holders = {}
    for wca_id, name in NationalRecord.objects.order_by("date").values_list("wca_id", "name"):
        holders[wca_id] = name  # le plus récent l'emporte (nom actuel)
    return holders


def _nr_accepted_ids(record):
    """
    WCA IDs acceptés comme bonne réponse : la personne du record, plus toute
    personne ayant établi exactement le même record (même valeur, même compétition).
    """
    return set(
        NationalRecord.objects.filter(
            event_id=record.event_id,
            record_type=record.record_type,
            value=record.value,
            competition_id=record.competition_id,
        ).values_list("wca_id", flat=True)
    )


@api_view(['GET'])
def nr_search(request):
    if not is_launched():
        return Response([])

    query = request.query_params.get("q", "").strip()
    if len(query) < 2:
        return Response([])

    query_norm = normalize(query)
    terms = query_norm.split()
    exclude = {i.strip() for i in request.query_params.get("exclude_ids", "").split(",") if i.strip()}

    results = []
    for wca_id, name in _nr_holders().items():
        if wca_id in exclude:
            continue
        full = normalize(name)
        if not all(term in full for term in terms):
            continue
        words = full.split()
        if full.startswith(query_norm):
            category = 0
        elif all(any(word.startswith(term) for word in words) for term in terms):
            category = 1
        else:
            category = 2
        results.append((category, full, wca_id, name))

    results.sort()
    return Response([{"wca_id": wca_id, "name": name} for _, _, wca_id, name in results[:10]])


@api_view(['POST'])
def guess_nr(request):
    if not is_launched():
        return Response({"error": "Ce jeu n'est pas encore disponible."}, status=404)

    challenge, error = _get_challenge(request)
    if error:
        return error

    record = challenge.nr_record
    if record is None:
        return Response({"error": "Aucun défi disponible"}, status=404)

    if _already_scored(request, "nr", challenge.date):
        return Response({"error": "Tu as déjà trouvé ce NR."}, status=409)

    wca_id = str(request.data.get("wca_id", "")).strip().upper()
    holders = _nr_holders()
    if wca_id not in holders:
        return Response({"error": "Personne inconnue"}, status=400)

    if wca_id in guessed_keys(request, key="wca_id"):
        return Response({"error": "Déjà proposé"}, status=400)

    accepted = _nr_accepted_ids(record)
    correct = wca_id in accepted

    mistakes = len(guessed_keys(request, wca_id, key="wca_id") - accepted) + client_skipped(request)

    response = {
        "correct": correct,
        "wca_id": wca_id,
        "guessed_name": holders[wca_id],
        "hint": None if correct else build_hint(record.name, mistakes, first_at=5, every=5),
    }

    if correct:
        response["answer"] = {
            "wca_id": record.wca_id,
            "name": record.name,
            "competition_id": record.competition_id,
            "competition_name": record.competition_name,
            "record_tag": record.record_tag,
        }

    return Response(response)


@api_view(["POST"])
def hint_after_skip(request, game):
    """
    « Passer à l'indice » : renvoie l'indice correspondant aux erreurs déjà faites
    + celles ajoutées volontairement (`skipped`), sans faire d'essai.
    Body : previous_ids (essais déjà faits), skipped, date éventuelle.
    """
    if not is_launched():
        return Response({"error": "Pas encore disponible."}, status=404)

    challenge, error = _get_challenge(request)
    if error:
        return error
    skipped = client_skipped(request)

    if game in ("cubeur", "compet"):
        target = challenge.cubeur if game == "cubeur" else challenge.competition
        if target is None:
            return Response({"error": "Aucun défi disponible"}, status=404)
        name = f"{target.first_name} {target.last_name}" if game == "cubeur" else target.name
        mistakes = len(guessed_keys(request) - {target.id}) + skipped
        return Response({"hint": build_hint(name, mistakes, first_at=5, every=5), "mistakes": mistakes})

    if game == "podium":
        if challenge.podium_competition is None:
            return Response({"error": "Aucun défi disponible"}, status=404)
        entries = get_podium_entries(challenge)
        podium_ids = {e.cubeur_id for e in entries}
        mistakes = len(guessed_keys(request) - podium_ids) + skipped
        hints = [
            build_hint(f"{e.cubeur.first_name} {e.cubeur.last_name}", mistakes, first_at=5, every=5)
            for e in entries
        ]
        return Response({"hints": hints, "mistakes": mistakes})

    if game == "nr":
        record = challenge.nr_record
        if record is None:
            return Response({"error": "Aucun défi disponible"}, status=404)
        accepted = _nr_accepted_ids(record)
        mistakes = len(guessed_keys(request, key="wca_id") - accepted) + skipped
        return Response({"hint": build_hint(record.name, mistakes, first_at=5, every=5), "mistakes": mistakes})

    return Response({"error": "Jeu inconnu"}, status=404)


################################################################################
#####  PROGRESS  ###############################################################
################################################################################

DONE_FIELDS = [
    "cubeur_done",
    "compet_done",
    "ranking_done",
    "podium_done",
    "location_done",
    "nr_done",
]


def get_daily_progress(user, day):
    return DailyProgress.objects.get_or_create(
        user=user,
        date=day,
    )[0]


def _is_logged(request):
    return getattr(request.user, "is_authenticated", False)


def serialize_progress(progress):
    """
    État renvoyé au navigateur. « Terminé » vient uniquement des Score du jour
    (`<jeu>_done`), et `<jeu>_done_late` indique une partie rattrapée en archive.
    Les colonnes *_done de DailyProgress ne servent plus qu'à déclencher
    ensure_scores (le navigateur dit « terminé », le serveur crée le Score).
    """
    scored = dict(
        Score.objects.filter(user_id=progress.user_id, date=progress.date)
        .values_list("game__slug", "is_late")
    )
    data = {
        "date": str(progress.date),

        "cubeur_guesses": progress.cubeur_guesses,
        "compet_guesses": progress.compet_guesses,
        "ranking_guesses": progress.ranking_guesses,
        "podium_guesses": progress.podium_guesses,
        "location_guess": progress.location_guess,
        "nr_guesses": progress.nr_guesses,

        # Plus utilisés par le front (indices recalculés) : gardés le temps que
        # les onglets ouverts avec l'ancienne version se mettent à jour.
        "cubeur_latest_hint": progress.cubeur_latest_hint,
        "compet_latest_hint": progress.compet_latest_hint,
        "podium_latest_hint": progress.podium_latest_hint,
        "nr_latest_hint": progress.nr_latest_hint,

        "skips": progress.skips or {},
    }
    for field in DONE_FIELDS:
        slug = field[: -len("_done")]
        data[field] = slug in scored
        data[f"{field}_late"] = bool(scored.get(slug, False))
    return data


def _merge_and_save(request, day, data):
    """
    LA synchro : fusionne l'état envoyé par le navigateur avec la base (union,
    rien ne recule), crée les Score des jeux terminés, renvoie l'état complet.
    """
    get_daily_progress(request.user, day)
    with transaction.atomic():
        # Verrou de ligne : deux envois simultanés ne s'écrasent pas
        progress = DailyProgress.objects.select_for_update().get(user=request.user, date=day)
        merge_progress(progress, data, single_ranking=is_launched())
        progress.save()
        # Score déjà là ou podium complet => terminé
        reconcile_done(progress)
        # Jeu terminé => son Score, même si l'envoi du score s'est perdu en route
        repaired = ensure_scores(progress)
    if repaired:
        badges.refresh(request.user)
    return Response(serialize_progress(progress))


@api_view(["GET", "POST"])
def daily_progress(request):
    if not _is_logged(request):
        return Response(status=401)

    try:
        day = resolve_challenge_date(request)
    except ChallengeDateError as e:
        return Response({"error": str(e)}, status=403)

    if request.method == "POST":
        return _merge_and_save(request, day, request.data)

    progress = get_daily_progress(request.user, day)
    reconcile_done(progress)
    if ensure_scores(progress):
        badges.refresh(request.user)
    return Response(serialize_progress(progress))


@api_view(["POST"])
def sync_daily_progress(request):
    """
    Ancienne route de synchro à la connexion ({"local_progress": {...}}).
    Désormais simple alias de POST /progress/, pour les onglets encore ouverts
    avec l'ancien front. À supprimer une fois tout le monde à jour.
    """
    if not _is_logged(request):
        return Response(status=401)

    try:
        day = resolve_challenge_date(request)
    except ChallengeDateError as e:
        return Response({"error": str(e)}, status=403)

    return _merge_and_save(request, day, request.data.get("local_progress") or {})


# SCORE_GRACE et les règles de retard : voir core/score_repair.py (score_timing)


@api_view(["POST"])
def submit_score(request):
    if not _is_logged(request):
        return Response(status=401)

    game_slug = request.data.get("game")  # "cubeur", "compet", "ranking", "podium", "location"
    score_value = request.data.get("score")

    if game_slug is None or score_value is None:
        return Response({"error": "game et score sont requis."}, status=400)

    try:
        score_value = int(score_value)
    except (TypeError, ValueError):
        return Response({"error": "score doit être un entier."}, status=400)

    try:
        game = Game.objects.get(slug=game_slug)
    except Game.DoesNotExist:
        return Response({"error": "Jeu introuvable."}, status=404)

    day = parse_date(request.data.get("date")) or paris_today()
    accepted, is_late = score_timing(day)

    if not accepted:
        return Response({"error": "Ce défi n'est pas accessible."}, status=403)

    if game_slug == "ranking" and is_late:
        return Response({"error": "Pas d'ancien défi pour le classement."}, status=403)

    # Le premier score enregistré pour un (joueur, jeu, jour) fait foi.
    score, created = Score.objects.get_or_create(
        user=request.user,
        game=game,
        date=day,
        defaults={"score": score_value, "is_late": is_late},
    )

    # Même si le score existait déjà : la progression a pu l'enregistrer juste avant (ensure_scores)
    badges.refresh(request.user)
    new_badges = badges.new_badges(request.user)

    if not created:
        return Response({
            "message": "Score déjà enregistré pour ce jour.",
            "score": score.score,
            "new_badges": new_badges,
        })

    return Response({"score": score.score, "is_late": score.is_late, "new_badges": new_badges}, status=201)


# GAME_SORT_ORDER : voir core/leaderboards.py


def _current_user_id(request):
    return request.user.id if getattr(request.user, "is_authenticated", False) else None


@api_view(["GET"])
def daily_leaderboard(request):
    """
    ?game=<slug>&date=YYYY-MM-DD&include_late=1
    Chaque ligne "dans les temps" porte son rang et ses points (cf. core/leaderboards.py).
    Les parties jouées en décalé (archives) ne sont renvoyées que si include_late=1 :
    intercalées selon leur score, marquées is_late=True, sans rang ni points.
    """
    game_slug = request.GET.get("game")

    if game_slug not in GAME_SORT_ORDER:
        return Response({"error": "Jeu invalide."}, status=400)

    try:
        game = Game.objects.get(slug=game_slug)
    except Game.DoesNotExist:
        return Response({"error": "Jeu introuvable."}, status=404)

    day = parse_date(request.GET.get("date")) or paris_today()
    if day > paris_today():
        return Response({"error": "Pas encore de classement pour ce jour."}, status=403)
    if day < ARCHIVE_START:
        return Response({"error": "Pas de classement avant le lancement de Cubdle."}, status=403)

    include_late = request.GET.get("include_late") in ("1", "true")
    order = "score" if GAME_SORT_ORDER[game_slug] == "asc" else "-score"
    me = _current_user_id(request)

    scores = Score.objects.filter(game=game, date=day).select_related("user")
    if not include_late:
        scores = scores.filter(is_late=False)
    scores = list(scores.order_by(order, "is_late", "played_at"))

    ranked = game_points(
        [(s.id, effective_score(game_slug, s.score)) for s in scores if not s.is_late],
        GAME_SORT_ORDER[game_slug],
    )

    crowned = crowned_user_ids(paris_today())  # couronne "fixe" : le tenant actuel, quelle que soit la date consultée

    return Response([
        {
            **player_card(s.user),
            "score": s.score,
            "is_late": s.is_late,
            "crowned": s.user_id in crowned,
            "rank": ranked[s.id][0] if s.id in ranked else None,
            "points": ranked[s.id][1] if s.id in ranked else None,
            "is_me": s.user_id == me,
        }
        for s in scores
    ])


@api_view(["GET"])
def progress_streak(request):
    """Série 🔥 du joueur connecté : {current, best, today_done}."""
    if not _is_logged(request):
        return Response(status=401)
    return Response(streak_for_user(request.user))


@api_view(["GET"])
def progress_summary(request):
    """
    Calendrier des archives : pour le joueur connecté, les jeux terminés
    par date (depuis ARCHIVE_START). {"2026-11-13": ["cubeur", "nr"], ...}
    """
    if not _is_logged(request):
        return Response(status=401)

    games = ["cubeur", "compet", "ranking", "podium", "nr", "location"]
    # « Terminé » = un Score existe (seule référence)
    summary = {}
    scores = Score.objects.filter(user=request.user, date__gte=ARCHIVE_START).values_list("date", "game__slug")
    for day, slug in scores:
        if slug in games:
            summary.setdefault(str(day), set()).add(slug)
    return Response({day: sorted(slugs, key=games.index) for day, slugs in summary.items()})


@api_view(["GET"])
def general_leaderboard_view(request):
    """
    ?period=day|week|month&date=YYYY-MM-DD[&game=<slug>] : somme des points
    (tous les jeux, ou un seul jeu si `game` est donné). Cf. core/leaderboards.py.
    """
    period = request.GET.get("period", "day")
    if period not in ("day", "week", "month"):
        return Response({"error": "Période invalide."}, status=400)

    game = request.GET.get("game") or None
    if game is not None and game not in GAME_SORT_ORDER:
        return Response({"error": "Jeu invalide."}, status=400)

    day = parse_date(request.GET.get("date")) or paris_today()
    if day > paris_today():
        return Response({"error": "Pas encore de classement pour ce jour."}, status=403)
    if day < ARCHIVE_START:
        return Response({"error": "Pas de classement avant le lancement de Cubdle."}, status=403)

    data = general_leaderboard(period, day, game)
    me = _current_user_id(request)
    crowned = crowned_user_ids(paris_today())  # couronne "fixe" : le tenant actuel, quelle que soit la date consultée
    for row in data["rows"]:
        row["is_me"] = row["user_id"] == me
        row["crowned"] = row["user_id"] in crowned
    return Response(data)
