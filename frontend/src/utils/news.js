import { useCallback, useEffect, useMemo } from 'react';
import { API_URLS } from '../utils';
import { post } from './endless';
import { usePreference } from './preferences';
import { useUser } from './userContext';

/**
 * Page « Nouveautés », dans l'ordre d'affichage. Clés : NEWS, core/views.py.
 * `to` : page à ouvrir ; `panel` : volet à ouvrir (profil ou paramètres). Dessins : components/news/NewsCard.jsx.
 */
export const NEWS = [
  { key: 'news_online', title: 'Jeu en ligne', to: '/online', text: "Joue avec tes amis, jusqu'à 10 : en équipe, à la course ou en Battle Royale." },
  { key: 'news_infinite', title: 'Modes infinis', to: '/infini/competition', text: 'Compétition, Podium et NR ont aussi leur mode infini, chacun avec son classement.' },
  { key: 'news_badges', title: 'Badges', panel: 'profile', text: 'Des dizaines de badges à collectionner, dont un par mois en 2027. Tu en as peut-être déjà.' },
  { key: 'news_profile', title: 'Ton profil', panel: 'profile', text: 'Peins ton cube et choisis ta bannière. Touche un joueur dans les classements pour voir le sien.' },
  { key: 'news_notifications', title: 'Notifications', panel: 'settings', text: "Un rappel s'il te reste des jeux, ou si ta série 🔥 est en danger. À activer dans les paramètres." },
  { key: 'news_archives', title: 'Anciens défis', to: '/archives', text: 'Rejoue les jours que tu as manqués, depuis le 1er août.' },
  { key: 'news_base_guess', title: 'Guess de base', panel: 'settings', text: 'Enregistre ton premier essai préféré et propose-le en un clic, en Cubeur et en Compétition.' },
];

const send = (keys, seen) => post(API_URLS.authAnnouncements, { keys, seen }).catch(() => { /* hors ligne : décoché à la prochaine visite */ });

/**
 * Nouveautés déjà vues : sur le compte si on est connecté, sinon sur cet appareil.
 * `ready` est faux tant que le compte n'est pas chargé.
 */
export function useSeenNews() {
  const { user, setSeenNews } = useUser();
  const [local, setLocal] = usePreference('newsSeen');
  const logged = Boolean(localStorage.getItem('access_token'));
  const account = user?.seen_announcements;
  const ready = !logged || account !== undefined;
  const seen = useMemo(() => (logged ? account : local) ?? [], [logged, account, local]);

  // Cochées avant de se connecter : on les ajoute au compte
  useEffect(() => {
    if (!logged || !account || !local.length) return;
    setLocal([]);
    setSeenNews([...new Set([...account, ...local])]);
    send(local, true);
  }, [logged, account, local, setLocal, setSeenNews]);

  const mark = useCallback((keys, value = true) => {
    const next = [...seen.filter((k) => !keys.includes(k)), ...(value ? keys : [])];
    if (!logged) { setLocal(next); return; }
    setSeenNews(next);
    send(keys, value);
  }, [seen, logged, setLocal, setSeenNews]);

  return { ready, isSeen: (key) => seen.includes(key), mark, left: NEWS.filter((n) => !seen.includes(n.key)).length };
}
