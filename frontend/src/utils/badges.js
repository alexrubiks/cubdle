import { API_URLS } from '../utils';
import { getParisToday } from './dates';

/*
 * Badges de collection : noms, explications et dessins. Mêmes clés que core/badges.py, qui décide
 * seul de qui les gagne. Les badges du mode infini sont à part (utils/endless.js).
 */

export const BADGE_404 = '404';

const TIERED = {
  streak: {
    name: 'Streak', steps: [15, 30, 100, 365], stat: 'best_streak',
    text: (n) => `tous les jeux finis, ${n} jours d'affilée`,
  },
  perfects: {
    name: 'Perfects', steps: [10, 50, 200, 500], stat: 'perfects',
    text: (n) => `${n} perfects, tous jeux confondus`,
  },
};

const FEATS = {
  'coup-de-bol': { name: 'Coup de bol', text: 'Cubeur du jour trouvé au 1er essai' },
  'dans-le-mille': { name: 'Dans le mille', text: '5 000 points en Localisation, 5 jours d\'affilée' },
  'carton-plein': { name: 'Carton plein', text: 'un perfect aux 6 jeux le même jour' },
  'cest-moi': { name: 'C\'est moi !', text: 'le Cubeur du jour, c\'est toi (à partir du 1er janvier 2027)' },
  noctambule: { name: 'Noctambule', text: 'les 6 jeux du jour finis avant 0 h 15' },
  ninja: { name: 'Ninja', text: 'les 6 jeux du jour finis entre 23 h 45 et 0 h' },
  escargot: { name: 'Escargot', text: 'Cubeur du jour trouvé en 20 essais ou plus' },
  // Toujours en dernier : secret tant qu'on ne l'a pas
  [BADGE_404]: { name: '404', text: 'jeu de la page 404 terminé' },
};

const MONTHS = Object.fromEntries([
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
].map((month, i) => {
  const number = String(i + 1).padStart(2, '0');
  const of = /^[ao]/.test(month) ? 'd\'' : 'de ';
  return [`2027-${number}`, {
    name: month[0].toUpperCase() + month.slice(1),
    text: `tous les jeux finis, tous les jours ${of}${month} 2027`,
    image: `mois-${number}`,
  }];
}));

const onDay = (day) => `tous les jeux finis le ${day} 2027`;
const SPECIAL_DAYS = {
  '2027-nouvel-an': { name: 'Nouvel an', text: onDay('1er janvier') },
  '2027-epiphanie': { name: 'Épiphanie', text: onDay('6 janvier') },
  '2027-chandeleur': { name: 'Chandeleur', text: onDay('2 février') },
  '2027-paques': { name: 'Pâques', text: onDay('28 mars') },
  '2027-poisson-avril': { name: 'Poisson d\'avril', text: onDay('1er avril') },
  '2027-musique': { name: 'Fête de la musique', text: onDay('21 juin') },
  '2027-rubik': { name: 'Anniversaire d\'Ernő Rubik', text: onDay('13 juillet') },
  '2027-feu-artifice': { name: 'Feu d\'artifice', text: onDay('14 juillet') },
  '2027-worlds': { name: 'Worlds', text: 'tous les jeux d\'une même journée finis pendant les Worlds, du 22 au 25 juillet 2027' },
  '2027-anniversaire': { name: 'Anniversaire de Cubdle', text: onDay('1er août') },
  '2027-halloween': { name: 'Halloween', text: onDay('31 octobre') },
  '2027-noel': { name: 'Noël', text: onDay('25 décembre') },
};

const INFO = { ...TIERED, ...FEATS, ...MONTHS, ...SPECIAL_DAYS };

/** Rubriques du profil. `year` : passé cette année, on n'affiche plus que les badges gagnés. */
export const BADGE_GROUPS = [
  { title: 'Général', keys: Object.keys(TIERED) },
  { title: 'Exploits', keys: Object.keys(FEATS).filter((key) => key !== BADGE_404).concat(BADGE_404) },
  { title: 'Mois de 2027', keys: Object.keys(MONTHS), year: '2027' },
  { title: 'Jours spéciaux de 2027', keys: Object.keys(SPECIAL_DAYS), year: '2027' },
];
export const isOver = (group) => Boolean(group.year) && getParisToday().slice(0, 4) > group.year;

