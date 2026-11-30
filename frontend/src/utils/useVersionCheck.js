import { useEffect } from 'react';

/* global __APP_VERSION__ */
const CURRENT = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : null;
const MIN_GAP_MS = 60 * 1000;           // au plus une vérification par minute
const POLL_MS = 10 * 60 * 1000;         // onglet resté au premier plan longtemps

/**
 * Recharge la page quand une nouvelle version est en ligne : au retour sur l'onglet
 * (personne n'est en train de taper) et toutes les 10 minutes. La progression est déjà
 * sauvegardée (local + serveur), rien n'est perdu. Évite qu'un vieil onglet garde un
 * ancien code incompatible avec le serveur (ex : indices du Podium décalés).
 */
export function useVersionCheck() {
  useEffect(() => {
    if (!CURRENT || import.meta.env.DEV) return undefined;
    let last = 0;

    const check = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < MIN_GAP_MS) return;
      last = Date.now();
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const { version } = await res.json();
        if (version && version !== CURRENT) window.location.reload();
      } catch {
        // hors ligne : on réessaiera plus tard
      }
    };

    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    const timer = setInterval(check, POLL_MS);
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
      clearInterval(timer);
    };
  }, []);
}
