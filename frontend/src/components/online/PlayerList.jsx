import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import PlayerCube from '../profile/PlayerCube';
import { useUser } from '../../utils/userContext';

/** Joueurs du salon : un clic ouvre le profil. Le créateur peut en retirer un : la croix demande une confirmation. */
export default function PlayerList({ players, canKick, onKick }) {
  const [asking, setAsking] = useState(null);
  const { openProfile } = useUser();

  useEffect(() => {
    if (asking === null) return undefined;
    const timer = setTimeout(() => setAsking(null), 3000);
    return () => clearTimeout(timer);
  }, [asking]);

  const press = (player) => {
    if (asking !== player.user_id) {
      setAsking(player.user_id);
      return;
    }
    setAsking(null);
    onKick(player.user_id);
  };

  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {players.map((p) => (
        <li key={p.user_id} className={`flex min-h-[34px] items-center gap-2 font-body text-sm font-bold ${p.connected ? '' : 'opacity-40'}`}>
          <button
            type="button"
            disabled={p.user_id < 0} // joueur simulé : pas de profil
            onClick={() => openProfile(p.user_id)}
            className="flex min-h-[34px] min-w-0 items-center gap-2 text-left enabled:hover:underline"
          >
            <PlayerCube cube={p.avatar} size={26} />
            <span className="truncate">{p.pseudo}</span>
          </button>
          {p.is_host && <span role="img" aria-label="Créateur du salon" title="Créateur du salon">👑</span>}
          {p.wins > 0 && <span className="ml-auto shrink-0 text-[13px] font-medium">{p.wins} 🏆</span>}
          {canKick && !p.is_me && (
            <button
              type="button"
              onClick={() => press(p)}
              aria-label={`${asking === p.user_id ? 'Confirmer : virer' : 'Virer'} ${p.pseudo}`}
              className={`shrink-0 ${p.wins > 0 ? '' : 'ml-auto'} ${asking === p.user_id
                ? 'h-[30px] whitespace-nowrap rounded-lg border-2 border-black bg-cubdle-red px-2 text-xs'
                : 'flex h-9 w-9 -my-1 items-center justify-center text-cubdle-red'}`}
            >
              {asking === p.user_id ? 'Virer ?' : <X size={20} strokeWidth={4} />}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
