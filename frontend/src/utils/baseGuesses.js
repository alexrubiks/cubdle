import { API_URLS } from '../utils';

/** Plus de N jours joués : on suggère le guess de base sous la barre de recherche. */
export const BASE_GUESS_TIP_MIN_DAYS = 10;

/**
 * Enregistre le guess de base sur le compte. payload : { cubeur_id?, competition_id? } (null = effacer).
 * Renvoie { cubeur, competition } à jour, ou lève une erreur.
 */
export async function saveBaseGuesses(payload) {
  const token = localStorage.getItem('access_token');
  const res = await fetch(API_URLS.authBaseGuesses, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Impossible d'enregistrer le guess de base.");
  return data.base_guesses;
}
