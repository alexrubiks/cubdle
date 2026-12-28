"""
Jeu en ligne — Mode test : le salon TEST3136 est complété par des joueurs simulés.

- ils n'existent pas dans la base (ids négatifs, recréés à chaque demande) et sont toujours prêts ;
- ils jouent selon l'heure, comme le reste (cf. online.py) : rien ne tourne quand personne ne regarde ;
- rien de ce qui se passe dans ce salon n'est classé (cf. online_coop._acted).

Réservé, comme tout le jeu en ligne, à ceux qui y ont accès.
"""
import random
from collections import namedtuple

from core import endless_grid, endless_podium
from core.models import Cubeur, Competition, NationalRecord, OnlineMember, User
from core.online_base import ANSWER_PARAM, GRID_GAMES, OnlineError, pick
from core.views import _nr_accepted_ids, _nr_holders

TEST_CODE = "TEST3136"

BOTS = (
    ("Tom Lanterne", "vert", "vert-fonce"), ("Inès Quillier", "violet", "violet-fonce"),
    ("Basile Marsac", "rouge", "bordeaux"), ("Zoé Ormont", "rose", "rouge"),
    ("Malo Kerdreux", "turquoise", "vert-fonce"), ("Jade Falque", "orange", "marron"),
    ("Tom Verdier", "beige", "marron"), ("Léonie Bastide", "gris", "gris-fonce"),
    ("Sacha Carrin", "jaune", "orange"),
)

# Versus : délais (ms) avant la 1re réponse et entre deux réponses ; chance que la réponse soit bonne
# pour le plus fort, et ce que perd chacun des suivants ; chance du plus fort de trouver à temps quand
# le chrono de la Battle Royale est lancé, quelle que soit sa durée.
# Coopération : temps mort (s) avant une proposition ; chance qu'elle soit bonne ; chance de voter oui
# à une bonne et à une mauvaise réponse.
Level = namedtuple("Level", "first next best step rush idle good yes_right yes_wrong")
LEVELS = {
    "easy": Level((8_000, 50_000), (1_500, 9_000), 0.60, 0.05, 0.45, 12, 0.35, 0.70, 0.70),
    "normal": Level((6_000, 30_000), (1_500, 7_000), 0.80, 0.04, 0.70, 9, 0.50, 0.80, 0.50),
    "hard": Level((4_000, 18_000), (1_000, 4_000), 0.92, 0.03, 0.90, 6, 0.75, 0.95, 0.25),
    "extreme": Level((2_000, 9_000), (500, 2_000), 0.98, 0.01, 1, 4, 0.95, 1, 0.05),
}
DEFAULT_LEVEL = "normal"

SKIP_MS = 600        # quand un vrai joueur veut passer la manche, ils suivent un par un
VOTE_AFTER = 0.9     # Coopération : secondes entre deux votes


def is_test(room):
    return room.code == TEST_CODE


def is_bot(user_id):
    return user_id < 0


def _odds(level, player, best):
    """Le 1er joueur simulé est le plus fort, le 9e le plus faible."""
    return best - level.step * (-player["id"] - 1)


def _level(settings):
    return LEVELS[settings.get("bots", DEFAULT_LEVEL)]


def bots_of(room, count, now):
    """Les `count` premiers joueurs simulés que le créateur n'a pas virés."""
    starters = {
        "cubeur": Cubeur.objects.order_by("id").values_list("id", flat=True).first(),
        "compet": Competition.objects.order_by("id").values_list("id", flat=True).first(),
    }
    bots = []
    for i, (name, a, b) in enumerate(BOTS, start=1):
        if -i in room.kicked or len(bots) >= count:
            continue
        user = User(id=-i, wca_id=f"BOT{i}", pseudo=name, avatar=[a, b] * 4 + [a])
        bots.append(OnlineMember(room=room, user=user, joined_at=now, last_seen=now, ready=True, starters=starters))
    return bots


################################################################################
#####  VERSUS  #################################################################
################################################################################

def plan_round(state, ms):
    """Début de manche : moment de la première réponse de chacun."""
    state["skip_at"] = 0
    for player in state["players"]:
        if is_bot(player["id"]):
            player["next"] = ms + random.randint(*_level(state["settings"]).first)
            player["fate"] = None  # sort décidé par le chrono (cf. hurry)


