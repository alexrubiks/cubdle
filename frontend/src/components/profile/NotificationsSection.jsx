import { useEffect, useState } from 'react';
import {
  NOTIFICATION_TIMES, devicePlatform, disableNotifications, enableNotifications, loadNotifications,
  notificationSupport, saveNotificationSettings, sendTestNotification,
} from '../../utils/notifications';
import { Choice, Section } from './ui';

const ON_OFF = [{ value: true, label: 'Activé' }, { value: false, label: 'Désactivé' }];

const TYPES = [
  { key: 'daily', label: 'Rappel du jour', hint: "S'il te reste des jeux à faire." },
  { key: 'streak', label: 'Série en danger', hint: "Si ta série d'au moins 2 jours n'est pas encore validée." },
];

/** Étapes pour autoriser les notifications, selon l'appareil. */
function BlockedHelp() {
  const platform = devicePlatform();
  return (
    <div role="status" className="mt-3 font-body text-sm text-red-600">
      <p className="font-bold">Les notifications sont bloquées.</p>
      {platform === 'ios' && (
        <p className="mt-1">Va dans Réglages → Notifications → Cubdle, autorise-les, puis rouvre Cubdle.</p>
      )}
      {platform === 'desktop' && (
        <p className="mt-1">
          Clique sur l&apos;icône à côté de l&apos;adresse, autorise les notifications, puis recharge la page.
        </p>
      )}
      {platform === 'android' && (
        <>
          <p className="mt-1">Pour les autoriser :</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            <li>Dans les paramètres de ton téléphone : Applications → ton navigateur → Notifications.</li>
            <li>Sur Cubdle, touche l&apos;icône à gauche de l&apos;adresse et autorise les notifications.</li>
            <li>Recharge la page et réessaie.</li>
          </ol>
        </>
      )}
    </div>
  );
}

/** Après l'envoi d'un test : aide dépliable si rien n'arrive. */
function TestSent() {
  return (
    <div role="status" className="mt-2 font-body text-sm">
      <p>Notification envoyée.</p>
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center font-bold text-red-600 underline">Rien reçu ?</summary>
        <p className="text-red-600">
          Vérifie que le mode Ne pas déranger est désactivé et
          que {devicePlatform() === 'ios' ? 'Cubdle' : 'ton navigateur'} a le droit d&apos;envoyer des notifications
          dans les paramètres de ton appareil.
        </p>
      </details>
    </div>
  );
}

function TypeSettings({ type, settings, onChange }) {
  const enabled = settings[`${type.key}_enabled`];
  return (
    <div>
      <div className="mb-2 flex min-h-11 items-center justify-between gap-3">
        <div className="font-body">
          <p className="text-sm font-bold">{type.label}</p>
          <p className="text-xs text-black/60">{type.hint}</p>
        </div>
        {enabled && (
          <select
            aria-label={`Heure : ${type.label}`}
            value={settings[`${type.key}_time`]}
            onChange={(e) => onChange({ [`${type.key}_time`]: e.target.value })}
            className="h-11 shrink-0 rounded-xl border-[3px] border-black bg-white px-2 font-body text-base font-bold"
          >
            {NOTIFICATION_TIMES.map((t) => <option key={t} value={t}>{t.replace(':', 'h')}</option>)}
          </select>
        )}
      </div>
      <Choice value={enabled} options={ON_OFF} onChange={(value) => onChange({ [`${type.key}_enabled`]: value })} />
    </div>
  );
}

/** Notifications (connecté seulement) : activation sur cet appareil, puis types et heures du compte. */
export default function NotificationsSection() {
  const support = notificationSupport();
  const [state, setState] = useState(null); // { publicKey, settings, enabled }
  const [busy, setBusy] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [message, setMessage] = useState(null); // { text, error } | { blocked } | { tested }

  useEffect(() => {
    if (support !== 'ok') return undefined;
    let active = true;
    loadNotifications()
      .then((loaded) => { if (active) setState(loaded); })
      .catch((e) => { if (active) setMessage({ text: e.message, error: true }); });
    return () => { active = false; };
  }, [support]);

  const run = async (action, done = null) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage(done);
    } catch (e) {
      setMessage(e.blocked ? { blocked: true } : { text: e.message, error: true });
    } finally {
      setBusy(false);
    }
  };

  const toggle = (enabled) => {
    if (busy || enabled === state.enabled) return;
    setEnabling(enabled); // peut prendre quelques secondes (plusieurs essais)
    run(async () => {
      await (enabled ? enableNotifications(state.publicKey) : disableNotifications());
      setState((s) => ({ ...s, enabled }));
    }).finally(() => setEnabling(false));
  };

  // Affiché tout de suite, remis comme avant si l'enregistrement échoue
  const change = (changes) => {
    const before = Object.fromEntries(Object.keys(changes).map((k) => [k, state.settings[k]]));
    const apply = (values) => setState((s) => ({ ...s, settings: { ...s.settings, ...values } }));
    apply(changes);
    run(() => saveNotificationSettings(changes).catch((e) => { apply(before); throw e; }));
  };

  let content;
  if (support === 'install') {
    content = (
      <div className="font-body text-sm">
        <p>Sur iPhone et iPad, ajoute d&apos;abord Cubdle à ton écran d&apos;accueil :</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>Touche le bouton Partager de ton navigateur.</li>
          <li>Choisis « Sur l&apos;écran d&apos;accueil ».</li>
          <li>Ouvre Cubdle depuis la nouvelle icône, connecte-toi, puis reviens ici.</li>
        </ol>
        <p className="mt-2 text-xs text-black/60">Il faut iOS 16.4 ou plus récent.</p>
      </div>
    );
  } else if (support === 'unsupported') {
    content = (
      <p className="font-body text-sm text-red-600">
        Ce navigateur ne permet pas les notifications. Mets-le à jour, quitte la navigation privée ou essaies-en un autre.
      </p>
    );
  } else if (!state) {
    content = !message && <p className="font-body text-sm text-black/60">Chargement...</p>;
  } else if (!state.publicKey) {
    content = <p className="font-body text-sm">Les notifications ne sont pas disponibles pour le moment.</p>;
  } else {
    content = (
      <div className="flex flex-col gap-4">
        <div>
          <p className="mb-2 font-body text-sm">Sur cet appareil</p>
          <Choice value={state.enabled} options={ON_OFF} onChange={toggle} />
          {enabling && <p role="status" className="mt-2 font-body text-xs">Activation en cours...</p>}
        </div>
        {state.enabled && (
          <>
            {TYPES.map((type) => <TypeSettings key={type.key} type={type} settings={state.settings} onChange={change} />)}
            <button
              type="button"
              disabled={busy}
              onClick={() => run(sendTestNotification, { tested: true })}
              className="min-h-11 rounded-xl border-[3px] border-black bg-white font-body text-sm font-bold hover:bg-cubdle-yellow/20 disabled:opacity-50"
            >
              Envoyer une notification de test
            </button>
            <p className="font-body text-xs text-black/60">
              Heure de Paris, à quelques minutes près. Types et heures valent pour tous tes appareils.
            </p>
          </>
        )}
      </div>
    );
  }

  return (
    <Section title="Notifications">
      {content}
      {message?.blocked && <BlockedHelp />}
      {message?.tested && <TestSent />}
      {message?.text && (
        <p role="status" className={`mt-2 font-body text-sm ${message.error ? 'text-red-600' : ''}`}>{message.text}</p>
      )}
    </Section>
  );
}
