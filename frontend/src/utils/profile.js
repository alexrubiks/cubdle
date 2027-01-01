import { API_URLS } from '../utils';
import { badgeName, collectionLabel } from './badges';
import { compBadgeText } from './comps';
import { badgeLabel, endlessGame } from './endless';

/*
 * Profil des joueurs. Mêmes couleurs, motifs et règle du dégradé royal que core/profiles.py
 * (le serveur reste la référence).
 */

export const COLORS = [
  { key: 'rouge', name: 'Rouge', hex: '#F0455A' },
  { key: 'bordeaux', name: 'Bordeaux', hex: '#8E1B33', dark: true },
  { key: 'orange', name: 'Orange', hex: '#FA9C59' },
  { key: 'marron', name: 'Marron', hex: '#8A5A33', dark: true },
  { key: 'jaune', name: 'Jaune', hex: '#F2D24D' },
  { key: 'beige', name: 'Beige', hex: '#F3DDB3' },
  { key: 'vert', name: 'Vert', hex: '#7BD45A' },
  { key: 'vert-fonce', name: 'Vert foncé', hex: '#1F7A3D', dark: true },
  { key: 'turquoise', name: 'Turquoise', hex: '#22B8A7' },
  { key: 'bleu-clair', name: 'Bleu clair', hex: '#57def6' },
  { key: 'bleu', name: 'Bleu', hex: '#2F8DF5' },
  { key: 'bleu-fonce', name: 'Bleu foncé', hex: '#1E3A9E', dark: true },
  { key: 'violet', name: 'Violet', hex: '#BD71F4' },
  { key: 'violet-fonce', name: 'Violet foncé', hex: '#6B2FA3', dark: true },
  { key: 'rose', name: 'Rose', hex: '#FF8FC7' },
  { key: 'blanc', name: 'Blanc', hex: '#ffffff' },
  { key: 'gris', name: 'Gris', hex: '#a8a8a8' },
  { key: 'gris-fonce', name: 'Gris foncé', hex: '#4a4a4a', dark: true },
];
const BY_KEY = Object.fromEntries(COLORS.map((c) => [c.key, c]));

/** Couleur d'une clé (gris si elle est inconnue : front plus ancien que le serveur). */
export const colorOf = (key) => BY_KEY[key] ?? BY_KEY.gris;

export const PATTERNS = [
  { key: 'cases', name: 'Cases' },
  { key: 'points', name: 'Points' },
  { key: 'uni', name: 'Uni' },
];

export const MAX_DISPLAYED_BADGES = 3;

/** Nom court d'un badge, sous son icône. */
export function shortLabelOf(badge) {
  if (badge.type === 'creator') return 'Créateur';
  if (badge.type === 'supporter') return 'Soutien';
  if (badge.type === 'comp') return badge.city;
  if (badge.type === 'collection') return badgeName(badge.key);
  return endlessGame(badge.game).label;
}

/** Explication d'un badge. */
export function labelOf(badge) {
  if (badge.type === 'crown') return 'Gagnant de la semaine dernière';
  if (badge.type === 'creator') return 'Créateur de Cubdle';
  if (badge.type === 'supporter') return 'A soutenu Cubdle';
  if (badge.type === 'comp') return `${badge.name} : ${compBadgeText(badge)}`;
  if (badge.type === 'collection') return collectionLabel(badge);
  return badgeLabel(badge.game, badge.tier);
}

export const ROYAL_CUBE = ['rouge', 'orange', 'jaune', 'orange', 'jaune', 'vert', 'jaune', 'vert', 'bleu-clair'];
const ROYAL_STEPS = {
  rouge: 0, bordeaux: 0, orange: 1, jaune: 2, vert: 3, 'vert-fonce': 3,
  'bleu-clair': 4, bleu: 4, 'bleu-fonce': 4, turquoise: 4,
};
const DIRECTIONS = [
  (row, col) => row + col,
  (row, col) => 4 - row - col,
  (row, col) => row + 2 - col,
  (row, col) => 2 - row + col,
];

/** Dégradé rouge -> bleu en diagonale (dans n'importe quel sens, teintes proches comprises) : réservé au créateur. */
export function isRoyal(cube) {
  return DIRECTIONS.some((step) => cube.every((key, i) => ROYAL_STEPS[key] === step(Math.floor(i / 3), i % 3)));
}

async function call(url, options = {}) {
  const token = localStorage.getItem('access_token');
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? 'Une erreur est survenue.');
  return data;
}

export const fetchProfile = (userId, signal) => call(API_URLS.player(userId), { signal });
/** changes : { avatar?, banner_color?, banner_pattern?, shown_badges? }. Renvoie le profil à jour. */
export const saveProfile = (changes) => call(API_URLS.authProfile, { method: 'PATCH', body: JSON.stringify(changes) });
