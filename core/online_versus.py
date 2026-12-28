"""
Jeu en ligne — Versus : tout le monde cherche la même réponse, chacun de son côté.

- Course : le premier à trouver gagne la manche ; on arrive à `target` manches, et le premier arrivé
  gagne. La partie continue jusqu'à `finishers` arrivés, ou s'il ne reste qu'un joueur en piste ; ceux
  qui sont arrivés regardent. On peut passer la manche quand plus de la moitié le demande.
- Battle Royale : le premier à trouver lance le chrono ; un Perfect (trouver sans erreur, même en
  dernier) regagne une vie, sauf en duel ; ceux qui ne trouvent pas
  à temps perdent 2 vies (1 en duel). Trouver à temps ne coûte jamais de vie. Le chrono raccourcit à chaque
  manche. Le dernier en vie gagne.
- Une erreur bloque quelques secondes, de plus en plus longtemps, jusqu'à la fin de la manche.

La partie tient dans room.versus (JSON), modifié salon verrouillé : les réponses sont donc traitées une
par une, dans l'ordre d'arrivée. Heures en millisecondes. La réponse ne quitte jamais le serveur
avant la fin de la manche, sauf vers les spectateurs, qui voient les essais de chacun.
"""
import random

from core import endless, endless_grid, endless_nr, endless_podium, online_bots
from core.endless_views import ENGINES
from core.models import NationalRecord, TeamRun
from core.online_base import GRID_GAMES, OnlineError, majority, pick, play
from core.profiles import cube_of

ROUND_MS = 60_000
DEBRIEF_MS = 1_000        # entre deux manches : au moins une demi-seconde à l'écran, vu la synchro toutes les 0,5 s
GRACE_MS = 500            # tolérance pour les réponses envoyées sur le fil
LOCK_FIRST_MS = 2_000     # blocage après la 1re erreur de la manche…
LOCK_STEP_MS = 1_000      # … et 1 s de plus à chaque erreur
LOCK_MAX_MS = 10_000
LOCK_GRACE_MS = 300
CHRONO_STEP = 2           # le chrono perd 2 s par manche
CHRONO_MIN = 5
MISS_LIVES = 2
DUEL_MISS_LIVES = 1       # à deux, plus de vie à regagner : on en perd moins

# Niveau du mode infini joué à la manche N : (premier niveau, pas). None : tout peut tomber.
LEVELS = {"easy": (1, 1), "normal": (1, 3), "hard": (15, 3), "extreme": None}


def _ms(now):
    return int(now.timestamp() * 1000)


################################################################################
#####  RÉPONSES  ###############################################################
################################################################################

def _run(state, player=None, game=None):
    """La manche vue par un joueur, dans la forme attendue par les moteurs du mode infini (jamais enregistrée)."""
    game = game or state["game"]
    run = TeamRun(game=game, lives=99, targets=list(state["targets"].get(game, [])),
                  guesses=list(player["guesses"]) if player else [])
    starter = (player or {}).get("starters", {}).get(game)
    if game in GRID_GAMES and starter:
        setattr(run, f"{endless_grid.GAMES[game].starter_field}_id", starter)
    return run


def _draw_from(state, game, done):
    """Tire une réponse jamais tombée dans la partie. None s'il n'en reste pas."""
    levels = LEVELS[state["settings"]["difficulty"]]
    level = levels[0] + levels[1] * (state["round"] - 1) if levels else None

    if game in GRID_GAMES:
        order = endless_grid.GAMES[game].order()
        # Jamais le starter d'un joueur : il l'aurait déjà sous les yeux
        done = {*done, *(p["starters"].get(game) for p in state["players"])}
        if level:
            return endless.pick_by_popularity(order, level, done)
        return random.choice([key for key in order if key not in done] or [None])

    if game == "nr":
        items = endless_nr.records_by_age()
        done = {endless_nr._key(r) for r in NationalRecord.objects.filter(id__in=done)}
        record = endless.pick_by_age(items, level or len(items) + 1, done)
        return record and record.id
    items = endless_podium.podiums_by_age()
    return endless.pick_by_age(items, level or len(items) + 1, set(done))


