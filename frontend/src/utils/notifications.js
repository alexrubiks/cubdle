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

/** 'ios' | 'android' | 'desktop' : pour donner les bonnes étapes au joueur. */
export function devicePlatform() {
  if (isIOS()) return 'ios';
  return /Android/.test(navigator.userAgent) ? 'android' : 'desktop';
}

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

/**
 * Inscription auprès du service push du navigateur. Elle échoue parfois au premier essai
 * (AbortError, surtout sur Android) : on réessaie deux fois, la dernière avec un service worker neuf.
 */
async function subscribeDevice(key) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await navigator.serviceWorker.register('/sw.js');
      const { pushManager } = await navigator.serviceWorker.ready;
      const existing = await pushManager.getSubscription();
      if (existing && sameKey(existing, key)) return existing;
      await existing?.unsubscribe();
      return await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    } catch (error) {
      console.warn(`Inscription aux notifications : essai ${attempt} raté`, error);
      if (error.name !== 'AbortError' || attempt === 3) {
        throw new Error("L'activation n'a pas marché. Réessaie un peu plus tard ou avec un autre navigateur.", { cause: error });
      }
      await new Promise((resolve) => { setTimeout(resolve, 2000); });
      if (attempt === 2) await (await navigator.serviceWorker.getRegistration('/'))?.unregister();
    }
  }
}

/** À appeler directement depuis un clic (exigé par Safari pour demander l'autorisation). */
export async function enableNotifications(publicKey) {
  const permission = await Notification.requestPermission();
  if (permission === 'denied') {
    // `blocked` : l'interface affiche les étapes pour les autoriser (BlockedHelp)
    throw Object.assign(new Error('Les notifications sont bloquées.'), { blocked: true });
  }
  if (permission !== 'granted') {
    throw new Error('Pour recevoir les notifications, choisis « Autoriser » quand ton navigateur te le demande.');
  }
  const subscription = await subscribeDevice(decodeKey(publicKey));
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
