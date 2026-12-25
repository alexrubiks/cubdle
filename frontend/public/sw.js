/*
 * Service worker de Cubdle : seulement les notifications.
 * Volontairement sans cache ni gestion de `fetch` : le site se charge toujours normalement.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data?.json() ?? {};
  } catch {
    // contenu illisible : notification générique (les navigateurs exigent d'en afficher une)
  }
  event.waitUntil(
    self.registration.showNotification(message.title || 'Cubdle', {
      body: message.body || '',
      icon: '/favicon-192.png',
      tag: message.tag,
      data: { url: message.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    // Cubdle déjà ouvert : on y revient sans recharger la page, pour ne pas interrompre une partie
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (open) return open.focus();
    return self.clients.openWindow(url);
  })());
});