def hurry(state, players, ms):
    """
    Battle Royale, le chrono vient d'être lancé : chacun tente sa chance avant la fin, et trouve ou non.
    Sans ça, avec un chrono court, presque aucun n'aurait encore essayé.
    """
    level = _level(state["settings"])
    for player in players:
        if not is_bot(player["id"]) or player["found"]:
            continue
        start = max(ms, player["blocked_until"])
        left = state["deadline"] - start
        if left <= 0:
            continue
        player["fate"] = random.random() < _odds(level, player, level.rush)
        player["next"] = start + int(left * random.uniform(0.15, 0.95))


def _skippers(state, players):
    """(un vrai joueur veut passer, joueurs simulés qui n'ont pas encore suivi)."""
    asked = any(not is_bot(i) for i in state["skips"])
    return asked, [p for p in players if is_bot(p["id"]) and p["id"] not in state["skips"]]


def _answering(players, ms):
    return [p for p in players if is_bot(p["id"]) and not p["found"] and p["next"] <= ms]


def versus_due(state, players, ms):
    asked, waiting = _skippers(state, players)
    return bool(_answering(players, ms)) or (asked and bool(waiting) and ms >= state["skip_at"])


def versus_step(state, players, ms, found, missed):
    """Fait jouer un joueur simulé. `found` et `missed` : fonctions de online_versus."""
    level = _level(state["settings"])
    asked, waiting = _skippers(state, players)
    if asked and waiting and ms >= state["skip_at"]:
        state["skips"] = [*state["skips"], waiting[0]["id"]]
        state["skip_at"] = ms + SKIP_MS
        return
    for player in _answering(players, ms)[:1]:
        good = player["fate"]
        if good is None:
            good = random.random() < _odds(level, player, level.best)
        if good:
            found(player)
        else:
            missed(player)
            player["next"] = player["blocked_until"] + random.randint(*level.next)


################################################################################
#####  COOPÉRATION  ############################################################
################################################################################

def _undecided(run, bots):
    """(proposition, joueur simulé qui n'a pas encore voté) ou None."""
    for proposal in run.proposals:
        voted = {*proposal["yes"], *proposal["no"]}
        waiting = [i for i in bots if i not in voted]
        if waiting:
            return proposal, random.choice(waiting)
    return None


def coop_due(room, run, present, now):
    bots = [i for i in present if is_bot(i)]
    if not bots:
        return False
    idle = (now - room.active_at).total_seconds()
    if run.proposals:
        return idle >= VOTE_AFTER and _undecided(run, bots) is not None
    return idle >= _level(room.settings).idle


def _random_answer(game):
    if game in GRID_GAMES:
        return random.choice(endless_grid.GAMES[game].order())
    if game == "nr":
        return random.choice(list(_nr_holders()))
    return Cubeur.objects.order_by("?").values_list("id", flat=True).first()


def random_name(run):
    """Nom d'une réponse au hasard, ou None."""
    try:
        return pick(run, {ANSWER_PARAM[run.game]: _random_answer(run.game)})[1]
    except (OnlineError, IndexError):
        return None


def _good_answer(run):
    key = run.targets[-1]
    if run.game == "nr":
        return NationalRecord.objects.get(id=key).wca_id
    if run.game == "podium":
        places = [e.cubeur_id for e in endless_podium._load(key).entries]
        return random.choice([i for i in places if i not in run.guesses] or places)
    return key


def _is_good(run, key):
    target = run.targets[-1]
    if run.game == "nr":
        return key in _nr_accepted_ids(NationalRecord.objects.get(id=target))
    if run.game == "podium":
        return key in [e.cubeur_id for e in endless_podium._load(target).entries]
    return key == target


def coop_step(room, run, present, propose, vote):
    """Un vote ou une proposition. `propose` et `vote` : fonctions de online_coop."""
    level = _level(room.settings)
    bots = [i for i in present if is_bot(i)]
    if run.proposals:
        proposal, voter = _undecided(run, bots)
        good = run.awaiting_starter or _is_good(run, proposal["key"])
        vote(proposal, voter, random.random() < (level.yes_right if good else level.yes_wrong))
        return
    good = not run.awaiting_starter and random.random() < level.good
    answer = _good_answer(run) if good else _random_answer(run.game)
    try:
        propose(run, User(id=random.choice(bots)), {
            "level": run.level, "starter": run.awaiting_starter, ANSWER_PARAM[run.game]: answer,
        })
    except OnlineError:
        pass  # nom déjà essayé : un autre viendra à la prochaine demande
