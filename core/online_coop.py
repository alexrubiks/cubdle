"""
Jeu en ligne — Coopération : le mode infini solo, joué à plusieurs avec des vies communes.

- chacun peut proposer un nom, tout le monde vote ✓ ou ✗ (proposer = ✓) ;
- la réponse part dès que plus de la moitié des joueurs connectés l'ont validée ; elle est refusée
  dès que ce n'est plus possible. Pas de limite de temps ;
- quand une réponse part, les autres propositions en attente sont effacées ;
- équipe = ceux qui ont proposé ou voté au moins une fois (classement : une ligne par équipe).

Les questions, vies, indices et niveaux viennent des moteurs du mode infini (core/endless_*.py).
"""
import re
import unicodedata

from django.db import IntegrityError, transaction

from core import endless, online_bots
from core.dates import is_online_launched, online_launch_start
from core.endless_views import ENGINES, _best_key, serialize_run
from core.models import OnlineTeam, TeamRun, User
from core.online_base import OnlineError, majority, pick, play
from core.profiles import cube_of
from core.pseudo import validate_pseudo

TEAM_NAME_MAX = 24
STATS = ("props", "good", "rejected", "yes", "no", "bad")


################################################################################
#####  PARTIE  #################################################################
################################################################################

def start(room):
    game = room.settings["game"]
    run = TeamRun(room=room, game=game, lives=endless.RULES[game].max_lives)
    if not ENGINES[game].start(run):
        raise OnlineError("Ce jeu n'a rien à faire deviner pour l'instant.", 503)
    run.save()


def last_run(room):
    return room.team_runs.select_related("team").order_by("-id").first()


def _tally(run, proposal, outcome):
    """Compte une proposition tranchée (good, bad ou rejected) pour les rôles de fin."""
    def add(user_id, *names):
        stats = run.stats.setdefault(str(user_id), dict.fromkeys(STATS, 0))
        for name in names:
            stats[name] += 1

    author = proposal["by"]
    add(author, "props", *([outcome] if outcome in ("good", "rejected") else []))
    for user_id in proposal["yes"]:
        add(user_id, *(["yes"] if user_id != author else []), *(["bad"] if outcome == "bad" else []))
    for user_id in proposal["no"]:
        add(user_id, "no")


def _event(run, kind, proposal, **extra):
    run.seq += 1
    run.event = {"id": run.seq, "kind": kind, "by": proposal["by"], "name": proposal["name"], **extra}


def _verdict(proposal, present):
    """yes, no ou None. Seuls les joueurs connectés comptent."""
    need = majority(len(present))
    if len(present & set(proposal["yes"])) >= need:
        return "yes"
    if len(present & set(proposal["no"])) > len(present) - need:
        return "no"
    return None


def unsettled(run, present):
    """Une proposition peut être tranchée (ex. : un joueur vient de se déconnecter)."""
    return bool(present) and any(_verdict(p, present) for p in run.proposals)


def settle(run, present):
    """Refuse ou envoie les propositions qui ont assez de votes."""
    if not present:
        return
    for proposal in list(run.proposals):
        verdict = _verdict(proposal, present)
        if verdict == "no":
            run.proposals = [p for p in run.proposals if p["id"] != proposal["id"]]
            if not run.awaiting_starter:
                _tally(run, proposal, "rejected")
            _event(run, "rejected", proposal)
        elif verdict == "yes":
            _send(run, proposal)
            return


def _send(run, proposal):
    was_starter = run.awaiting_starter
    result = play(run, proposal["key"])
    run.proposals = []
    if not was_starter:
        _tally(run, proposal, "good" if result["correct"] else "bad")
    _event(run, "sent", proposal, starter=was_starter, correct=result["correct"],
           guess=result.get("guess"), finished=result.get("finished"), lives=run.lives)


def tick(room, present, now):
    """Ce qui dépend du temps. Renvoie True si la partie a changé."""
    run = last_run(room)
    if run is None or run.status != TeamRun.STATUS_ACTIVE:
        room.playing = False
        return True
    changed = ENGINES[run.game].repair(run)
    if unsettled(run, present):
        settle(run, present)
        changed = True
    elif online_bots.coop_due(room, run, present, now):
        online_bots.coop_step(room, run, present, _propose, _vote)
        settle(run, present)
        changed = True
    if changed:
        run.save()
        room.playing = run.status == TeamRun.STATUS_ACTIVE
    return changed


