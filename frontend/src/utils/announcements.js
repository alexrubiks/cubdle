import { useCallback, useEffect } from 'react';
import { API_URLS } from '../utils';
import { usePreference } from './preferences';
import { useUser } from './userContext';

// Clé sur le compte (cf. ANNOUNCEMENTS, core/views.py) -> préférence gardée sur l'appareil
const ANNOUNCEMENTS = {
  infinite_new_games: 'infiniteNewGamesSeen',
  profile: 'profileNewsSeen',
  badges: 'badgesNewsSeen',
};

const sent = new Set(); // une seule fois par visite, même si plusieurs composants utilisent le hook

function saveSeen(key) {
  const token = localStorage.getItem('access_token');
  if (!token || sent.has(key)) return;
  sent.add(key);
  fetch(API_URLS.authAnnouncements, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ key }),
  }).catch(() => { /* renvoyé à la prochaine visite : l'annonce reste vue sur cet appareil */ });
}

/**
 * Annonce à montrer une fois (`key` : une clé d'ANNOUNCEMENTS).
 * Joueur connecté : vue une fois pour tous ses appareils. Sinon : une fois par appareil.
 */
function useAnnouncement(key) {
  const { user } = useUser();
  const [seenHere, setSeenHere] = usePreference(ANNOUNCEMENTS[key]);
  const logged = Boolean(localStorage.getItem('access_token'));
  const seenList = user?.seen_announcements; // absent tant que le compte n'est pas chargé
  const seenOnAccount = seenList?.includes(key) ?? false;

  // Vue sur cet appareil (avant connexion, ou envoi raté) : on le dit au compte
  const toSync = logged && seenHere && seenList !== undefined && !seenOnAccount;
  useEffect(() => {
    if (toSync) saveSeen(key);
  }, [toSync, key]);

  const close = useCallback(() => setSeenHere(true), [setSeenHere]);

  return {
    // Connecté : on attend le compte, pour ne pas la montrer une 2e fois un court instant
    visible: !seenHere && !seenOnAccount && (!logged || seenList !== undefined),
    close,
  };
}

/** Nouveaux jeux du mode infini : « ! » de l'accueil et modale. */
export const useNewGamesAnnouncement = () => useAnnouncement('infinite_new_games');
/** Profil et nouveaux badges : modale de l'accueil. */
export const useProfileAnnouncement = () => useAnnouncement('profile');
/** Badges de collection : modale de l'accueil. */
export const useBadgesAnnouncement = () => useAnnouncement('badges');
