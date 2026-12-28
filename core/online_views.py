"""
Jeu en ligne — API. Avant l'ouverture (ONLINE_LAUNCH_DATE, core/dates.py), seulement pour les admins et
les bêta-testeurs (CUBDLE_BETA_WCA_IDS) : pour les autres, ces adresses n'existent pas (404).

POST online/join/            {code, mode?, settings?, back?} entre dans un salon (créé si besoin)
GET  online/rooms/<code>/    ?v= état du salon ; {"unchanged": true} si `v` est toujours à jour
POST online/rooms/<code>/    {action, ...} cf. core.online.ACTIONS
GET  online/status/          ouvert à tous ou pas encore
POST online/leave/           sort du salon
GET  online/teams/?game=     classement des équipes de Coopération

`known` (dans l'adresse ou le corps) : historique déjà reçu, cf. core.online_coop.serialize.
"""
from functools import wraps

from django.db import transaction
from django.http import Http404
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from core import online, online_bots, online_coop, online_versus
from core.endless import RULES
from core.admin_api import has_early_access
from core.dates import is_online_launched
from core.models import OnlineRoom
from core.profiles import cube_of


def online_endpoint(view):
    """Avant l'ouverture : introuvable, sauf accès anticipé. Ensuite : il faut être connecté."""
    @wraps(view)
    def wrapper(request, *args, **kwargs):
        if not is_online_launched() and not has_early_access(request.user):
            raise Http404
        if not request.user.is_authenticated:
            return Response({"error": "Connecte-toi pour jouer en ligne."}, status=401)
        try:
            return view(request, *args, **kwargs)
        except online.OnlineError as error:
            return Response({"error": error.message, "reason": error.reason}, status=error.status)
    return wrapper


################################################################################
#####  SÉRIALISATION  ##########################################################
################################################################################

def _tag(room, members, now):
    """Change dès que l'affichage change : version du salon, et qui est connecté."""
    offline = "-".join(str(m.user_id) for m in members if not online.is_connected(m, now))
    return f"{room.pk}.{room.version}.{offline}"


def _starters(room, member):
    """{jeu: {id, name} ou null} pour les jeux du salon qui demandent un starter."""
    result = {}
    for game in online.starters_needed(room):
        item = online.STARTER_MODELS[game].objects.filter(pk=member.starters.get(game)).first()
        if item is None:
            result[game] = None
        else:
            name = f"{item.first_name} {item.last_name}" if game == "cubeur" else item.name
            result[game] = {"id": item.id, "name": name}
    return result


def _game(room, members, user, now, known):
    """Partie en cours, sinon la dernière du salon (écran de fin)."""
    present = online.present_ids(members, now)
    if room.mode == OnlineRoom.MODE_COOP:
        return online_coop.serialize(room, members, user, present, known)
    return online_versus.serialize(room, user, present, now)


def _team_name(room, members):
    if room.mode != OnlineRoom.MODE_COOP or len(members) < online.MIN_PLAYERS or online_bots.is_test(room):
        return None
    team = online_coop.team_of([m.user_id for m in members], create=False)
    return team.name if team else ""


def serialize_room(room, members, user, now=None, known=None):
    now = now or timezone.now()
    me = next(m for m in members if m.user_id == user.id)
    return {
        "v": _tag(room, members, now),
        "code": room.code,
        "mode": room.mode,
        "settings": room.settings,
        "test": online_bots.is_test(room),
        "max_players": online.MAX_PLAYERS,
        "min_players": online.MIN_PLAYERS,
        "is_host": room.host_id == user.id,
        # Temps restant plutôt qu'une heure : l'horloge du téléphone peut être décalée
        "starts_in": max(0, round((room.starts_at - now).total_seconds() * 1000)) if room.starts_at else None,
        "ready": me.ready,
        "playing": room.playing,
        "on_result": room.on_result,
        "game": _game(room, members, user, now, known),
        "team_name": _team_name(room, members),
        "starters": _starters(room, me),
        "players": [
            {
                "user_id": m.user_id,
                "pseudo": m.user.pseudo,
                "avatar": cube_of(m.user),
                "is_me": m.user_id == user.id,
                "is_host": m.user_id == room.host_id,
                "connected": online.is_connected(m, now),
                "ready": m.ready,
                "wins": m.wins,
            }
            for m in members
        ],
    }


def _response(room, request):
    known = request.data.get("known")
    return Response(serialize_room(room, online._members(room), request.user, known=known))


################################################################################
#####  ENDPOINTS  ##############################################################
################################################################################

@api_view(["GET"])
def online_status(request):
    """Le jeu en ligne est-il ouvert à tous ? Permet de repousser l'ouverture sans republier le site."""
    return Response({"open": is_online_launched()})


@api_view(["POST"])
@online_endpoint
def online_join(request):
    data = request.data
    if online.normalize_code(data.get("code")) == online_bots.TEST_CODE and not has_early_access(request.user):
        raise online.OnlineError("Ce code est réservé, prends-en un autre.", 403)
    room = online.join(
        request.user, data.get("code"), data.get("mode"), data.get("settings"), back=bool(data.get("back")),
    )
    return _response(room, request)


@api_view(["GET", "POST"])
@online_endpoint
def online_room(request, code):
    if request.method == "POST":
        return _response(online.act(request.user, code, request.data.get("action"), request.data), request)
    room, members = online.seen(request.user, code)
    now = timezone.now()
    if request.query_params.get("v") == _tag(room, members, now):
        return Response({"unchanged": True})
    return Response(serialize_room(room, members, request.user, now, request.query_params.get("known")))


@api_view(["POST"])
@online_endpoint
def online_leave(request):
    with transaction.atomic():
        online.leave_current(request.user)
    return Response({"left": True})


@api_view(["GET"])
def online_teams(request):
    """Visible sans compte après l'ouverture, comme les autres classements."""
    if not is_online_launched() and not has_early_access(request.user):
        raise Http404
    game = request.query_params.get("game")
    if game not in RULES:
        return Response({"error": "Jeu inconnu."}, status=400)
    return Response(online_coop.leaderboard(game, request.user))