def needs_tick(room, present, now):
    run = last_run(room)
    return run is None or run.status != TeamRun.STATUS_ACTIVE or unsettled(run, present) \
        or online_bots.coop_due(room, run, present, now)


################################################################################
#####  ACTIONS  ################################################################
################################################################################

def _acted(run, user):
    if user.id in run.actors:
        return
    run.actors = [*run.actors, user.id]
    # Seul, on ne fait pas une équipe ; les parties du mode test ne sont pas classées
    if len(run.actors) >= 2 and not online_bots.is_test(run.room):
        run.team = team_of(run.actors)


def _vote(proposal, user_id, yes):
    proposal["yes"] = [u for u in proposal["yes"] if u != user_id] + ([user_id] if yes else [])
    proposal["no"] = [u for u in proposal["no"] if u != user_id] + ([] if yes else [user_id])


def _propose(run, user, data):
    if data.get("level") != run.level or bool(data.get("starter")) != run.awaiting_starter:
        raise OnlineError("Trop tard, la réponse vient d'être trouvée !", 409, "late")
    key, name = pick(run, data)
    # Une proposition à la fois par joueur : la nouvelle remplace l'ancienne
    run.proposals = [p for p in run.proposals if p["by"] != user.id or p["key"] == key]
    same = next((p for p in run.proposals if p["key"] == key), None)
    if same:
        _vote(same, user.id, True)
    else:
        run.seq += 1
        run.proposals = [*run.proposals, {
            "id": run.seq, "by": user.id, "key": key, "name": name, "yes": [user.id], "no": [],
        }]


def _answer_vote(run, user, data):
    proposal = next((p for p in run.proposals if p["id"] == data.get("id")), None)
    if proposal is None:
        raise OnlineError("Cette proposition n'est plus en jeu.", 409, "late")
    yes = bool(data.get("yes"))
    if proposal["by"] == user.id:
        if not yes:  # ✗ sur sa propre proposition : on la retire
            run.proposals = [p for p in run.proposals if p is not proposal]
    elif user.id in proposal["yes" if yes else "no"]:  # rappuyer annule son vote
        proposal["yes"] = [u for u in proposal["yes"] if u != user.id]
        proposal["no"] = [u for u in proposal["no"] if u != user.id]
    else:
        _vote(proposal, user.id, yes)


def act(room, user, action, data, present):
    run = last_run(room)
    if run is None or run.status != TeamRun.STATUS_ACTIVE:
        raise OnlineError("La partie est terminée.", 409, "late")
    {"propose": _propose, "vote": _answer_vote}[action](run, user, data)
    _acted(run, user)
    settle(run, present)
    run.save()
    room.playing = run.status == TeamRun.STATUS_ACTIVE


################################################################################
#####  RÔLES DE FIN  ###########################################################
################################################################################

def _actions(s):
    return s["props"] + s["yes"] + s["no"]


def _sheep(s):
    share = s["yes"] / max(1, _actions(s))
    return share if s["yes"] >= 3 and share >= 2 / 3 else 0


# rôle : note du joueur (0 = ne peut pas l'avoir). Le rôle va au meilleur, ex æquo compris.
ROLES = {
    "brain": lambda s: s["good"],
    "ball": lambda s: s["bad"],
    "sheep": _sheep,
    "misfit": lambda s: s["rejected"],
    "killjoy": lambda s: s["no"],
    "ghost": lambda s: 1 / (1 + _actions(s)),
}


def give_roles(stats):
    """
    {joueur: rôle}. Un rôle ne va qu'à un vrai premier, et un joueur n'en a qu'un : on cherche la
    répartition qui en donne au plus de joueurs. Les autres sont « mate » (Équipier).
    """
    leaders = {}
    for role, score in ROLES.items():
        scores = {user_id: score(s) for user_id, s in stats.items()}
        best = max(scores.values(), default=0)
        first = [user_id for user_id, value in scores.items() if value == best]
        # Fantôme : seulement s'il est seul à avoir si peu joué
        leaders[role] = first if best > 0 and (role != "ghost" or len(first) == 1) else []

    best = {}

    def explore(roles, given):
        nonlocal best
        if len(given) + len(roles) <= len(best):
            return
        if not roles:
            best = given
            return
        for user_id in leaders[roles[0]]:
            if user_id not in given:
                explore(roles[1:], {**given, user_id: roles[0]})
        explore(roles[1:], given)

    explore(tuple(ROLES), {})
    return {user_id: best.get(user_id, "mate") for user_id in stats}


