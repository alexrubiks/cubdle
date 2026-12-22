import { API_URLS } from '../utils';

/*
 * Mode infini (nom de code côté API : endless). Réservé aux joueurs connectés.
 * Le serveur garde tout l'état de la partie (le cubeur à trouver ne quitte jamais le serveur).
 */

export function isLoggedIn() {
  return Boolean(localStorage.getItem('access_token'));
}

async function call(url, options = {}) {
  const token = localStorage.getItem('access_token');
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  let data = null;
  try { data = await res.json(); } catch { /* réponse vide */ }
  return { ok: res.ok, status: res.status, data };
}

/** Jeux qui ont un mode infini : jetons, partie en cours et classement séparés pour chacun. */
export const ENDLESS_GAMES = [
  { slug: 'cubeur', path: '/infini', label: 'Cubeur', color: 'bg-cubdle-red', icon: '/events-icons/333.svg', emoji: '🎯' },
  { slug: 'compet', path: '/infini/competition', label: 'Compét', color: 'bg-cubdle-orange', icon: '/events-icons/pyram.svg', emoji: '🏆' },
  { slug: 'podium', path: '/infini/podium', label: 'Podium', color: 'bg-cubdle-green', icon: '/events-icons/333bf.svg', emoji: '🥇' },
  { slug: 'nr', path: '/infini/nr', label: 'NR', color: 'bg-cubdle-blue', icon: '/events-icons/fto.svg', emoji: '🏅' },
];

export function endlessGame(slug) {
  return ENDLESS_GAMES.find((g) => g.slug === slug) ?? ENDLESS_GAMES[0];
}

const post = (url, body) => call(url, { method: 'POST', body: JSON.stringify(body) });

export const fetchEndlessState = (game) => call(`${API_URLS.endless}?game=${game}`);
export const startEndlessRun = (game) => post(API_URLS.endlessStart, { game });
/** `answer` : { cubeur_id }, { competition_id } ou { wca_id } selon le jeu. */
export const guessEndless = (game, answer) => post(API_URLS.endlessGuess, { game, ...answer });
export const fetchEndlessLeaderboard = (game) => call(`${API_URLS.endlessLeaderboard}?game=${game}`);

export function plural(n, word, pluralWord = `${word}s`) {
  return `${n} ${n > 1 ? pluralWord : word}`;
}

/** Affichage des badges : le serveur les attribue déjà, passer à true pour les montrer partout. */
export const SHOW_BADGES = false;

/** Paliers de badges, du moins bon au meilleur (cf. BADGE_TIERS, core/endless.py). */
export const BADGE_TIERS = ['bronze', 'silver', 'gold', 'rainbow'];
const BADGE_NAMES = { bronze: 'de bronze', silver: "d'argent", gold: "d'or", rainbow: 'arc-en-ciel' };

/** Ex. « Bronze au mode infini NR ». */
export function badgeLabel(game, tier) {
  const name = { bronze: 'Bronze', silver: 'Argent', gold: 'Or', rainbow: 'Arc-en-ciel' }[tier];
  return `${name} au mode infini ${endlessGame(game).label}`;
}

/** Bandeau du niveau : en cours, réussi, ou réussi avec un nouveau badge. */
export function levelTitle(level, success, badge) {
  if (SHOW_BADGES && badge) return `Badge ${BADGE_NAMES[badge]} gagné !`;
  return success ? `Niveau ${level} réussi !` : `Niveau ${level}`;
}

export function buildEndlessShareText(run) {
  const game = endlessGame(run.game);
  return [
    `${game.emoji} Cubdle — Mode infini ${game.label} ♾️`,
    '',
    run.status === 'completed'
      ? `J'ai tout trouvé : ${run.found_count} niveaux réussis !`
      : `Niveau ${run.level} atteint !`,
    '',
    `https://cubdle.fr${game.path}`,
  ].join('\n');
}
