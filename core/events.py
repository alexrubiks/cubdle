"""
Calendrier des épreuves : quand le FTO commence à compter, quand le Clock s'arrête.

« Compter » = servir à choisir qui apparaît : import du top 100, notoriété (Cubeur du jour et
mode infini) et « Devine le classement ». Le reste ne dépend pas de ces dates : l'historique
(compétitions, podiums, NR) garde toutes les épreuves.
Affichage des colonnes : voir EVENT_COLUMN_DATES, frontend/src/utils.js.
"""
from datetime import date

from core.dates import today

# {slug: premier jour où l'épreuve compte}. FTO officiel le 2 janvier 2027 : on attend
# quelques compétitions pour que son classement veuille dire quelque chose.
COUNTS_FROM = {"fto": date(2027, 1, 15)}

# {slug: premier jour où l'épreuve ne compte plus}. Lendemain des Worlds (22-25 juillet 2027).
COUNTS_UNTIL = {"clock": date(2027, 7, 26)}


def event_counts(slug, day=None):
    """Vrai si l'épreuve compte à cette date (défaut : aujourd'hui, à Paris)."""
    day = day or today()
    return COUNTS_FROM.get(slug, day) <= day < COUNTS_UNTIL.get(slug, date.max)
