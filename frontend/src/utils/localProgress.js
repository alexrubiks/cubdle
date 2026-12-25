import { announceNewBadges } from './badges';
import { API_URLS } from "../utils";
import { getParisToday } from "./dates";
import { mergeSkipLists } from "./skips";

/*
 * Progression des défis quotidiens.
 *
 * - Le navigateur garde la progression de chaque jour sous `cubdle_progress_<date>`.
 * - Connecté : une seule fonction de synchro, syncProgress(date). Elle envoie l'état
 *   local, le serveur le fusionne avec la base (union : rien ne recule) et renvoie
 *   l'état complet, qu'on enregistre.
 * - « Terminé » côté serveur = un Score existe. Le navigateur garde en plus son propre
 *   « terminé » : une partie gagnée sur cet appareil ne redevient jamais jouable.
 * - Les indices ne sont plus stockés : ils sont recalculés par le serveur (fetchHint).
 * - Les scores en attente d'envoi ont leur propre clé (`cubdle_pending_scores`).
 * - Le ménage du localStorage se fait une seule fois, au démarrage (initStorage).
 */

const STORAGE_PREFIX = "cubdle_progress";
const PENDING_KEY = "cubdle_pending_scores";
const CACHE_PREFIX = "cubdle_cache_";

export const GAMES = ["cubeur", "compet", "ranking", "podium", "nr", "location"];

const DEFAULT_PROGRESS = {
  cubeur_guesses: [],
  compet_guesses: [],
  ranking_guesses: [],
  podium_guesses: [],
  nr_guesses: [],
  location_guess: {},

  cubeur_done: false,
  compet_done: false,
  ranking_done: false,
  podium_done: false,
  location_done: false,
  nr_done: false,

  // « Passer à l'indice » : { jeu: [{ at, n, to }, ...] }
  skips: {},
};

// Champs repris de la réponse du serveur (le reste est ignoré)
const SYNCED_FIELDS = [
  "cubeur_guesses", "compet_guesses", "ranking_guesses", "podium_guesses", "nr_guesses",
  "location_guess", "skips",
];

// Anciens champs, retirés au démarrage
const OBSOLETE_FIELDS = [
  "cubeur_latest_hint", "compet_latest_hint", "podium_latest_hint", "nr_latest_hint",
  "pending_scores",
];

// ── Date "active" ──
// Toutes les fonctions de ce module lisent/écrivent la progression du défi
// de la date active. Par défaut : aujourd'hui (Paris). Les pages de jeu
// l'imposent via <GameRoute date=...> (jour courant ou archive).
let activeDate = null;

export function setActiveDate(date) {
  activeDate = date;
}

export function getActiveDate() {
  return activeDate ?? getParisToday();
}

export function isArchiveDate(date = getActiveDate()) {
  return date !== getParisToday();
}

