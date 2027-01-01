const API_BASE = `${import.meta.env.VITE_API_URL}`;

if (!API_BASE) {
  throw new Error("VITE_API_URL is missing");
}

export const API_URLS = {
  authMe: `${API_BASE}auth/me/`,
  authWcaLogin: `${API_BASE}auth/wca/login/`,
  authUpdatePseudo: `${API_BASE}auth/update-pseudo/`,
  authBaseGuesses: `${API_BASE}auth/base-guesses/`,
  authAnnouncements: `${API_BASE}auth/announcements/`,
  authProfile: `${API_BASE}auth/profile/`,
  badgeSeen: `${API_BASE}badges/seen/`,
  badge404: `${API_BASE}badges/404/`,
  notifications: `${API_BASE}notifications/`,
  notificationsSubscribe: `${API_BASE}notifications/subscribe/`,
  notificationsUnsubscribe: `${API_BASE}notifications/unsubscribe/`,
  notificationsTest: `${API_BASE}notifications/test/`,
  player: (id) => `${API_BASE}players/${id}/`,

  daily: `${API_BASE}daily/`,
  yesterday: `${API_BASE}yesterday/`,
  dailyProgress: `${API_BASE}progress/`,
  scoresSubmit: `${API_BASE}scores/submit/`,
  locationGuesses: `${API_BASE}location-guesses/`,
  leaderboard: `${API_BASE}leaderboard/`,
  leaderboardGeneral: `${API_BASE}leaderboard/general/`,
  progressSummary: `${API_BASE}progress/summary/`,
  progressStreak: `${API_BASE}progress/streak/`,

  guessCubeur: `${API_BASE}guess/cubeur/`,
  guessRanking: `${API_BASE}guess/ranking/`,
  guessPodium: `${API_BASE}guess/podium/`,
  guessLocation: `${API_BASE}guess/location/`,
  guessCompet: `${API_BASE}guess/competition/`,
  guessNr: `${API_BASE}guess/nr/`,
  hintAfterSkip: (game) => `${API_BASE}hint/${game}/`,
  nrSearch: `${API_BASE}nr/search/`,

  // Mode infini (nom de code : endless)
  endless: `${API_BASE}endless/`,
  endlessStart: `${API_BASE}endless/start/`,
  endlessGuess: `${API_BASE}endless/guess/`,
  endlessBadgeSeen: `${API_BASE}endless/badge-seen/`,
  endlessLeaderboard: `${API_BASE}endless/leaderboard/`,

  // Mode infini des compétitions (réservé à leurs inscrits)
  comps: `${API_BASE}comps/`,
  comp: (id) => `${API_BASE}comps/${id}/`,
  compGuess: (id) => `${API_BASE}comps/${id}/guess/`,
  compLeaderboard: (id) => `${API_BASE}comps/${id}/leaderboard/`,

  // Jeu en ligne (404 pour ceux qui n'y ont pas accès)
  onlineJoin: `${API_BASE}online/join/`,
  onlineLeave: `${API_BASE}online/leave/`,
  onlineRoom: (code) => `${API_BASE}online/rooms/${code}/`,
  onlineStatus: `${API_BASE}online/status/`,
  onlineTeams: `${API_BASE}online/teams/`,

  // Page /admin (404 pour les non-admins)
  adminStats: `${API_BASE}admin/stats/`,
  adminUsers: `${API_BASE}admin/users/`,
  adminUser: (id) => `${API_BASE}admin/users/${id}/`,
  adminTeams: `${API_BASE}admin/teams/`,
  adminTeam: (id) => `${API_BASE}admin/teams/${id}/`,
  
  cubeurDetail: (id) => `${API_BASE}cubeurs/${id}/`,
  competitionDetail: (id) => `${API_BASE}competitions/${id}/`,

  cubeurs: `${API_BASE}cubeurs/`,
  competitions: `${API_BASE}competitions/`,
};

export const EVENTS_SINGLE = new Set(['333bf', '444bf', '555bf', '333mbf']);

const EVENTS_ORDER = [
  '333', '222', '444', '555', '666', '777',
  '333bf', '333fm', '333oh', 'clock', 'fto', 'minx',
  'pyram', 'skewb', 'sq1', '444bf', '555bf', '333mbf',
];

/**
 * Colonnes affichées seulement sur une période (from inclus, until exclu), selon le jour du défi :
 * une archive garde donc ses colonnes. Compétition garde le Clock, qui fait partie de l'historique.
 * Quand une épreuve compte dans les tirages : voir core/events.py.
 */
