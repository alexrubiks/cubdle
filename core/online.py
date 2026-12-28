"""
Jeu en ligne — salons (règles et état, sans HTTP : voir core/online_views.py).

On entre à plusieurs avec le même code : le premier crée le salon, les autres le rejoignent.
Deux modes : Coopération (tous ensemble) et Versus (chacun pour soi).

Pas de connexion permanente : chaque navigateur demande l'état du salon à intervalle régulier.
Un joueur qui ne demande plus rien est « déconnecté » (il ne bloque plus les autres), puis perd sa
place. Tout ce qui dépend du temps (décompte, joueurs partis, chronos) est donc recalculé à chaque demande.

Les parties elles-mêmes : core/online_coop.py et core/online_versus.py.
"""
import re
from datetime import timedelta

from django.db import IntegrityError, transaction
from django.utils import timezone

from core import online_bots, online_coop, online_versus
from core.endless import RULES
from core.models import Competition, Cubeur, OnlineMember, OnlineRoom
from core.online_base import OnlineError

MAX_PLAYERS = 10
MIN_PLAYERS = 2
CODE_RE = re.compile(r"^[A-Z0-9]{4,8}$")

DISCONNECTED_AFTER = timedelta(seconds=15)  # ne compte plus pour lancer la partie
REMOVED_AFTER = timedelta(seconds=60)       # perd sa place
SEEN_EVERY = timedelta(seconds=4)           # last_seen n'est pas réécrit à chaque demande
ROOM_KEPT = timedelta(hours=24)             # un salon vide garde ses réglages ce temps-là
COUNTDOWN = timedelta(seconds=3)

GAMES = tuple(RULES)                    # cubeur, compet, podium, nr
STARTER_MODELS = {"cubeur": Cubeur, "compet": Competition}

# Valeurs possibles de chaque réglage (la 1re est celle par défaut, sauf DEFAULTS)
VERSUS_CHOICES = {
    "type": ("race", "battle"),
    "difficulty": ("easy", "normal", "hard", "extreme"),
    "lives": tuple(range(3, 11)),
    "chrono": (5, 10, 15, 20, 25, 30),
    "target": tuple(range(2, 11)),
    "hints": (True, False),
}
DEFAULTS = {
    OnlineRoom.MODE_COOP: {"game": "cubeur"},
    OnlineRoom.MODE_VERSUS: {
        "type": "race", "games": list(GAMES), "difficulty": "normal",
        "lives": 5, "chrono": 20, "target": 3, "hints": True,
    },
}


################################################################################
#####  RÉGLAGES  ###############################################################
################################################################################

def clean_settings(mode, changes, code=None):
    """Garde les réglages connus et valides de `changes` ; les autres sont ignorés."""
    if not isinstance(changes, dict):
        return {}
    if code == online_bots.TEST_CODE and changes.get("bots") in online_bots.LEVELS:
        others = {key: value for key, value in changes.items() if key != "bots"}
        return {"bots": changes["bots"], **clean_settings(mode, others)}
    if mode == OnlineRoom.MODE_COOP:
        return {"game": changes["game"]} if changes.get("game") in GAMES else {}

    clean = {}
    for key, choices in VERSUS_CHOICES.items():
        value = changes.get(key)
        # type() : en Python, True == 1
        if any(type(value) is type(choice) and value == choice for choice in choices):
            clean[key] = value
    games = changes.get("games")
    if isinstance(games, list):
        kept = [g for g in GAMES if g in games]
        if kept:
            clean["games"] = kept
    return clean


def starters_needed(room):
    """Jeux du salon qui demandent un starter à chacun (en Coopération, il est voté en jeu)."""
    if room.mode != OnlineRoom.MODE_VERSUS:
        return []
    return [g for g in STARTER_MODELS if g in room.settings["games"]]


def starters_missing(room, member):
    return [g for g in starters_needed(room) if not member.starters.get(g)]


################################################################################
#####  JOUEURS  ################################################################
################################################################################

def is_connected(member, now):
    return member.last_seen > now - DISCONNECTED_AFTER


def present_ids(members, now):
    return {m.user_id for m in members if is_connected(m, now)}


def _changed(room, now, starting=False):
    """À appeler à chaque changement du salon. Le décompte repart de zéro, sauf s'il vient de démarrer."""
    room.version += 1
    room.active_at = now
    if not starting:
        room.starts_at = None


