const KEY = 'cubdle_after_login';

/** À appeler avant de partir vers la WCA : la page où revenir une fois connecté. */
export function rememberPage() {
  try {
    sessionStorage.setItem(KEY, window.location.pathname);
  } catch { /* stockage indisponible : retour à l'accueil */ }
}

/** Page où revenir (l'accueil par défaut). Ne sert qu'une fois. */
export function takeRememberedPage() {
  try {
    const page = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return page?.startsWith('/online') ? page : '/';
  } catch {
    return '/';
  }
}