const EVENT_COLUMN_DATES = {
  cubeur: { fto: { from: '2027-01-01' }, clock: { until: '2027-07-26' } },
  compet: { fto: { from: '2027-01-01' } },
};

/** Épreuves affichées en colonnes dans un jeu ('cubeur' | 'compet') pour un jour 'YYYY-MM-DD'. */
export function eventsShown(game, day) {
  return EVENTS_ORDER.filter((slug) => {
    const { from, until } = EVENT_COLUMN_DATES[game][slug] ?? {};
    return (!from || day >= from) && (!until || day < until);
  });
}

export const EVENT_LABEL = {
  '333': '3x3', '222': '2x2', '444': '4x4', '555': '5x5',
  '666': '6x6', '777': '7x7', '333bf': '3BLD', '333fm': 'FMC',
  '333oh': 'OH', 'clock': 'Clock', 'fto': 'FTO', 'minx': 'Mega', 'pyram': 'Pyra',
  'skewb': 'Skewb', 'sq1': 'SQ1', '444bf': '4BLD', '555bf': '5BLD',
  '333mbf': 'MBLD',
};


export function compareValues(userValue, targetValue, isYear = false) {
  const emptyUser   = userValue  === null || userValue  === undefined || userValue  === '';
  const emptyTarget = targetValue === null || targetValue === undefined || targetValue === '';

  if (emptyUser !== emptyTarget) return 'tile-wrong';
  if (userValue === targetValue)  return 'tile-correct';

  const u = Number(userValue);
  const t = Number(targetValue);

  if (Number.isNaN(u) || Number.isNaN(t)) return 'tile-wrong';

  const diff      = Math.abs(u - t);
  const threshold = isYear ? 1 : 5;

  if (diff <= threshold) return 'tile-near';
  return 'tile-partial';
}

export function formatRankingScore(score, eventSlug) {
  if (score == null) return "";

  if (score <= 0) return "DNF";

  // Multi-Blind
  if (eventSlug === "333mbf") {
    const misses = score % 100;
    const seconds = Math.floor((score % 10000000) / 100);
    const points = 99 - Math.floor(score / 10000000);

    const solved = points + misses;
    const attempted = solved + misses;

    const minutes = Math.floor(seconds / 60);
    const secs = seconds % 60;

    return `${solved}/${attempted} ${minutes}:${secs
      .toString()
      .padStart(2, "0")}`;
  }

  // Format WCA classique (centisecondes)
  const totalSeconds = score / 100;

  if (totalSeconds < 60) {
    return totalSeconds.toFixed(2);
  }

  const minutes = Math.floor(totalSeconds / 60);
  const seconds = (totalSeconds % 60).toFixed(2).padStart(5, "0");

  return `${minutes}:${seconds}`;
}

// valeur normale : plus grand = flèche haut
export function getDirection(userValue, targetValue) {
  const u = Number(userValue);
  const t = Number(targetValue);
  if (Number.isNaN(u) || Number.isNaN(t)) return null;
  if (u === t) return null;
  return t > u ? 'up' : 'down';
}

// classement : plus petit = meilleur = flèche haut
export function getRankingDirection(userValue, targetValue) {
  const u = Number(userValue);
  const t = Number(targetValue);
  if (Number.isNaN(u) || Number.isNaN(t)) return null;
  if (userValue === null || targetValue === null) return null;
  if (u === t) return null;
  return t < u ? 'up' : 'down';
}

// formate la distance pour l'afficher en km ou m
export function formatDistance(distanceM) {
  if (distanceM < 1000) {
    return `${Math.round(distanceM)} m`;
  }

  return `${(distanceM / 1000).toFixed(1)} km`;
}

/**
 * Formate une valeur brute WCA de record :
 * FMC (nombre de coups, moyenne ×100), Multi-Blind (encodage 0DDTTTTTMM), sinon centisecondes.
 */
export function formatRecordValue(value, eventId, recordType) {
  if (value == null) return "";
  if (eventId === "333fm") {
    if (recordType === "average") return (value / 100).toFixed(2);
    return String(value);
  }
  return formatRankingScore(value, eventId);
}

/**
 * Dans une liste de suggestions, `item` a-t-il un homonyme ? (on n'affiche alors
 * l'ID WCA que pour ces cas-là : il donne sinon trop d'indices, comme l'année de début)
 */
export function isHomonym(list, item, nameOf = (c) => `${c.first_name} ${c.last_name}`) {
  const name = nameOf(item).toLowerCase();
  return list.filter((x) => nameOf(x).toLowerCase() === name).length > 1;
}
