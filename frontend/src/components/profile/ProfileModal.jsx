import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import ProfileView from './ProfileView';
import CustomizeView from './CustomizeView';
import SettingsView from './SettingsView';
import { IconButton } from './ui';
import { fetchProfile } from '../../utils/profile';

/**
 * Profil d'un joueur, dans une seule modale : le contenu change (profil, personnalisation, paramètres),
 * jamais de modale par-dessus une autre. Sans `userId` (pas connecté) : seulement les paramètres.
 * Ouverte par-dessus les classements : la fermer y ramène.
 */
export default function ProfileModal({ userId, initialView = 'profile', user, onClose, onLogin, onLogout, onUpdatePseudo, onProfileSaved }) {
  const [view, setView] = useState(userId ? initialView : 'settings');
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState(null);
  const scroller = useRef(null);

  useEffect(() => {
    if (!userId) return undefined;
    const controller = new AbortController();
    fetchProfile(userId, controller.signal)
      .then(setProfile)
      .catch((e) => { if (e.name !== 'AbortError') setError('Profil indisponible pour le moment.'); });
    return () => controller.abort();
  }, [userId]);

  // Chaque vue s'ouvre en haut
  useEffect(() => { scroller.current?.scrollTo({ top: 0 }); }, [view]);

  let content;
  if (view === 'settings') {
    content = (
      <SettingsView
        user={user}
        onBack={userId ? () => setView('profile') : null}
        onClose={onClose}
        onLogin={onLogin}
        onLogout={onLogout}
        onUpdatePseudo={(data) => {
          onUpdatePseudo(data);
          setProfile((p) => p && { ...p, pseudo: data.pseudo });
        }}
      />
    );
  } else if (!profile) {
    content = (
      <div className="flex min-h-64 flex-col p-2.5">
        <IconButton icon={X} label="Fermer" onClick={onClose} className="self-end" />
        <p className="m-auto font-body text-sm text-black/60">{error ?? 'Chargement...'}</p>
      </div>
    );
  } else if (view === 'customize') {
    content = (
      <CustomizeView
        profile={profile}
        isCreator={Boolean(user?.is_creator)}
        onBack={() => setView('profile')}
        onSaved={(updated) => {
          setProfile(updated);
          setView('profile');
          onProfileSaved(updated);
        }}
      />
    );
  } else {
    content = (
      <ProfileView
        profile={profile}
        onClose={onClose}
        onCustomize={() => setView('customize')}
        onSettings={() => setView('settings')}
      />
    );
  }

  return (
    <div ref={scroller} className="fixed inset-0 z-[10000] overflow-y-auto bg-black/50 px-3.5 py-5" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={view === 'settings' ? 'Paramètres' : 'Profil'}
        className={`mx-auto w-full overflow-hidden rounded-2xl border-4 border-black bg-[#FDFBD4] text-black ${view === 'profile' ? 'max-w-md md:max-w-3xl' : 'max-w-md'}`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {content}
      </div>
    </div>
  );
}
