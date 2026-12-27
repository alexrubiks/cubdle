import { API_URLS } from '../utils';

/*
 * Mode infini (nom de code côté API : endless). Réservé aux joueurs connectés.
 * Le serveur garde tout l'état de la partie (le cubeur à trouver ne quitte jamais le serveur).
 */

export function isLoggedIn() {
  return Boolean(localStorage.getItem('access_token'));
}

/** Appel à l'API avec le compte du joueur (aussi utilisé par le jeu en ligne). */
export async function call(url, options = {}) {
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
  { slug: 'compet', path: '/infini/competition', label: 'Compet', color: 'bg-cubdle-orange', icon: '/events-icons/pyram.svg', emoji: '🏆' },
  { slug: 'podium', path: '/infini/podium', label: 'Podium', color: 'bg-cubdle-green', icon: '/events-icons/333bf.svg', emoji: '🥇' },
  { slug: 'nr', path: '/infini/nr', label: 'NR', color: 'bg-cubdle-blue', icon: '/events-icons/fto.svg', emoji: '🏅' },
];

export function endlessGame(slug) {
  return ENDLESS_GAMES.find((g) => g.slug === slug) ?? ENDLESS_GAMES[0];
}

export const post = (url, body) => call(url, { method: 'POST', body: JSON.stringify(body) });

export const fetchEndlessState = (game) => call(`${API_URLS.endless}?game=${game}`);
export const startEndlessRun = (game) => post(API_URLS.endlessStart, { game });
/** `answer` : { cubeur_id }, { competition_id } ou { wca_id } selon le jeu. */
export const guessEndless = (game, answer) => post(API_URLS.endlessGuess, { game, ...answer });

// Animations déjà vues pendant cette visite, au cas où l'envoi au serveur tarde ou échoue
const celebrated = new Set();
export const isCelebrated = ({ game, tier }) => celebrated.has(`${game}:${tier}`);
/** Animation du badge vue : ne plus la montrer, sur aucun appareil du joueur. */
export function markCelebrated(game, tier) {
  celebrated.add(`${game}:${tier}`);
  post(API_URLS.endlessBadgeSeen, { game, tier }).catch(() => { /* remontrée à la prochaine visite */ });
}

export const fetchEndlessLeaderboard = (game) => call(`${API_URLS.endlessLeaderboard}?game=${game}`);

export function plural(n, word, pluralWord = `${word}s`) {
  return `${n} ${n > 1 ? pluralWord : word}`;
}

/** Paliers de badges (cf. BADGE_TIERS, core/endless.py). */
const BADGE_NAMES = { bronze: 'de bronze', silver: "d'argent", gold: "d'or", rainbow: 'arc-en-ciel' };
export const TIER_NAMES = { bronze: 'Bronze', silver: 'Argent', gold: 'Or', rainbow: 'Arc-en-ciel' };

export const badgeTitle = (tier) => `Badge ${BADGE_NAMES[tier]} gagné\u00a0!`;

/** Niveau à atteindre pour chaque badge (cf. BADGE_STEPS, core/endless.py). L'arc-en-ciel reste secret. */
export const BADGE_LEVELS = {
  cubeur: { bronze: 30, silver: 50, gold: 100 },
  compet: { bronze: 25, silver: 50, gold: 75 },
  podium: { bronze: 30, silver: 50, gold: 100 },
  nr: { bronze: 50, silver: 100, gold: 200 },
};

/** Ex. « Mode infini NR : niveau 50 atteint ». */
export function badgeLabel(game, tier) {
  const level = BADGE_LEVELS[game][tier];
  return `Mode infini ${endlessGame(game).label} : ${level ? `niveau ${level} atteint` : 'badge secret !'}`;
}

/** Bandeau du niveau : en cours ou réussi. */
export function levelTitle(level, success) {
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
