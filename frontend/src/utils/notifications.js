import { API_URLS } from '../utils';

/*
 * Notifications (Web Push). L'activation vaut pour cet appareil ; les réglages
 * (types, heures) sont enregistrés sur le compte. Envoi : core/notifications.py.
 */

/** Heures proposées, toutes les demi-heures de 07:00 à 23:00 (mêmes bornes que le serveur). */
export const NOTIFICATION_TIMES = Array.from({ length: 33 }, (_, i) => {
  const minutes = 7 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${minutes % 60 ? '30' : '00'}`;
});

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iPad se présente comme un Mac

const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/** 'ok' | 'install' (iPhone / iPad : ajouter d'abord à l'écran d'accueil) | 'unsupported' */
export function notificationSupport() {
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'ok';
  return isIOS() && !isInstalled() ? 'install' : 'unsupported';
}

async function api(url, method = 'GET', body) {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${localStorage.getItem('access_token')}`,
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? 'Impossible de contacter le serveur.');
  return data;
}

async function currentSubscription() {
  if (notificationSupport() !== 'ok') return null;
  const registration = await navigator.serviceWorker.getRegistration('/');
  return (await registration?.pushManager.getSubscription()) ?? null;
}

function decodeKey(key) {
  const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function sameKey(subscription, key) {
  const current = subscription.options?.applicationServerKey;
  if (!current) return true;
  const bytes = new Uint8Array(current);
  return bytes.length === key.length && bytes.every((b, i) => b === key[i]);
}

/** { publicKey, settings, enabled } — réenregistre l'appareil au passage, si le serveur l'avait oublié. */
export async function loadNotifications() {
  const { public_key: publicKey, settings } = await api(API_URLS.notifications);
  const subscription = publicKey ? await currentSubscription() : null;
  const enabled = Boolean(subscription) && Notification.permission === 'granted'
    && sameKey(subscription, decodeKey(publicKey));
  if (enabled) await api(API_URLS.notificationsSubscribe, 'POST', subscription.toJSON());
  return { publicKey, settings, enabled };
}

/** À appeler directement depuis un clic (exigé par Safari pour demander l'autorisation). */
export async function enableNotifications(publicKey) {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(permission === 'denied'
      ? 'Notifications bloquées : autorise-les pour Cubdle dans les réglages de ton appareil ou de ton navigateur.'
      : "L'autorisation n'a pas été donnée.");
  }
  await navigator.serviceWorker.register('/sw.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  const key = decodeKey(publicKey);
  let subscription = await pushManager.getSubscription();
  if (subscription && !sameKey(subscription, key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api(API_URLS.notificationsSubscribe, 'POST', subscription.toJSON());
}

/** Coupe les notifications sur cet appareil. Sans effet s'il n'est pas abonné. */
export async function disableNotifications() {
  const subscription = await currentSubscription();
  if (!subscription) return;
  const { endpoint } = subscription;
  await subscription.unsubscribe();
  // Serveur injoignable : sans gravité, il oubliera l'appareil au prochain envoi refusé
  await api(API_URLS.notificationsUnsubscribe, 'POST', { endpoint }).catch(() => {});
}

export async function saveNotificationSettings(changes) {
  return (await api(API_URLS.notifications, 'PATCH', changes)).settings;
}

export async function sendTestNotification() {
  const subscription = await currentSubscription();
  if (!subscription) throw new Error("Cet appareil n'est pas abonné.");
  await api(API_URLS.notificationsTest, 'POST', { endpoint: subscription.endpoint });
}