def _members(room):
    members = list(room.members.select_related("user"))
    if members and online_bots.is_test(room):
        members += online_bots.bots_of(room, MAX_PLAYERS - len(members), timezone.now())
    return members


def _fix_host(room, members, now):
    """Le créateur est parti : la couronne passe au joueur arrivé juste après lui, connecté si possible."""
    if any(m.user_id == room.host_id for m in members):
        return
    heir = next((m for m in members if is_connected(m, now)), members[0] if members else None)
    room.host = heir.user if heir else None


def _unready(room):
    room.members.update(ready=False)


def _all_ready(room, members, now):
    present = [m for m in members if is_connected(m, now)]
    return len(present) >= MIN_PLAYERS and all(m.ready and not starters_missing(room, m) for m in present)


def _start(room, members, now):
    if room.mode == OnlineRoom.MODE_COOP:
        online_coop.start(room)
    else:
        online_versus.start(room, [m for m in members if is_connected(m, now)], now)
    room.playing = True
    room.on_result = False
    _unready(room)
    _changed(room, now)


def _tick_game(room, members, now):
    present = present_ids(members, now)
    if room.mode == OnlineRoom.MODE_COOP:
        changed = online_coop.tick(room, present, now)
    else:
        changed = online_versus.tick(room, {m.user_id for m in members}, present, now)
    room.on_result = not room.playing
    return changed


def refresh(room, now=None):
    """
    Tout ce qui dépend du temps : joueurs partis, couronne, décompte, chronos. Salon verrouillé par
    l'appelant. Renvoie les joueurs du salon.
    """
    now = now or timezone.now()
    members = _members(room)
    gone = [m for m in members if m.last_seen <= now - REMOVED_AFTER]
    if gone:
        OnlineMember.objects.filter(pk__in=[m.pk for m in gone]).delete()
        members = _members(room)
        _changed(room, now)
    host_before = room.host_id
    _fix_host(room, members, now)
    if room.host_id != host_before:
        _changed(room, now)

    if room.playing:
        if _tick_game(room, members, now):
            _changed(room, now)
        room.on_result = room.on_result and bool(members)
    else:
        all_ready = _all_ready(room, members, now)
        if all_ready and room.starts_at is None:
            room.starts_at = now + COUNTDOWN
            _changed(room, now, starting=True)
        elif not all_ready and room.starts_at is not None:
            _changed(room, now)
        elif all_ready and now >= room.starts_at:
            try:
                with transaction.atomic():
                    _start(room, members, now)
            except OnlineError:  # rien à faire deviner : personne n'est prêt, le décompte s'arrête
                room.playing = False
                _unready(room)
                _changed(room, now)
    room.save()
    return _members(room)


def needs_refresh(room, members, now):
    """Vrai si `refresh` changerait quelque chose : évite de verrouiller le salon à chaque demande."""
    if any(m.last_seen <= now - REMOVED_AFTER for m in members):
        return True
    if not any(m.user_id == room.host_id for m in members):
        return True
    if room.playing:
        present = present_ids(members, now)
        if room.mode == OnlineRoom.MODE_COOP:
            # Sans joueur déconnecté, les votes sont tranchés tout de suite par `act`
            waiting = len(present) < len(members) or online_bots.is_test(room)
            return waiting and online_coop.needs_tick(room, present, now)
        return online_versus.needs_tick(room, {m.user_id for m in members}, present, now)
    all_ready = _all_ready(room, members, now)
    return all_ready != (room.starts_at is not None) or (all_ready and now >= room.starts_at)


################################################################################
#####  ENTRER ET SORTIR  #######################################################
################################################################################

def normalize_code(code):
    code = str(code or "").strip().upper()
    if not CODE_RE.match(code):
        raise OnlineError("Le code doit faire entre 4 et 8 lettres ou chiffres.")
    return code


def locked_room(code):
    """Salon verrouillé jusqu'à la fin de la transaction."""
    return OnlineRoom.objects.select_for_update().filter(code=code).first()


def _create_room(code, mode, settings, user, now):
    try:
        with transaction.atomic():
            return OnlineRoom.objects.create(
                code=code, mode=mode, host=user, active_at=now,
                settings={**DEFAULTS[mode], **clean_settings(mode, settings, code)},
            )
    except IntegrityError:  # deux joueurs créent le même salon au même instant : le 2e le rejoint
        return locked_room(code)


