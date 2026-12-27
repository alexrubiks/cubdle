import { useCallback, useEffect, useState } from 'react';

/*
 * Préférences d'affichage, enregistrées dans le navigateur (un réglage par appareil).
 * Pour en ajouter une : une ligne dans PREF_DEFAULTS, puis usePreference('nom').
 */
const KEY = 'cubdle_prefs';
const EVENT = 'cubdle:prefs';

export const PREF_DEFAULTS = {
  // Mode infini : départ du niveau en bas de l'écran ('bottom') ou sous la recherche ('top')
  infiniteGridPosition: 'bottom',
  // Versus : décor de la bande animée, 'space' ou 'cubdle' (cf. components/online/stageDrawing.js)
  versusDecor: 'space',
  // Annonce des nouveaux jeux du mode infini déjà vue (cf. utils/announcements.js)
  infiniteNewGamesSeen: false,
  // Annonce du profil et des badges déjà vue
  profileNewsSeen: false,
  badgesNewsSeen: false,
  // Astuce « guess de base » fermée par la croix (Cubeur et Compétition)
  baseGuessTipDismissed: false,
};

function readAll() {
  try {
    return { ...PREF_DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...PREF_DEFAULTS };
  }
}

export function getPreference(name) {
  return readAll()[name];
}

export function setPreference(name, value) {
  const all = readAll();
  all[name] = value;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // stockage indisponible (navigation privée...) : le réglage vaut pour la session en cours
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { name, value } }));
}

/** [valeur, setter] — se met à jour partout dès qu'on change le réglage (y compris dans un autre onglet). */
export function usePreference(name) {
  const [value, setValue] = useState(() => getPreference(name));

  useEffect(() => {
    const sync = (e) => {
      if (e.type === EVENT && e.detail?.name === name) setValue(e.detail.value);
      else if (e.type === 'storage' && e.key === KEY) setValue(getPreference(name));
    };
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [name]);

  const update = useCallback((v) => setPreference(name, v), [name]);
  return [value, update];
}
