import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { API_URLS } from '../utils';
import { ONLINE_LAUNCH_DATE } from './dates';
import { call, post } from './endless';

/*
 * Jeu en ligne : salons rejoints avec un code (cf. core/online.py).
 * Le serveur garde tout l'état ; la page le redemande régulièrement.
 */

/**
 * Jeu en ligne ouvert à tous ? À partir de la date prévue, sauf si le serveur dit que c'est repoussé.
 * (À utiliser dans App ; ailleurs : useUser(), online.)
 */
export function useOnlineLaunched(today) {
  const due = today >= ONLINE_LAUNCH_DATE;
  const [postponed, setPostponed] = useState(false);
  useEffect(() => {
    if (!due) return undefined;
    let timer;
    const check = () => call(API_URLS.onlineStatus)
      .then(({ ok, data }) => {
        const wait = ok && data.open === false;
        setPostponed(wait);
        // Horloge un peu en avance à minuit, ou ouverture repoussée : on redemande de temps en temps
        if (wait) timer = setTimeout(check, 60_000);
      })
      .catch(() => { /* serveur injoignable : les pages le diront */ });
    check();
    return () => clearTimeout(timer);
  }, [due]);
  return due && !postponed;
}

export const MODES = {
  coop: { label: 'Coopération', text: 'Cherchez la réponse ensemble, avec des vies communes.' },
  versus: { label: 'Versus', text: 'Chacun pour soi, que le meilleur gagne\u00a0!' },
};

export const CODE_MIN = 4;
export const CODE_MAX = 8;
export const cleanCode = (text) => text.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, CODE_MAX);

const range = (from, to, step = 1) => Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step);

/** Valeurs possibles des réglages du Versus, dans l'ordre des flèches (cf. VERSUS_CHOICES, core/online.py). */
export const CHOICES = {
  type: ['race', 'battle'],
  difficulty: ['easy', 'normal', 'hard', 'extreme'],
  lives: range(3, 10),
  chrono: range(5, 30, 5),
  target: range(2, 10),
  finishers: range(1, 9),
  hints: [false, true],
  bots: ['easy', 'normal', 'hard', 'extreme'],  // mode test (cf. core/online_bots.py)
};
/** « 1re place », « 2e place »… */
export const placeLabel = (place) => `${place}${place === 1 ? 're' : 'e'} place`;
export const TYPE_LABELS = { race: 'Course', battle: 'Battle Royale' };
export const BOT_LABELS = { easy: 'Nuls', normal: 'Moyens', hard: 'Forts', extreme: 'Monstrueux' };
export const DIFFICULTY_LABELS = { easy: 'Facile', normal: 'Normal', hard: 'Difficile', extreme: 'Extrême' };

// ─── Derniers réglages, repris quand on crée un salon (sur cet appareil) ─────

const SETTINGS_KEY = (mode) => `cubdle_online_${mode}`;

function lastSettings(mode) {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY(mode))) ?? undefined;
  } catch {
    return undefined;
  }
}

function rememberSettings({ mode, settings }) {
  try {
    localStorage.setItem(SETTINGS_KEY(mode), JSON.stringify(settings));
  } catch { /* stockage indisponible : réglages par défaut la prochaine fois */ }
}

// ─── Salon ───────────────────────────────────────────────────────────────────

export const joinRoom = (code, mode) => post(API_URLS.onlineJoin, { code, mode, settings: mode && lastSettings(mode) });
export const leaveRoom = () => post(API_URLS.onlineLeave, {});

const POLL_MS = 700;
const POLL_PLAYING_MS = 450;
const SETTINGS_MS = 300; // appuis rapprochés sur les réglages : un seul envoi
const OFFLINE = 'Connexion perdue, nouvel essai…';