def _base_starters(user):
    """Guess de base du profil, proposés d'office comme starters."""
    ids = {"cubeur": user.base_cubeur_id, "compet": user.base_competition_id}
    return {game: pk for game, pk in ids.items() if pk}


@transaction.atomic
def join(user, code, mode=None, settings=None, back=False):
    """
    Entre dans le salon `code`, créé s'il n'existe pas. Sans `mode` (lien partagé), il doit exister.
    Une partie de Coopération en cours reprend là où elle en était.
    `back` : retour automatique d'un navigateur (refusé si le joueur a été viré).
    """
    now = timezone.now()
    code = normalize_code(code)
    if mode not in DEFAULTS:
        mode = None

    room = locked_room(code)
    if room and mode and online_bots.is_test(room) and not room.members.exists():
        room.team_runs.all().delete()  # mode test : on repart de zéro à chaque fois
        room.delete()
        room = None
    if room and room.active_at < now - ROOM_KEPT and not any(
        is_connected(m, now) for m in room.members.all()
    ):
        room.delete()
        room = None
    if room is None:
        if mode is None:
            raise OnlineError("Ce salon n'existe plus.", 404, "missing")
        room = _create_room(code, mode, settings, user, now)

    if back and user.id in room.kicked:
        raise OnlineError("Le créateur t'a retiré du salon.", 403, "kicked")

    members = refresh(room, now)
    if not members:
        room.on_result = False  # tout le monde était parti : on repart du salon
    # Salon vide : le nouvel arrivant peut le reprendre dans l'autre mode
    if not members and not room.playing and mode and room.mode != mode:
        room.mode = mode
        room.settings = {**DEFAULTS[mode], **clean_settings(mode, settings, code)}

    if not any(m.user_id == user.id for m in members):
        if room.members.count() >= MAX_PLAYERS:  # un joueur simulé laisse sa place
            raise OnlineError(f"Ce salon est complet ({MAX_PLAYERS}/{MAX_PLAYERS}).", 409, "full")
        leave_current(user, now, keep=room)
        OnlineMember.objects.create(
            room=room, user=user, joined_at=now, last_seen=now, starters=_base_starters(user),
        )
        room.kicked = [pk for pk in room.kicked if pk != user.id]
        _changed(room, now)
    else:
        OnlineMember.objects.filter(room=room, user=user).update(last_seen=now)
    refresh(room, now)
    return room


def leave_current(user, now=None, keep=None):
    """Sort le joueur du salon où il est (sauf `keep`)."""
    now = now or timezone.now()
    member = OnlineMember.objects.filter(user=user).first()
    if member is None or (keep and member.room_id == keep.id):
        return
    room = OnlineRoom.objects.select_for_update().get(pk=member.room_id)
    member.delete()
    _changed(room, now)
    refresh(room, now)


################################################################################
#####  ACTIONS DANS LE SALON  ##################################################
################################################################################

def _lobby_only(room):
    if room.playing:
        raise OnlineError("La partie a commencé.", 409, "late")


def _set_ready(room, member, data):
    ready = bool(data.get("ready"))
    if ready and starters_missing(room, member):
        raise OnlineError("Choisis tes starters pour te mettre prêt.")
    member.ready = ready
    member.save(update_fields=["ready"])


def _set_starter(room, member, data):
    game = data.get("game")
    if game not in STARTER_MODELS:
        raise OnlineError("Ce jeu n'a pas de starter.")
    pk = data.get("id")
    starters = {g: i for g, i in member.starters.items() if g != game}
    if pk is None:
        member.ready = False
    else:
        try:
            starters[game] = STARTER_MODELS[game].objects.only("id").get(pk=int(pk)).id
        except (TypeError, ValueError, STARTER_MODELS[game].DoesNotExist):
            raise OnlineError("Starter inconnu.") from None
    member.starters = starters
    member.save(update_fields=["starters", "ready"])


def _host_only(room, member):
    if room.host_id != member.user_id:
        raise OnlineError("Seul le créateur du salon peut faire ça.", 403)


def _set_settings(room, member, data):
    _host_only(room, member)
    changes = clean_settings(room.mode, data.get("settings"), room.code)
    if not changes:
        raise OnlineError("Réglage inconnu.")
    room.settings = {**room.settings, **changes}
    _unready(room)  # personne ne démarre avec des réglages qu'il n'a pas vus


