import PlayerBadges from '../profile/PlayerBadges';
import { useUser } from '../../utils/userContext';

/**
 * Un joueur dans un classement : badges et pseudo.
 * Toute la ligne ouvre son profil au clic ; le pseudo est un vrai bouton, pour le clavier.
 */
export default function PlayerName({ player, crowned = false, children }) {
  const { openProfile } = useUser();
  return (
    <div className="flex min-w-0 flex-col">
      <span className="flex min-h-6 min-w-0 items-center gap-1.5 font-bold max-[425px]:text-xs">
        <PlayerBadges badges={player.badges} crowned={crowned} />
        {/* leading-tight : truncate coupe tout ce qui dépasse, y compris le bas des g, j, p, y */}
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); openProfile(player.user_id); }}
          className="truncate pt-px text-left leading-tight"
        >
          {player.pseudo}
        </button>
      </span>
      {children}
    </div>
  );
}
