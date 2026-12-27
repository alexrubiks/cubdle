"""Jeu en ligne — ce que partagent les salons (online.py), la Coopération et le Versus."""
from rest_framework.response import Response

from core.endless_views import ENGINES

GRID_GAMES = ("cubeur", "compet")  # jeux avec un starter
# Nom de la réponse envoyée par le navigateur, comme en solo
ANSWER_PARAM = {"cubeur": "cubeur_id", "compet": "competition_id", "podium": "cubeur_id", "nr": "wca_id"}


class OnlineError(Exception):
    """Action refusée : message pour le joueur, code HTTP, et `reason` pour l'interface."""
    def __init__(self, message, status=400, reason=None):
        super().__init__(message)
        self.message, self.status, self.reason = message, status, reason


def pick(run, data):
    """Vérifie une proposition : (identifiant, nom)."""
    picked = ENGINES[run.game].pick(run, data)
    if isinstance(picked, Response):
        raise OnlineError(picked.data["error"], picked.status_code)
    item, name = picked
    return getattr(item, "id", item), name


def play(run, key):
    """Joue une réponse déjà vérifiée."""
    result = ENGINES[run.game].guess(run, {ANSWER_PARAM[run.game]: key})
    if isinstance(result, Response):
        raise OnlineError(result.data["error"], result.status_code)
    return result


def majority(count):
    """Plus de la moitié de `count` joueurs."""
    return count // 2 + 1