// Un fichier par dessin, et sa version « -locked » en pointillés
const IMAGES = import.meta.glob('../assets/badges/*.svg', { eager: true, query: '?no-inline', import: 'default' });

/** Dessin d'un badge. Sans palier : la version en pointillés. */
export function badgeImage(key, tier) {
  let name = INFO[key]?.image ?? key.replace(/^\d{4}-/, '');
  if (key in TIERED) name = `${key}-${tier ?? 1}`;
  return IMAGES[`../assets/badges/${name}${tier ? '' : '-locked'}.svg`];
}

export const badgeName = (key) => INFO[key]?.name ?? 'Badge';

/** Ce qu'il faut faire (ou ce qui a été fait) pour ce badge. */
export function badgeText(key, tier = 1) {
  const text = INFO[key]?.text ?? '';
  return typeof text === 'function' ? text(INFO[key].steps[tier - 1]) : text;
}

/** Explication dans le profil : [nom, texte]. */
export function badgeExplanation(key, tier, profile) {
  if (key === BADGE_404 && !tier) return [null, 'Badge non trouvé'];
  if (key === BADGE_404 && !profile.is_me) return [null, 'Badge secret !'];
  if (!(key in TIERED)) return [badgeName(key), badgeText(key)];

  const { steps, stat } = TIERED[key];
  const done = tier ? `${badgeText(key, tier)}. ` : '';
  const goal = steps[tier ?? 0];
  if (!goal || !profile.is_me) return [badgeName(key), done.replace(/\. $/, '')];
  return [badgeName(key), tier
    ? `${done}Prochain palier : ${goal} (tu en es à ${profile.stats[stat]}).`
    : `${badgeText(key, 1)} (tu en es à ${profile.stats[stat]}).`];
}

/** Bulle d'un badge devant un pseudo. Le 404 reste secret pour ceux qui le croisent. */
export function collectionLabel({ key, tier }) {
  return key === BADGE_404 ? 'Badge secret !' : `${badgeName(key)} : ${badgeText(key, tier)}`;
}

// ── Badges qui viennent d'être gagnés ───────────────────────────────────────

const listeners = new Set();
/** Prévenu à chaque badge gagné : [{ key, tier }]. Renvoie la fonction pour se désabonner. */
export function onNewBadges(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function announceNewBadges(badges) {
  if (badges?.length) listeners.forEach((listener) => listener(badges));
}

async function post(url, body = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('access_token')}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${url} : ${res.status}`);
  return res.json();
}

/** Animation vue : ne plus la montrer, sur aucun appareil. */
export function markBadgeSeen({ key, tier }) {
  post(API_URLS.badgeSeen, { key, tier }).catch(() => { /* remontrée à la prochaine visite */ });
}

// ── Page 404 ────────────────────────────────────────────────────────────────

/** Résultat du jeu de la page 404, gardé dans le navigateur (joueur pas encore connecté…). */
export const EASTER_404_KEY = 'cubdle_easter_404';

function solved404() {
  try {
    return Boolean(JSON.parse(localStorage.getItem(EASTER_404_KEY) || '{}').solved);
  } catch {
    return false;
  }
}

/** Une réussite ne donne le badge qu'à un seul compte : on l'oublie dès qu'il est accordé. */
export function forget404() {
  try {
    localStorage.removeItem(EASTER_404_KEY);
  } catch {
    // stockage indisponible : rien à oublier
  }
}

/** Demande le badge 404 si le jeu a été terminé dans ce navigateur. */
export function claim404() {
  if (!localStorage.getItem('access_token') || !solved404()) return;
  post(API_URLS.badge404)
    .then((data) => {
      forget404();
      announceNewBadges(data.new_badges);
    })
    .catch(() => { /* redemandé à la prochaine visite */ });
}
