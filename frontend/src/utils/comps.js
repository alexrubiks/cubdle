import { API_URLS } from '../utils';
import { call, plural, post } from './endless';

/*
 * Mode infini d'une compétition : réservé à ses inscrits, pendant ses horaires. Règles : core/comp_game.py.
 */

export const compPath = (id) => `/compet/${id}`;

export const fetchMyComps = () => call(API_URLS.comps);
export const fetchComp = (id) => call(API_URLS.comp(id));
export const guessComp = (id, wcaId) => post(API_URLS.compGuess(id), { wca_id: wcaId });
export const fetchCompLeaderboard = (id) => call(API_URLS.compLeaderboard(id));

/** Ce qu'il a fallu faire pour ce badge (tier 2 : doré). */
export const compBadgeText = ({ tier }) => (tier === 2 ? 'tous les inscrits trouvés' : 'joué pendant la compétition');

/** « 19 h 10 », à l'heure de la compétition. */
function hour(date, timeZone) {
  const parts = new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', minute: '2-digit', hour12: false, timeZone }).formatToParts(new Date(date));
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${Number(get('hour'))}\u00a0h${get('minute') === '00' ? '' : `\u00a0${get('minute')}`}`;
}
const weekday = (date, timeZone) => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone }).format(new Date(date));

/** « jusqu'à 19 h 10 », « reprend dimanche à 9 h »… */
export function phaseText({ phase, changes_at: at, timezone }) {
  if (phase === 'open') return `jusqu'à ${hour(at, timezone)}`;
  if (phase === 'paused') return `reprend ${weekday(at, timezone)} à ${hour(at, timezone)}`;
  if (phase === 'upcoming') return `ouvre ${weekday(at, timezone)} à ${hour(at, timezone)}`;
  return 'terminé';
}

/** Sous-titre de la carte de l'accueil. */
export function cardText(comp) {
  const ended = comp.phase === 'over' || (comp.run_status && comp.run_status !== 'active');
  if (ended) return comp.played ? `${comp.found_count} / ${comp.total} trouvés · voir le classement` : 'terminé · voir le classement';
  if (comp.played) return `${comp.found_count} / ${comp.total} trouvés · ${phaseText(comp)}`;
  return `devine ${plural(comp.total, 'autre inscrit', 'autres inscrits')} · ${phaseText(comp)}`;
}

const normalize = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd');

/** Recherche parmi les inscrits, avec le même classement des résultats que les autres jeux (cubeur_search). */
export function findPlayers(players, query, exclude) {
  const search = normalize(query).trim();
  const terms = search.split(/\s+/);
  const category = (name) => {
    if (name.startsWith(search)) return 0;
    const words = name.split(/\s+/);
    return terms.every((term) => words.some((word) => word.startsWith(term))) ? 1 : 2;
  };
  return players
    .filter((p) => !exclude.includes(p.wca_id))
    .map((player) => ({ player, name: normalize(player.name) }))
    .filter(({ name }) => terms.every((term) => name.includes(term)))
    .sort((a, b) => category(a.name) - category(b.name) || a.name.localeCompare(b.name))
    .slice(0, 10)
    .map(({ player }) => player);
}