/** Les durées sont données en temps restant : on note quand elles finissent, sur l'horloge de cet appareil. */
function received(room, history) {
  const now = performance.now();
  const at = (ms) => (ms === null || ms === undefined ? null : now + ms);
  let { game } = room;
  if (game) {
    game = {
      ...game,
      endsAt: at(game.time_left),
      startsAt: at(game.starts_in),  // Versus : fin du débrief de la manche précédente
      // Coopération : l'historique n'est envoyé qu'une fois par niveau
      ...(game.history === null ? { history } : {}),
      ...(room.mode === 'versus'
        ? { players: game.players.map((p) => ({ ...p, blockedUntil: p.blocked_ms ? now + p.blocked_ms : 0, blockedFor: p.blocked_ms })) }
        : {}),
    };
  }
  return { ...room, game, startsAt: at(room.starts_in) };
}

/**
 * État d'un salon, tenu à jour. Renvoie { room, error, notice, act, changeSettings } :
 * - error : { message, reason } si on n'est pas (ou plus) dans le salon ;
 * - notice : message passager (action refusée, connexion perdue) ;
 * - act(action, data) : envoie une action du joueur ; vrai (true) si elle est acceptée ;
 * - changeSettings(changes) : affiche les nouveaux réglages tout de suite, et les envoie juste après.
 */