/** Ajoute ?date=<date active> à une URL d'API. */
export function withDate(url, date = getActiveDate()) {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}date=${date}`;
}

function getStorageKey(date = getActiveDate()) {
  return `${STORAGE_PREFIX}_${date}`;
}

function dateOfKey(key) {
  return key.slice(STORAGE_PREFIX.length + 1);
}

function getStoredDayKeys() {
  return Object.keys(localStorage)
    .filter((key) => key.startsWith(`${STORAGE_PREFIX}_`))
    .sort();
}

function getToken() {
  return localStorage.getItem("access_token");
}

// On garde la progression des MAX_STORED_DAYS derniers jours joués
// (aujourd'hui + archives, pour le calendrier).
const MAX_STORED_DAYS = 150;

/**
 * Ménage du localStorage, une seule fois au démarrage (main.jsx) :
 * - les scores en attente rangés dans chaque jour passent sous leur propre clé ;
 * - les anciens champs (indices stockés…) sont retirés ;
 * - seuls les MAX_STORED_DAYS derniers jours sont gardés (jamais aujourd'hui).
 */
export function initStorage() {
  try {
    const pending = loadPending();
    for (const key of getStoredDayKeys()) {
      let data;
      try {
        data = JSON.parse(localStorage.getItem(key));
      } catch {
        localStorage.removeItem(key);
        continue;
      }
      if (!data || typeof data !== "object") {
        localStorage.removeItem(key);
        continue;
      }
      if (!OBSOLETE_FIELDS.some((f) => f in data)) continue;

      const date = dateOfKey(key);
      for (const [game, score] of Object.entries(data.pending_scores || {})) {
        pending[date] = { ...(pending[date] || {}), [game]: score };
      }
      OBSOLETE_FIELDS.forEach((f) => delete data[f]);
      localStorage.setItem(key, JSON.stringify(data));
    }
    const todayKey = getStorageKey(getParisToday());
    const keys = getStoredDayKeys().filter((k) => k !== todayKey);
    keys.slice(0, Math.max(0, keys.length - (MAX_STORED_DAYS - 1))).forEach((k) => localStorage.removeItem(k));

    // Scores en attente : seulement pour les jours encore gardés (sinon un invité
    // qui ne se connecte jamais les accumulerait sans fin)
    const keptDates = new Set(getStoredDayKeys().map(dateOfKey));
    savePending(Object.fromEntries(Object.entries(pending).filter(([date]) => keptDates.has(date))));
  } catch (e) {
    // localStorage indisponible (navigation privée stricte…) : rien à faire
    console.error("initStorage :", e);
  }
}

/** Jeux terminés LE JOUR MÊME par date (hors parties en archive) : {date: [slugs]}. */
export function getLocalOnTimeDoneByDate() {
  const result = {};
  for (const key of getStoredDayKeys()) {
    const date = dateOfKey(key);
    const progress = loadProgress(date);
    result[date] = GAMES.filter((g) => progress[`${g}_done`] && !progress[`${g}_done_late`]);
  }
  return result;
}

/** Jeux terminés par date, d'après la progression locale : {date: [slugs]}. */
export function getLocalDoneByDate() {
  const result = {};
  for (const key of getStoredDayKeys()) {
    const date = dateOfKey(key);
    const progress = loadProgress(date);
    result[date] = GAMES.filter((g) => progress[`${g}_done`]);
  }
  return result;
}

export function loadProgress(date = getActiveDate()) {
  const saved = localStorage.getItem(getStorageKey(date));

  if (!saved) return structuredClone(DEFAULT_PROGRESS);

  try {
    return { ...structuredClone(DEFAULT_PROGRESS), ...JSON.parse(saved) };
  } catch {
    return structuredClone(DEFAULT_PROGRESS);
  }
}

export function saveProgress(progress, date = getActiveDate()) {
  localStorage.setItem(getStorageKey(date), JSON.stringify(progress));
}

/** Modifie la progression du jour actif, l'enregistre et lance la synchro. */
function update(change) {
  const date = getActiveDate();
  const progress = loadProgress(date);
  change(progress);
  saveProgress(progress, date);
  syncProgress(date); // sans attendre : le local reste la vérité affichée
  return progress;
}

export function addGuess(field, value) {
  return update((progress) => {
    progress[field].unshift(value);
  });
}

export function saveDone(field) {
  return update((progress) => {
    progress[field] = true;
    // Partie jouée en archive : ne compte pas pour la série 🔥
    if (isArchiveDate()) progress[`${field}_late`] = true;
  });
}

export function saveGuess(field, value) {
  return update((progress) => {
    progress[field] = value;
  });
}

export function getGuesses(field) {
  return loadProgress()[field];
}

export function getDone(field) {
  return loadProgress()[field];
}

export function getSkips(game) {
  return loadProgress().skips?.[game] ?? [];
}

export function addSkip(game, entry) {
  return update((progress) => {
    progress.skips = { ...(progress.skips || {}) };
    progress.skips[game] = mergeSkipLists(progress.skips[game], [entry]);
  }).skips[game];
}

/** Déconnexion : on oublie toute la progression, les scores en attente et les caches. */
export function resetProgress() {
  getStoredDayKeys().forEach((key) => localStorage.removeItem(key));
  localStorage.removeItem(PENDING_KEY);
  Object.keys(localStorage)
    .filter((key) => key.startsWith(CACHE_PREFIX))
    .forEach((key) => localStorage.removeItem(key));
}

// ── Dernières réponses du serveur (joueur connecté) ──
// Affichées tout de suite au chargement (série 🔥, calendrier), puis remplacées
// par la réponse fraîche : plus de valeur fausse pendant le chargement.

/** { date, value } enregistré par writeServerCache, ou null. `date` = jour (Paris) de l'enregistrement. */
export function readServerCache(name) {
  try {
    const data = JSON.parse(localStorage.getItem(CACHE_PREFIX + name));
    return data && typeof data === "object" && "value" in data ? data : null;
  } catch {
    return null;
  }
}

export function writeServerCache(name, value) {
  try {
    localStorage.setItem(CACHE_PREFIX + name, JSON.stringify({ date: getParisToday(), value }));
  } catch {
    // localStorage plein ou indisponible : on se passe du cache
  }
}

// ── Synchro serveur : LA fonction ──

// Numéro du dernier envoi par date : seule la réponse du plus récent est
// enregistrée (une réponse plus ancienne ne connaît pas les derniers essais).
const lastSync = {};

/**
 * Envoie la progression locale du jour `date`, enregistre l'état fusionné renvoyé
 * par le serveur, puis relance les scores en attente. Renvoie la progression à
 * afficher. Invité ou hors ligne : renvoie simplement la progression locale.
 */
export async function syncProgress(date = getActiveDate()) {
  const token = getToken();
  if (!token) return loadProgress(date);

  const seq = (lastSync[date] ?? 0) + 1;
  lastSync[date] = seq;

  try {
    const res = await fetch(withDate(API_URLS.dailyProgress, date), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(loadProgress(date)),
    });
    if (!res.ok) return loadProgress(date);

    const remote = await res.json();
    if (lastSync[date] !== seq) return loadProgress(date); // un envoi plus récent est en route

    const local = loadProgress(date);
    const merged = { ...local };
    for (const field of SYNCED_FIELDS) {
      if (remote[field] !== undefined) merged[field] = remote[field];
    }
    for (const game of GAMES) {
      const done = `${game}_done`;
      if (remote[done]) {
        merged[done] = true;
        merged[`${done}_late`] = Boolean(remote[`${done}_late`]);
      }
    }
    saveProgress(merged, date);
    flushPendingScores();
    return merged;
  } catch {
    return loadProgress(date); // hors ligne : on reste sur le local
  }
}

// ── Indices : recalculés par le serveur, jamais stockés ──

/**
 * Indice(s) pour l'état actuel d'un jeu : { hint } (ou { hints } pour le Podium),
 * ou null en cas d'échec. `previousIds` : essais déjà faits, `skipped` : erreurs passées.
 */
export async function fetchHint(game, previousIds, skipped, date = getActiveDate()) {
  try {
    const res = await fetch(withDate(API_URLS.hintAfterSkip(game), date), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ previous_ids: previousIds, skipped }),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// ── Scores : envoyés à part, gardés en attente si l'envoi échoue ──

function loadPending() {
  try {
    const data = JSON.parse(localStorage.getItem(PENDING_KEY) || "{}");
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

function savePending(pending) {
  const clean = Object.fromEntries(Object.entries(pending).filter(([, games]) => Object.keys(games).length));
  if (Object.keys(clean).length) localStorage.setItem(PENDING_KEY, JSON.stringify(clean));
  else localStorage.removeItem(PENDING_KEY);
}

function markPendingScore(game, score, date) {
  const pending = loadPending();
  pending[date] = { ...(pending[date] || {}), [game]: score };
  savePending(pending);
}

function clearPendingScore(game, date) {
  const pending = loadPending();
  if (pending[date]) delete pending[date][game];
  savePending(pending);
}

export async function submitScore(game, score, date = getActiveDate()) {
  if (score === undefined || score === null) {
    console.error(`submitScore("${game}") called with invalid score:`, score);
    return;
  }

  if (!getToken()) {
    markPendingScore(game, score, date);
    return;
  }

  try {
    const status = await postScore(game, score, date);
    if (status === "retry") markPendingScore(game, score, date);
    else clearPendingScore(game, date);
  } catch {
    markPendingScore(game, score, date);
  }
}

/**
 * Renvoie "ok", "drop" (refus définitif : jour non accessible, données
 * invalides… → inutile de réessayer) ou "retry" (réseau, 5xx, 401).
 */
async function postScore(game, score, date) {
  const res = await fetch(API_URLS.scoresSubmit, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ game, score, date }),
  });
  if (res.ok) {
    // Badges gagnés grâce à ce score : l'animation s'affiche (components/badges/NewBadges)
    res.json().then((data) => announceNewBadges(data.new_badges)).catch(() => {});
    return "ok";
  }
  if ([400, 403, 404].includes(res.status)) return "drop";
  return "retry";
}

let flushing = null;

/** Renvoie les scores en attente (un seul envoi à la fois). */
function flushPendingScores() {
  if (!getToken()) return Promise.resolve();
  if (flushing) return flushing;

  flushing = (async () => {
    for (const [date, games] of Object.entries(loadPending())) {
      for (const [game, score] of Object.entries(games)) {
        try {
          const status = await postScore(game, score, date);
          if (status !== "retry") clearPendingScore(game, date);
        } catch {
          // réseau : on réessaiera à la prochaine synchro
        }
      }
    }
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}
