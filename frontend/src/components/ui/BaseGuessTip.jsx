import { X } from 'lucide-react';
import { useUser } from '../../utils/userContext';
import { usePreference } from '../../utils/preferences';
import { BASE_GUESS_TIP_MIN_DAYS } from '../../utils/baseGuesses';

/**
 * Astuce sous la barre de recherche, pour les joueurs réguliers qui n'ont pas encore
 * de guess de base pour ce jeu. La croix la cache pour de bon (Cubeur et Compétition).
 */
export default function BaseGuessTip({ game }) {
  const { user, openSettings } = useUser();
  const [dismissed, setDismissed] = usePreference('baseGuessTipDismissed');

  if (dismissed || !user?.base_guesses) return null;
  if ((user.days_played ?? 0) <= BASE_GUESS_TIP_MIN_DAYS) return null;
  if (user.base_guesses[game]) return null;

  return (
    <div className="w-full md:w-1/2 flex items-start justify-center gap-2 font-body text-xs text-white/80">
      <span className="text-center">
        Astuce : tu peux{' '}
        <button type="button" onClick={openSettings} className="font-bold text-cubdle-yellow underline underline-offset-2 hover:opacity-80">
          régler un guess de base
        </button>{' '}
        pour ne plus le retaper.
      </span>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Ne plus afficher cette astuce"
        className="shrink-0 mt-px hover:opacity-70"
      >
        <X size={14} strokeWidth={3} />
      </button>
    </div>
  );
}