export function useRoom(code) {
  const [room, setRoom] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const version = useRef('');
  const kept = useRef({ key: '', history: [] });  // dernier historique reçu
  const playing = useRef(false);
  // Une réponse demandée avant une action, mais arrivée après, est périmée
  const turn = useRef(0);

  const accept = useCallback((data) => {
    const next = received(data, kept.current.history);
    version.current = data.v;
    playing.current = data.playing;
    if (next.game?.history) kept.current = { key: next.game.history_key, history: next.game.history };
    setRoom(next);
  }, []);

  useEffect(() => {
    let timer;
    let stopped = false;

    const enter = async (body) => {
      const { ok, status, data } = await post(API_URLS.onlineJoin, body);
      if (stopped) return false;
      if (ok) accept(data);
      else if (status >= 500) {  // serveur occupé ou qui redémarre : le prochain essai réussira
        setNotice(OFFLINE);
        return true;
      } else setError({ message: data?.error ?? 'Salon indisponible.', reason: data?.reason });
      return ok;
    };

    const poll = async () => {
      const mine = turn.current;
      let alive = true;
      try {
        const { ok, status, data } = await call(`${API_URLS.onlineRoom(code)}?v=${encodeURIComponent(version.current)}&known=${kept.current.key}`);
        if (stopped) return;
        if (ok) {
          if (!data.unchanged && mine === turn.current) accept(data);
          setNotice((n) => (n === OFFLINE ? null : n));
        } else if (data?.reason === 'out') {
          // Page mise en veille trop longtemps : on reprend sa place
          alive = await enter({ code, back: true });
        } else if (status < 500) {
          setError({ message: data?.error ?? 'Salon indisponible.', reason: data?.reason });
          alive = false;
        }
      } catch {
        if (!stopped) setNotice(OFFLINE);
      }
      if (!stopped && alive) timer = setTimeout(poll, playing.current ? POLL_PLAYING_MS : POLL_MS);
    };

    // Lien partagé ou page rechargée : on entre, puis on suit le salon
    enter({ code, back: true })
      .catch(() => { if (!stopped) setNotice(OFFLINE); return true; })
      .then((ok) => { if (ok && !stopped) timer = setTimeout(poll, POLL_MS); });

    return () => { stopped = true; clearTimeout(timer); };
  }, [code, accept]);

  // Un message passager s'efface tout seul
  useEffect(() => {
    if (!notice || notice === OFFLINE) return undefined;
    const timer = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  const send = useCallback(async (action, data = {}) => {
    turn.current += 1;
    const mine = turn.current;
    try {
      const res = await post(API_URLS.onlineRoom(code), { action, known: kept.current.key, ...data });
      if (!res.ok) {
        setNotice(res.data?.error ?? 'Action impossible.');
        return res.data?.reason ?? false;
      }
      if (mine === turn.current) {
        turn.current += 1; // les demandes parties pendant l'action sont périmées aussi
        accept(res.data);
      }
      if (action === 'settings') rememberSettings(res.data);
      return true;
    } catch {
      setNotice(OFFLINE);
      return false;
    }
  }, [code, accept]);

  // Réglages changés ici, affichés sans attendre la réponse du serveur
  const [draft, setDraft] = useState(null);
  const unsent = useRef(null);
  const sending = useRef(null);  // envoi en cours (promesse)
  const settingsTimer = useRef(null);
  useEffect(() => () => clearTimeout(settingsTimer.current), []);

  const sendSettings = useCallback(() => {
    clearTimeout(settingsTimer.current);
    if (!sending.current && unsent.current) {
      sending.current = (async () => {
        while (unsent.current) {
          const settings = unsent.current;
          unsent.current = null;
          await send('settings', { settings });
        }
        sending.current = null;
        setDraft(null);  // le salon a maintenant ces réglages (ou les anciens, si le serveur a refusé)
      })();
    }
    return sending.current;
  }, [send]);

  const changeSettings = useCallback((changes) => {
    unsent.current = { ...unsent.current, ...changes };
    setDraft((d) => ({ ...d, ...changes }));
    clearTimeout(settingsTimer.current);
    settingsTimer.current = setTimeout(sendSettings, SETTINGS_MS);
  }, [sendSettings]);

  // Les réglages partent toujours avant l'action suivante (ils annulent les « prêt »)
  const act = useCallback(async (action, data) => {
    await sendSettings();
    return send(action, data);
  }, [send, sendSettings]);

  const shown = room && draft ? { ...room, settings: { ...room.settings, ...draft } } : room;
  return { room: shown, error, notice, act, changeSettings };
}

/** Secondes avant le départ (null : pas de décompte). */
export function useSecondsLeft(endsAt) {
  const [left, setLeft] = useState(null);
  const running = endsAt !== null && endsAt !== undefined;
  useEffect(() => {
    if (!running) return undefined;
    const update = () => setLeft(Math.max(0, Math.ceil((endsAt - performance.now()) / 1000)));
    const first = setTimeout(update, 0);
    const timer = setInterval(update, 100);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [endsAt, running]);
  return running ? left : null;
}

export const fetchTeams = (game) => call(`${API_URLS.onlineTeams}?game=${game}`);

/** Chaque écran du jeu en ligne s'ouvre en haut de la page. */
export function useStartAtTop() {
  useLayoutEffect(() => { window.scrollTo(0, 0); }, []);
}

const KEYBOARD_MIN = 150; // px : plus que la barre d'adresse, moins qu'un clavier

/**
 * Vrai tant que le clavier du téléphone est affiché, d'après la hauteur visible de la page. Le champ
 * sélectionné ne suffit pas : sur Android, on peut fermer le clavier sans le quitter.
 */
export function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return undefined;
    const full = { width: 0, height: 0 }; // plus grande hauteur vue, pour l'orientation actuelle
    const update = () => {
      const height = viewport.height * viewport.scale; // scale : page zoomée
      if (window.innerWidth !== full.width) Object.assign(full, { width: window.innerWidth, height: 0 });
      full.height = Math.max(full.height, height, window.innerHeight);
      setOpen(full.height - height > KEYBOARD_MIN);
    };
    update();
    viewport.addEventListener('resize', update);
    return () => viewport.removeEventListener('resize', update);
  }, []);
  return open;
}

// ─── Noms des joueurs ────────────────────────────────────────────────────────

/** Noms courts { user_id: nom } : le prénom seul, avec l'initiale du nom si deux joueurs ont le même. */
export function shortNames(players) {
  const split = players.map((p) => ({ id: p.user_id, words: p.pseudo.split(' ') }));
  return Object.fromEntries(split.map(({ id, words }) => {
    const [first] = words;
    const twin = split.some((other) => other.id !== id && other.words[0] === first);
    return [id, twin && words.length > 1 ? `${first} ${words.at(-1)[0]}.` : first];
  }));
}

export function joinList(items) {
  return items.length < 2 ? items[0] ?? '' : `${items.slice(0, -1).join(', ')} et ${items.at(-1)}`;
}

/** Cube d'un joueur qui n'est plus dans le salon. */
export const GONE_CUBE = Array(9).fill('gris');
