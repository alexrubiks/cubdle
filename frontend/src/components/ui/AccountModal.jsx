import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Check } from 'lucide-react';
import Modal from './Modal';
import { API_URLS } from '../../utils';
import { validatePseudo, PSEUDO_MAX_LENGTH } from '../../utils/pseudo';
import UserBadge from './UserBadge';
import { usePreference } from '../../utils/preferences';
import { useUser } from '../../utils/userContext';
import { saveBaseGuesses } from '../../utils/baseGuesses';
import BaseGuessPicker from './BaseGuessPicker';

// Réglage à deux (ou plusieurs) choix, au style Cubdle
function PreferenceChoice({ label, value, options, onChange }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="font-body text-sm">{label}</span>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            aria-pressed={value === opt.value}
            className={`py-2 px-2 border-2 border-black rounded-xl font-title font-bold text-sm transition-colors ${
              value === opt.value ? 'bg-cubdle-yellow' : 'bg-white hover:bg-black/5'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// Préférences enregistrées dans le navigateur : visibles aussi sans être connecté
function Preferences() {
  const [gridPosition, setGridPosition] = usePreference('infiniteGridPosition');
  const { user, setBaseGuesses } = useUser();
  const baseGuesses = user?.base_guesses;
  const saveBase = (key) => async (id) => setBaseGuesses(await saveBaseGuesses({ [key]: id }));
  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-title font-bold text-black">Préférences</h3>
      <div className="bg-black/5 rounded-xl p-3 flex flex-col gap-3">
        {/* Guess de base : enregistré sur le compte (connecté seulement) */}
        {baseGuesses && (
          <>
            <BaseGuessPicker
              kind="cubeur"
              label="Guess de base : Cubeur"
              value={baseGuesses.cubeur}
              onChange={saveBase('cubeur_id')}
            />
            <BaseGuessPicker
              kind="competition"
              label="Guess de base : Compétition"
              value={baseGuesses.competition}
              onChange={saveBase('competition_id')}
            />
          </>
        )}
        <PreferenceChoice
          label="Mode infini : position de la partie"
          value={gridPosition}
          onChange={setGridPosition}
          options={[
            { value: 'bottom', label: "En bas de l'écran" },
            { value: 'top', label: 'Sous la recherche' },
          ]}
        />
        <p className="font-body text-xs text-black/50">
          {baseGuesses ? 'Guess de base liés à ton compte ; position de la partie propre à cet appareil.' : 'Réglages propres à cet appareil.'}
        </p>
      </div>
    </div>
  );
}

export default function AccountModal({ onClose, user, onLogin, onLogout, onUpdatePseudo }) {
  const [isEditing, setIsEditing] = useState(false);
  const [pseudoInput, setPseudoInput] = useState(user?.pseudo || "");
  const [error, setError] = useState(null);

  const handleSave = async () => {
    const { pseudo: trimmed, error: invalid } = validatePseudo(pseudoInput);
    if (invalid) {
      setError(invalid);
      return;
    }

    try {
      const token = localStorage.getItem("access_token");
      const res = await fetch(API_URLS.authUpdatePseudo, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ pseudo: trimmed }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Une erreur est survenue.");
        return;
      }

      onUpdatePseudo(data);
      setError(null);
      setIsEditing(false);
    } catch {
      setError("Impossible de contacter le serveur.");
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter") handleSave();
    if (e.key === "Escape") {
      setPseudoInput(user.pseudo);
      setIsEditing(false);
      setError(null);
    }
  };

  return (
    <Modal title="Mon compte" onClose={onClose}>
      <div className="flex flex-col gap-5">

        <div className="flex flex-col gap-2">

          {user && (
            <h3 className="font-title font-bold text-black">
              Compte WCA — <span className="font-normal">{user.wca_id}</span>
            </h3>
          )}

          {!user ? (
            <button
              onClick={onLogin}
              className="w-full py-3 bg-cubdle-yellow border-4 border-black rounded-xl font-title font-extrabold hover:opacity-90"
            >
              Se connecter avec la WCA
            </button>
          ) : null}
          {!user && <Preferences />}
          {user && (
            <div className="flex flex-col gap-3">

              <div className="bg-black/5 rounded-xl p-3 font-body text-sm">
                Connecté en tant que :
                <br />

                {isEditing ? (
                  <div className="flex items-center gap-2 mt-1">
                    <input
                      autoFocus
                      value={pseudoInput}
                      onChange={(e) => setPseudoInput(e.target.value)}
                      onKeyDown={handleKeyDown}
                      maxLength={PSEUDO_MAX_LENGTH}
                      className="flex-1 px-2 py-1 border-2 border-black rounded-lg font-bold text-sm"
                    />
                    <button
                      onClick={handleSave}
                      aria-label="Valider"
                      className="w-8 h-8 flex-shrink-0 rounded-full border-2 border-black bg-cubdle-yellow flex items-center justify-center hover:scale-105 transition-transform"
                    >
                      <Check size={16} strokeWidth={3} />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 mt-1">
                    <UserBadge creator={user.is_creator} supporter={user.is_supporter} endless={user.endless_badges} />
                    <span className="font-bold">{user.pseudo}</span>
                    <button
                      onClick={() => {
                        setPseudoInput(user.pseudo);
                        setIsEditing(true);
                      }}
                      aria-label="Modifier le pseudo"
                      className="hover:opacity-70"
                    >
                      <Pencil size={14} strokeWidth={2.5} />
                    </button>
                  </div>
                )}

                {error && (
                  <p className="text-red-600 text-xs mt-1">{error}</p>
                )}
              </div>

              <Preferences />

              {user.is_admin && (
                <Link
                  to="/admin"
                  onClick={onClose}
                  className="w-full py-2 text-center bg-cubdle-yellow border-2 border-black rounded-xl font-title font-bold text-sm"
                >
                  Admin
                </Link>
              )}

              <button
                onClick={onLogout}
                className="w-full py-3 bg-white border-4 border-black rounded-xl font-title font-extrabold"
              >
                Se déconnecter
              </button>

            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}