def _draw(state):
    """Choisit le jeu et la réponse de la manche. False si aucun jeu n'a de réponse."""
    games = list(state["settings"]["games"])
    random.shuffle(games)
    for game in games:
        past = state["targets"].get(game, [])
        key = _draw_from(state, game, past)
        if key is None and past:  # tout est tombé : on recommence, sauf la dernière réponse
            past = past[-1:]
            key = _draw_from(state, game, past)
        if key is not None:
            state["game"] = game
            state["targets"][game] = [*past, key]
            return True
    return False


def _answer(state):
    """Nom de la réponse de la manche."""
    game, key = state["game"], state["targets"][state["game"]][-1]
    if game == "nr":
        record = NationalRecord.objects.filter(id=key).first()
        return record.name if record else ""
    if game == "podium":
        podium = endless_podium._load(key)
        return ", ".join(endless_podium._name(e.cubeur) for e in podium.entries) if podium else ""
    grid = endless_grid.GAMES[game]
    item = grid.model.objects.filter(id=key).first()
    return grid.name(item) if item else ""


################################################################################
#####  DÉROULEMENT  ############################################################
################################################################################

def start(room, members, now):
    battle = room.settings["type"] == "battle"
    previous = room.versus or {}
    state = {
        "id": previous.get("id", 0) + 1,
        "status": "play",
        "settings": room.settings,
        "round": 0,
        "targets": {},
        "event": None,
        "seq": 0,
        "winner": None,
        "players": [
            {
                "id": m.user_id, "pseudo": m.user.pseudo, "avatar": cube_of(m.user), "starters": m.starters, "wins": 0,
                "lives": room.settings["lives"] if battle else 0,
                "out": None,    # manche où il a été éliminé
                "left": False,
                "place": None,  # Course : place à l'arrivée
            }
            for m in members
        ],
    }
    if not _next_round(state, now):
        raise OnlineError("Ces jeux n'ont rien à faire deviner pour l'instant.", 503)
    room.versus = state


def _next_round(state, now, wait=0):
    """Manche suivante. `wait` (ms) : débrief de la précédente, la nouvelle ne se montre qu'après."""
    state["round"] += 1
    if not _draw(state):
        return False
    start = _ms(now) + wait
    state.update(started=start, deadline=start + ROUND_MS, first=None, skips=[])
    for player in state["players"]:
        player.update(guesses=[], errors=0, blocked_until=0, found=False, bonus=False, tries=[])
    online_bots.plan_round(state, start)
    return True


def is_battle(state):
    return state["settings"]["type"] == "battle"


def active(state):
    """Joueurs encore en course."""
    return [p for p in state["players"] if not p["left"] and p["out"] is None and not p.get("place")]


def finished(state):
    """Course : joueurs arrivés."""
    return [p for p in state["players"] if p.get("place")]


def _event(state, kind, **extra):
    state["seq"] += 1
    state["event"] = {"id": state["seq"], "kind": kind, **extra}


def _finish(state, winner, room):
    state["status"] = "over"
    state["winner"] = winner["id"] if winner else None
    room.playing = False
    if winner:
        for member in room.members.filter(user_id=winner["id"]):
            member.wins += 1
            member.save(update_fields=["wins"])


def _end_round(state, room, now, passed=False):
    summary = {"answer": _answer(state), "round": state["round"], "winner": state["first"], "passed": passed,
               "gone": [], "sudden": False, "found": [p["id"] for p in state["players"] if p["found"]],
               "bonus": [p["id"] for p in state["players"] if p.get("bonus")],
               "place": next((p.get("place") for p in state["players"] if p["id"] == state["first"]), None)}
    players = active(state)
    if is_battle(state) and len(players) > 1:
        loss = DUEL_MISS_LIVES if len(players) == 2 else MISS_LIVES
        for player in players:
            if not player["found"]:
                player["lives"] -= loss
        dead = [p for p in players if p["lives"] <= 0]
        if len(dead) == len(players):  # tous éliminés ensemble : mort subite
            for player in dead:
                player["lives"] = 1
            summary["sudden"] = True
        else:
            for player in dead:
                player.update(lives=0, out=state["round"])
            summary["gone"] = [p["id"] for p in dead]

    _event(state, "round", **summary)
    if _is_over(state) or not _next_round(state, now, DEBRIEF_MS):
        _finish(state, _winner(state), room)