################################################################################
#####  ÉQUIPES  ################################################################
################################################################################

def team_of(user_ids, create=True):
    """L'équipe formée par exactement ces joueurs."""
    ids = sorted(set(user_ids))
    key = "-".join(map(str, ids))
    if not create:
        return OnlineTeam.objects.filter(key=key).first()
    team, created = OnlineTeam.objects.get_or_create(key=key)
    if created:
        team.members.set(ids)
    return team


def team_name_key(name):
    """Deux noms sont les mêmes sans tenir compte des majuscules, accents, espaces et tirets."""
    text = unicodedata.normalize("NFKD", name)
    return re.sub(r"[\W_]+", "", "".join(c for c in text if not unicodedata.combining(c))).casefold()


def rename(team, raw):
    """Change le nom de l'équipe. Vide : plus de nom, et l'ancien redevient libre."""
    name = str(raw or "").strip()
    if name:
        name, error = validate_pseudo(name)
        if error or len(name) > TEAM_NAME_MAX:
            raise OnlineError(
                f"{TEAM_NAME_MAX} caractères au maximum." if not error or "trop long" in error
                else error.replace("Le pseudo", "Le nom"),
            )
    team.name, team.name_key = name, team_name_key(name) if name else None
    try:
        with transaction.atomic():
            team.save(update_fields=["name", "name_key"])
    except IntegrityError:
        raise OnlineError(f"« {name} » est déjà pris par une autre équipe.", 409, "taken") from None


def leaderboard(game, user):
    """Meilleure partie de chaque équipe ; à égalité, la première à avoir atteint ce niveau."""
    best = {}
    runs = TeamRun.objects.filter(game=game, found_count__gt=0, team__isnull=False).defer("history", "targets")
    if is_online_launched():  # les parties de test d'avant l'ouverture ne comptent plus
        runs = runs.filter(started_at__gte=online_launch_start())
    for run in runs:
        if run.team_id not in best or _best_key(run) < _best_key(best[run.team_id]):
            best[run.team_id] = run
    teams = OnlineTeam.objects.prefetch_related("members").in_bulk(best)
    rows = []
    for rank, run in enumerate(sorted(best.values(), key=_best_key), start=1):
        team = teams[run.team_id]
        members = sorted(team.members.all(), key=lambda u: (u.id != user.id, u.pseudo.casefold()))
        rows.append({
            "rank": rank,
            "team_id": team.id,
            "name": team.name,
            "level": run.level,
            "is_me": any(u.id == user.id for u in members),
            "members": [{"user_id": u.id, "pseudo": u.pseudo, "avatar": cube_of(u)} for u in members],
        })
    return rows


################################################################################
#####  SÉRIALISATION  ##########################################################
################################################################################

def _roles_payload(run, members):
    """Rôle et compteurs de chacun : ceux qui ont joué, et ceux qui étaient là sans rien faire."""
    here = {m.user_id: m.user for m in members}
    ids = list(dict.fromkeys([*run.actors, *here]))
    users = {**User.objects.in_bulk([i for i in ids if i not in here]), **here}
    stats = {i: {**dict.fromkeys(STATS, 0), **run.stats.get(str(i), {})} for i in ids if i in users}
    roles = give_roles(stats)
    return [
        {"user_id": i, "pseudo": users[i].pseudo, "avatar": cube_of(users[i]), "role": roles[i], **stats[i]}
        for i in stats
    ]


def serialize(room, members, user, present, known=None):
    """
    Partie en cours ou dernière partie du salon. `known` : « id.niveaux » dont le navigateur a déjà
    l'historique ; il est alors remplacé par null (il grossit à chaque niveau).
    """
    run = last_run(room)
    if run is None:
        return None
    data = serialize_run(run)
    data["history_key"] = f"{run.id}.{run.found_count}"
    if known == data["history_key"]:
        data["history"] = None
    if run.status != TeamRun.STATUS_ACTIVE:
        return {**data, "event": run.event, "team": run.team and run.team.name,
                "ranked": bool(run.team and run.found_count), "roles": _roles_payload(run, members)}
    return {
        **data,
        "event": run.event,
        "voters": len(present),
        "proposals": [
            {
                "id": p["id"], "by": p["by"], "name": p["name"],
                # Votes anonymes : seulement les totaux, et le sien
                "yes": len(present & set(p["yes"])), "no": len(present & set(p["no"])),
                "mine": True if user.id in p["yes"] else False if user.id in p["no"] else None,
            }
            for p in run.proposals
        ],
    }