def _rematch(room, member, data):
    """Écran de fin : le créateur relance une partie, tous les joueurs connectés sont prêts d'office."""
    _host_only(room, member)
    members = _members(room)
    present = [m for m in members if is_connected(m, timezone.now())]
    if len(present) < MIN_PLAYERS:
        raise OnlineError(f"Il faut être au moins {MIN_PLAYERS} pour jouer.")
    ready = [m.pk for m in present if not starters_missing(room, m)]
    room.members.filter(pk__in=ready).update(ready=True)
    if len(ready) < len(present):  # arrivé en cours de partie, sans starter : il le choisit dans le salon
        room.on_result = False


def _back_to_lobby(room, member, data):
    """Écran de fin : le créateur ramène tout le monde au salon."""
    _host_only(room, member)
    room.on_result = False


def _kick(room, member, data):
    _host_only(room, member)
    if online_bots.is_test(room) and data.get("user_id") in range(-len(online_bots.BOTS), 0):
        room.kicked = [*room.kicked, data["user_id"]]
        return
    target = room.members.filter(user_id=data.get("user_id")).exclude(pk=member.pk).first()
    if target is None:
        raise OnlineError("Ce joueur n'est plus dans le salon.", 404)
    room.kicked = [*room.kicked, target.user_id]
    target.delete()


def _set_team_name(room, member, data):
    """Nom de l'équipe formée par les joueurs du salon : n'importe lequel d'entre eux peut le changer."""
    if online_bots.is_test(room):
        raise OnlineError("Pas de nom d'équipe en mode test.")
    ids = list(room.members.values_list("user_id", flat=True))
    if room.mode != OnlineRoom.MODE_COOP or len(ids) < MIN_PLAYERS:
        raise OnlineError("Il faut être au moins 2 pour faire une équipe.")
    online_coop.rename(online_coop.team_of(ids), data.get("name"))


ACTIONS = {
    "ready": _set_ready, "starter": _set_starter, "settings": _set_settings, "kick": _kick,
    "team": _set_team_name, "rematch": _rematch, "lobby": _back_to_lobby,
}
GAME_ACTIONS = {OnlineRoom.MODE_COOP: ("propose", "vote"), OnlineRoom.MODE_VERSUS: ("guess", "skip")}


def _play(room, user, action, data, now):
    if not room.playing:
        raise OnlineError("La partie est terminée.", 409, "late")
    members = _members(room)
    _tick_game(room, members, now)  # la manche est peut-être finie depuis la dernière demande
    present = present_ids(members, now)
    if room.mode == OnlineRoom.MODE_COOP:
        online_coop.act(room, user, action, data, present)
    else:
        online_versus.act(room, user, action, data, now)
    room.on_result = not room.playing


@transaction.atomic
def act(user, code, action, data):
    now = timezone.now()
    room = locked_room(normalize_code(code))
    member = room and room.members.filter(user=user).select_related("user").first()
    if not member:
        raise OnlineError("Tu n'es plus dans ce salon.", 404, "out")
    member.last_seen = now
    member.save(update_fields=["last_seen"])
    if action in GAME_ACTIONS[room.mode]:
        _play(room, user, action, data, now)
    elif action in ACTIONS:
        _lobby_only(room)
        ACTIONS[action](room, member, data)
    else:
        raise OnlineError("Action inconnue.")
    _changed(room, now)
    refresh(room, now)
    return room


def seen(user, code):
    """Demande d'état d'un navigateur : (salon, joueurs). Note que le joueur est là."""
    now = timezone.now()
    room = OnlineRoom.objects.select_related("host").filter(code=normalize_code(code)).first()
    members = _members(room) if room else []
    me = next((m for m in members if m.user_id == user.id), None)
    if me is None:
        kicked = bool(room) and user.id in room.kicked
        raise OnlineError(
            "Le créateur t'a retiré du salon." if kicked else "Tu n'es plus dans ce salon.",
            403 if kicked else 404, "kicked" if kicked else "out",
        )
    if me.last_seen <= now - SEEN_EVERY:
        me.last_seen = now
        OnlineMember.objects.filter(pk=me.pk).update(last_seen=now)
    if needs_refresh(room, members, now):
        with transaction.atomic():
            room = locked_room(room.code)
            members = refresh(room, now)
    return room, members