def _is_over(state):
    alone = len(active(state)) == 1 and len(state["players"]) > 1
    if alone or not active(state):
        return True
    return not is_battle(state) and len(finished(state)) >= state["settings"].get("finishers", 1)


def _winner(state):
    first = next((p for p in finished(state) if p["place"] == 1), None)
    if first:
        return first
    players = active(state)
    # Le dernier en vie, ou les autres sont partis
    return players[0] if len(players) == 1 and len(state["players"]) > 1 else None


def _skip_votes(state, present):
    """(votes, votes nécessaires) pour passer la manche, parmi les joueurs connectés."""
    voters = {p["id"] for p in active(state)} & present
    return len(voters & set(state["skips"])), majority(len(voters))


def _due(state, member_ids, present, now):
    """Quelque chose doit changer sans action d'un joueur."""
    if any(not p["left"] and p["id"] not in member_ids for p in state["players"]):
        return True
    if _ms(now) > state["deadline"] + GRACE_MS:
        return True
    votes, need = _skip_votes(state, present)
    return votes >= need or online_bots.versus_due(state, active(state), _ms(now))


def needs_tick(room, member_ids, present, now):
    state = room.versus
    return not state or state["status"] != "play" or _due(state, member_ids, present, now)


def tick(room, member_ids, present, now):
    """Joueurs partis, fin du chrono, manche passée. Renvoie True si la partie a changé."""
    state = room.versus
    if not state or state["status"] != "play":
        room.playing = False
        return True
    if not _due(state, member_ids, present, now):
        return False

    left = [p for p in state["players"] if not p["left"] and p["id"] not in member_ids]
    for player in left:
        player["left"] = True
    if len(active(state)) <= 1:
        _event(state, "left", gone=[p["id"] for p in left])
        _finish(state, _winner(state), room)
        return True

    votes, need = _skip_votes(state, present)
    if votes >= need:
        _end_round(state, room, now, passed=True)
    elif _ms(now) > state["deadline"] + GRACE_MS or all(p["found"] for p in active(state)):
        _end_round(state, room, now)
    else:
        online_bots.versus_step(
            state, active(state), _ms(now),
            found=lambda player: _bot_found(state, player, room, now),
            missed=lambda player: _bot_missed(state, player, now),
        )
    return True


################################################################################
#####  ACTIONS  ################################################################
################################################################################

def _missed(player, now):
    """Mauvaise réponse : bloqué, de plus en plus longtemps."""
    player["errors"] += 1
    lock = min(LOCK_MAX_MS, LOCK_FIRST_MS + LOCK_STEP_MS * (player["errors"] - 1))
    player["blocked_until"] = _ms(now) + lock


def _tried(player, name, good):
    """Essai montré aux spectateurs."""
    player["tries"] = [*player.get("tries", []), {"name": name, "good": good}]


def _bot_found(state, player, room, now):
    _tried(player, _answer(state), True)
    _found(state, player, room, now)


def _bot_missed(state, player, now):
    """Un joueur simulé se trompe sans dire de nom : on en tire un pour les spectateurs."""
    name = online_bots.random_name(_run(state))
    if name and name not in _answer(state):
        _tried(player, name, False)
    _missed(player, now)


def _guess(state, player, data, room, now):
    if player["found"]:
        raise OnlineError("Tu as déjà trouvé !", 409, "late")
    if _ms(now) < player["blocked_until"] - LOCK_GRACE_MS:
        raise OnlineError("Tu es encore bloqué.", 409, "blocked")

    run = _run(state, player)
    key, name = pick(run, data)
    result = play(run, key)
    player["guesses"] = [*player["guesses"], key]
    _tried(player, name, bool(result["correct"]))
    if not result["correct"]:
        _missed(player, now)
        return
    if state["game"] == "podium" and not result.get("finished"):
        return  # il reste des places à trouver
    _found(state, player, room, now)


