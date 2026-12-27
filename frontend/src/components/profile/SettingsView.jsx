import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, Pencil, X } from 'lucide-react';
import { API_URLS } from '../../utils';
import { validatePseudo, PSEUDO_MAX_LENGTH } from '../../utils/pseudo';
import { canPlayOnline } from '../../utils/online';
import { usePreference } from '../../utils/preferences';
import { useUser } from '../../utils/userContext';
import { saveBaseGuesses } from '../../utils/baseGuesses';
import BaseGuessPicker from '../ui/BaseGuessPicker';
import NotificationsSection from './NotificationsSection';
import { Choice, IconButton, Section, Separator } from './ui';

function PseudoField({ user, onUpdatePseudo }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(user.pseudo);
  const [error, setError] = useState(null);

  const save = async () => {
    const { pseudo, error: invalid } = validatePseudo(value);
    if (invalid) {
      setError(invalid);
      return;
    }
    try {
      const res = await fetch(API_URLS.authUpdatePseudo, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localStorage.getItem('access_token')}`,
        },
        body: JSON.stringify({ pseudo }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Une erreur est survenue.');
        return;
      }
      onUpdatePseudo(data);
      setError(null);
      setEditing(false);
    } catch {
      setError('Impossible de contacter le serveur.');
    }
  };

  const cancel = () => {
    setValue(user.pseudo);
    setError(null);
    setEditing(false);
  };

  return (
    <div>
      <div className="flex min-h-11 items-center justify-between gap-2.5">
        {editing ? (
          <input
            autoFocus
            aria-label="Pseudo"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save();
              if (e.key === 'Escape') cancel();
            }}
            maxLength={PSEUDO_MAX_LENGTH}
            className="h-11 min-w-0 flex-1 rounded-xl border-[3px] border-black bg-white px-3 font-body text-base font-bold"
          />
        ) : (
          <div className="min-w-0 font-body">
            <div className="text-[0.8125rem]">Pseudo</div>
            <div className="break-words text-[0.9375rem] font-bold">{user.pseudo}</div>
          </div>
        )}
        <IconButton icon={editing ? Check : Pencil} label={editing ? 'Valider le pseudo' : 'Modifier le pseudo'} onClick={editing ? save : () => setEditing(true)} className={editing ? '!bg-cubdle-yellow' : ''} />
      </div>
      {error && <p className="mt-1 font-body text-xs text-red-600">{error}</p>}
    </div>
  );
}

/** Paramètres du compte et préférences. Sans connexion : seulement les réglages de l'appareil. */
export default function SettingsView({ user, onBack, onClose, onLogin, onLogout, onUpdatePseudo }) {
  const [gridPosition, setGridPosition] = usePreference('infiniteGridPosition');
  const [decor, setDecor] = usePreference('versusDecor');
  const { setBaseGuesses } = useUser();
  const baseGuesses = user?.base_guesses;
  const saveBase = (key) => async (id) => setBaseGuesses(await saveBaseGuesses({ [key]: id }));

  return (
    <>
      <div className="flex items-center justify-between gap-2 p-3">
        {onBack ? <IconButton icon={ArrowLeft} label="Retour au profil" onClick={onBack} /> : <span className="w-11" />}
        <h2 className="font-title text-xl font-extrabold">Paramètres</h2>
        <IconButton icon={X} label="Fermer" onClick={onClose} />
      </div>

      <Separator />
      <Section title="Compte">
        {user ? (
          <>
            <PseudoField user={user} onUpdatePseudo={onUpdatePseudo} />
            <div className="mt-2.5 font-body">
              <div className="text-[0.8125rem]">ID WCA (visible par toi seul)</div>
              <div className="text-[0.9375rem] font-bold">{user.wca_id}</div>
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={onLogin}
            className="min-h-12 w-full rounded-xl border-4 border-black bg-cubdle-yellow font-title font-extrabold hover:opacity-90"
          >
            Se connecter avec la WCA
          </button>
        )}
      </Section>

      <Separator />
      <Section title="Jeu">
        <div className="flex flex-col gap-3.5">
          {/* Guess de base : enregistré sur le compte (connecté seulement) */}
          {baseGuesses && (
            <>
              <BaseGuessPicker kind="cubeur" label="Guess de base : Cubeur" value={baseGuesses.cubeur} onChange={saveBase('cubeur_id')} />
              <BaseGuessPicker kind="competition" label="Guess de base : Compétition" value={baseGuesses.competition} onChange={saveBase('competition_id')} />
            </>
          )}
          <div>
            <p className="mb-2 font-body text-sm">Mode infini : position de la partie</p>
            <Choice value={gridPosition} onChange={setGridPosition} options={[{ value: 'bottom', label: "En bas de l'écran" }, { value: 'top', label: 'Sous la recherche' }]} />
          </div>
          {canPlayOnline(user) && (
            <div>
              <p className="mb-2 font-body text-sm">Jeu en ligne : décor du Versus</p>
              <Choice value={decor} onChange={setDecor} options={[{ value: 'space', label: 'Espace' }, { value: 'cubdle', label: 'Cubdle' }]} />
            </div>
          )}
          <p className="font-body text-xs text-black/60">
            {baseGuesses ? 'Guess de base liés à ton compte ; les autres réglages sont propres à cet appareil.' : 'Réglages propres à cet appareil.'}
          </p>
        </div>
      </Section>

      {user && (
        <>
          <Separator />
          <NotificationsSection />
          <Separator />
          <div className="flex flex-col gap-2.5 p-4">
            {user.is_admin && (
              <Link to="/admin" onClick={onClose} className="flex min-h-11 items-center justify-center rounded-xl border-[3px] border-black bg-cubdle-yellow font-title text-sm font-extrabold">
                Admin
              </Link>
            )}
            <button type="button" onClick={onLogout} className="min-h-[3.25rem] rounded-2xl border-4 border-black bg-white font-title font-extrabold">
              Se déconnecter
            </button>
          </div>
        </>
      )}
    </>
  );
}
