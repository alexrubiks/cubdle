import { useCallback, useEffect, useRef, useState } from 'react';
import { API_URLS } from '../utils';
import { call, post } from './endless';

/*
 * Jeu en ligne : salons rejoints avec un code (cf. core/online.py).
 * Le serveur garde tout l'état ; la page le redemande régulièrement.
 */

/** En test : admins et bêta-testeurs seulement. */
export const canPlayOnline = (user) => Boolean(user?.is_admin || user?.early_access);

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
  chrono: range(10, 30, 5),
  target: range(2, 10),
  hints: [false, true],
};
export const TYPE_LABELS = { race: 'Course', battle: 'Battle Royale' };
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
const OFFLINE = 'Connexion perdue, nouvel essai…';

/** Le décompte est donné en temps restant : on note quand il finit, sur l'horloge de cet appareil. */
const received = (room) => ({ ...room, startsAt: room.starts_in === null ? null : performance.now() + room.starts_in });

/**
 * État d'un salon, tenu à jour. Renvoie { room, error, notice, act } :
 * - error : { message, reason } si on n'est pas (ou plus) dans le salon ;
 * - notice : message passager (action refusée, connexion perdue) ;
 * - act(action, data) : envoie une action du joueur.
 */
export function useRoom(code) {
  const [room, setRoom] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const version = useRef('');
  // Une réponse demandée avant une action, mais arrivée après, est périmée
  const turn = useRef(0);

  const accept = useCallback((data) => {
    version.current = data.v;
    setRoom(received(data));
  }, []);

  useEffect(() => {
    let timer;
    let stopped = false;

    const enter = async (body) => {
      const { ok, data } = await post(API_URLS.onlineJoin, body);
      if (stopped) return false;
      if (ok) accept(data);
      else setError({ message: data?.error ?? 'Salon indisponible.', reason: data?.reason });
      return ok;
    };

    const poll = async () => {
      const mine = turn.current;
      let alive = true;
      try {
        const { ok, status, data } = await call(`${API_URLS.onlineRoom(code)}?v=${encodeURIComponent(version.current)}`);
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
      if (!stopped && alive) timer = setTimeout(poll, POLL_MS);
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

  const act = useCallback(async (action, data = {}) => {
    turn.current += 1;
    const mine = turn.current;
    try {
      const res = await post(API_URLS.onlineRoom(code), { action, ...data });
      if (!res.ok) {
        setNotice(res.data?.error ?? 'Action impossible.');
        return false;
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

  return { room, error, notice, act };
}

/** Secondes avant le départ (null : pas de décompte). */
export function useSecondsLeft(endsAt) {
  const [left, setLeft] = useState(null);
  useEffect(() => {
    if (endsAt === null || endsAt === undefined) return undefined;
    const update = () => setLeft(Math.max(0, Math.ceil((endsAt - performance.now()) / 1000)));
    const first = setTimeout(update, 0);
    const timer = setInterval(update, 100);
    return () => { clearTimeout(first); clearInterval(timer); setLeft(null); };
  }, [endsAt]);
  return left;
}