def _found(state, player, room, now):
    player["found"] = True
    if not is_battle(state):
        state["first"] = player["id"]
        player["wins"] += 1
        if player["wins"] >= state["settings"]["target"]:
            player["place"] = len(finished(state)) + 1
        _end_round(state, room, now)
        return

    players = active(state)
    # Un Perfect regagne une vie. En duel, plus de vie à regagner.
    if len(players) > 2 and player["errors"] == 0 and player["lives"] < state["settings"]["lives"]:
        player["lives"] += 1
        player["bonus"] = True
    if state["first"] is None:
        state["first"] = player["id"]
        seconds = max(CHRONO_MIN, state["settings"]["chrono"] - CHRONO_STEP * (state["round"] - 1))
        state["deadline"] = min(state["deadline"], _ms(now) + seconds * 1000)
        online_bots.hurry(state, players, _ms(now))
        _event(state, "first", winner=player["id"], bonus=player.get("bonus", False),
               seconds=max(1, round((state["deadline"] - _ms(now)) / 1000)))
    if all(p["found"] for p in players):
        _end_round(state, room, now)


def _skip(state, player, data, room, now):
    if is_battle(state):
        raise OnlineError("On ne passe pas de manche en Battle Royale.")
    others = [i for i in state["skips"] if i != player["id"]]
    state["skips"] = [*others, player["id"]] if data.get("on") else others


def act(room, user, action, data, now):
    state = room.versus
    if not state or state["status"] != "play" or data.get("round") != state["round"]:
        raise OnlineError("Trop tard, la manche est finie !", 409, "late")
    player = next((p for p in active(state) if p["id"] == user.id), None)
    if player is None:
        raise OnlineError("Tu regardes la partie, tu ne peux pas jouer.", 403)
    {"guess": _guess, "skip": _skip}[action](state, player, data, room, now)


################################################################################
#####  SÉRIALISATION  ##########################################################
################################################################################

def ranking(state):
    """Ids des joueurs, du premier au dernier."""
    if is_battle(state):
        def rank(p):
            return (p["id"] != state["winner"], p["left"], p["out"] is not None, -(p["out"] or 0), -p["lives"])
    else:
        def rank(p):
            return (p.get("place") or len(state["players"]) + 1, p["id"] != state["winner"], p["left"], -p["wins"])
    return [p["id"] for p in sorted(state["players"], key=rank)]


def _board(state, player):
    """Ce que voit le joueur : la question, ses propositions, son indice."""
    run = _run(state, player)
    key = run.targets[-1]
    found = bool(player and player["found"])
    name = None
    if state["game"] == "nr" and found:  # la bonne réponse est affichée à part
        name = endless_nr._nr_holders().get(run.guesses[-1])
        run.guesses = run.guesses[:-1]
    data = ENGINES[state["game"]].serialize(run)
    if state["game"] in GRID_GAMES:
        for row in data["guesses"]:
            if row["id"] == key:
                row["kind"] = "found"
        data["base_is_starter"] = len(run.targets) == 1
    if name:
        data["answer"] = {"name": name}
    if found or not state["settings"]["hints"]:
        data["hint"] = [] if state["game"] == "podium" else ""
    return data


def serialize(room, user, present, now):
    state = room.versus
    if not state:
        return None
    ms = _ms(now)
    me = next((p for p in state["players"] if p["id"] == user.id), None)
    data = {
        "id": state["id"],
        "status": state["status"],
        "settings": state["settings"],
        "round": state["round"],
        "event": state["event"],
        "winner": state["winner"],
        "players": [
            {
                "user_id": p["id"], "pseudo": p["pseudo"], "avatar": p["avatar"], "wins": p["wins"], "lives": p["lives"], "found": p["found"], "bonus": p.get("bonus", False),
                "errors": p["errors"], "out": p["out"], "left": p["left"], "place": p.get("place"),
                "blocked_ms": max(0, p["blocked_until"] - ms),
            }
            for p in state["players"]
        ],
    }
    if state["status"] != "play":
        return {**data, "ranking": ranking(state)}
    if me not in active(state):  # spectateur : il voit les essais de chacun
        for shown, player in zip(data["players"], state["players"]):
            shown["tries"] = player.get("tries", [])
    votes, need = _skip_votes(state, present)
    return {
        **data,
        "game": state["game"],
        "starts_in": max(0, state["started"] - ms),
        "time_left": max(0, state["deadline"] - ms),
        "hurry": is_battle(state) and state["first"] is not None,
        "skips": votes,
        "skips_needed": need,
        "skipping": user.id in state["skips"],
        "board": _board(state, me),
    }
