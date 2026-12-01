import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

/* global __APP_VERSION__ */
const CURRENT = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : null;
const MIN_GAP_MS = 60 * 1000;           // au plus une vérification par minute
const POLL_MS = 10 * 60 * 1000;         // onglet resté au premier plan longtemps
const AWAY_MS = 60 * 1000;              // onglet quitté au moins 1 min = moment de pause

/**
 * Nouvelle version en ligne : on la DÉTECTE au retour sur l'onglet et toutes les 10 min,
 * mais on ne recharge qu'à un moment de pause, jamais en pleine partie :
 * - au prochain changement de page dans le site (la navigation devient un chargement complet) ;
 * - au retour sur l'onglet après l'avoir quitté au moins 1 minute.
 * La progression est déjà sauvegardée (local + serveur). Évite qu'un vieil onglet garde
 * un ancien code incompatible avec le serveur (ex : indices du Podium décalés).
 */
export function useVersionCheck() {
  const location = useLocation();
  const updateReady = useRef(false);
  const firstLocation = useRef(true);

  // Changement de page avec une mise à jour en attente : chargement complet de la nouvelle page
  useEffect(() => {
    if (firstLocation.current) {
      firstLocation.current = false;
      return;
    }
    if (updateReady.current) window.location.reload();
  }, [location.pathname]);

  useEffect(() => {
    if (!CURRENT || import.meta.env.DEV) return undefined;
    let lastCheck = 0;
    let hiddenAt = null;

    const check = async () => {
      if (updateReady.current || Date.now() - lastCheck < MIN_GAP_MS) return updateReady.current;
      lastCheck = Date.now();
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return false;
        const { version } = await res.json();
        if (version && version !== CURRENT) updateReady.current = true;
      } catch {
        // hors ligne : on réessaiera plus tard
      }
      return updateReady.current;
    };

    const onVisibility = async () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        return;
      }
      const away = hiddenAt !== null && Date.now() - hiddenAt >= AWAY_MS;
      hiddenAt = null;
      if ((await check()) && away) window.location.reload();
    };

    document.addEventListener('visibilitychange', onVisibility);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') check();
    }, POLL_MS);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(timer);
    };
  }, []);
}
