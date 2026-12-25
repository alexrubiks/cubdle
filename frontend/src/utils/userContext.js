import { createContext, useContext } from 'react';

/**
 * Utilisateur connecté (rempli par App) : les pages de jeu y lisent le guess de base
 * et peuvent ouvrir les paramètres ; les classements ouvrent le profil d'un joueur.
 * profileVersion change quand le joueur modifie son profil (les classements se rechargent).
 */
export const UserContext = createContext({
  user: null,
  openSettings: () => {},
  openProfile: () => {},
  profileVersion: 0,
  setBaseGuesses: () => {},
});

export function useUser() {
  return useContext(UserContext);
}
