import { createContext, useContext } from 'react';

/**
 * Utilisateur connecté (rempli par App) : les pages de jeu y lisent le guess de base
 * et peuvent ouvrir les paramètres ; les classements ouvrent le profil d'un joueur.
 * online : ce joueur voit le jeu en ligne ; onlineLaunched : il est ouvert à tous.
 * profileVersion change quand le joueur modifie son profil (les classements se rechargent).
 */
export const UserContext = createContext({
  user: null,
  openSettings: () => {},
  openProfile: () => {},
  profileVersion: 0,
  online: false,
  onlineLaunched: false,
  setBaseGuesses: () => {},
  setSeenNews: () => {},
});

export function useUser() {
  return useContext(UserContext);
}
