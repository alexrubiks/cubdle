import { createContext, useContext } from 'react';

/**
 * Utilisateur connecté (rempli par App) : les pages de jeu y lisent le guess de base
 * et peuvent ouvrir « Mon compte ».
 */
export const UserContext = createContext({
  user: null,
  openAccount: () => {},
  setBaseGuesses: () => {},
});

export function useUser() {
  return useContext(UserContext);
}
