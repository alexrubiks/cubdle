import { useCallback, useEffect } from 'react';
import { API_URLS } from '../utils';
import { usePreference } from './preferences';
import { useUser } from './userContext';

const KEY = 'infinite_new_games'; // cf. ANNOUNCEMENTS, core/views.py

let sent = false; // une seule fois par visite, même si plusieurs composants utilisent le hook

function saveSeen() {
  const token = localStorage.getItem('access_token');
  if (!token || sent) return;
  sent = true;
  fetch(API_URLS.authAnnouncements, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ key: KEY }),
  }).catch(() => { /* renvoyé à la prochaine visite : l'annonce reste vue sur cet appareil */ });
}

/**
 * Annonce des nouveaux jeux du mode infini (« ! » de l'accueil et modale).
 * Joueur connecté : vue une fois pour tous ses appareils. Sinon : une fois par appareil.
 */
export function useNewGamesAnnouncement() {
  const { user } = useUser();
  const [seenHere, setSeenHere] = usePreference('infiniteNewGamesSeen');
  const logged = Boolean(localStorage.getItem('access_token'));
  const seenList = user?.seen_announcements; // absent tant que le compte n'est pas chargé
  const seenOnAccount = seenList?.includes(KEY) ?? false;

  // Vue sur cet appareil (avant connexion, ou envoi raté) : on le dit au compte
  const toSync = logged && seenHere && seenList !== undefined && !seenOnAccount;
  useEffect(() => {
    if (toSync) saveSeen();
  }, [toSync]);

  const close = useCallback(() => setSeenHere(true), [setSeenHere]);

  return {
    // Connecté : on attend le compte, pour ne pas la montrer une 2e fois un court instant
    visible: !seenHere && !seenOnAccount && (!logged || seenList !== undefined),
    close,
  };
}
