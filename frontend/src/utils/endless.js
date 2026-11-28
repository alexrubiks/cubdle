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

export const fetchEndlessState = () => call(API_URLS.endless);
export const startEndlessRun = () => call(API_URLS.endlessStart, { method: 'POST' });
export const guessEndless = (cubeurId) =>
  call(API_URLS.endlessGuess, { method: 'POST', body: JSON.stringify({ cubeur_id: cubeurId }) });
export const fetchEndlessLeaderboard = () => call(API_URLS.endlessLeaderboard);

export function plural(n, word, pluralWord = `${word}s`) {
  return `${n} ${n > 1 ? pluralWord : word}`;
}

/** Niveau atteint = cubeurs trouvés + 1 (le niveau sur lequel on s'est arrêté). */
export function levelReached(foundCount) {
  return foundCount + 1;
}

export function buildEndlessShareText(run) {
  return [
    '🎯 Cubdle — Mode infini ♾️',
    '',
    `Niveau ${levelReached(run.found_count)} atteint !`,
    '',
    'https://cubdle.fr/infini',
  ].join('\n');
}
