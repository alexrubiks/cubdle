import { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import PlayerName from '../ui/PlayerName';
import { fetchCompLeaderboard } from '../../utils/comps';
import { useUser } from '../../utils/userContext';

/** Classement d'une compétition, visible par ses inscrits uniquement. Changer `refresh` le recharge. */
export default function CompBoard({ id, refresh }) {
  const [board, setBoard] = useState(null);
  const [failed, setFailed] = useState(false);
  const { openProfile } = useUser();

  useEffect(() => {
    let cancelled = false;
    fetchCompLeaderboard(id)
      .then(({ ok, data }) => { if (!cancelled) { if (ok) setBoard(data); setFailed(!ok); } })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [id, refresh]);

  let message = null;
  if (failed) message = 'Classement indisponible.';
  else if (!board) message = 'Chargement...';
  else if (board.rows.length === 0) message = 'Personne n\'a encore joué. À toi !';

  return (
    <section className="w-full rounded-2xl border-4 border-black bg-[#FDFBD4] p-5 max-[425px]:p-4">
      <div className="mb-3 flex items-center justify-center gap-2">
        <Trophy size={20} strokeWidth={3} className="fill-cubdle-yellow" />
        <h2 className="font-title font-extrabold uppercase">Classement</h2>
      </div>
      {message && <p className="py-2 text-center font-body text-sm text-black/50">{message}</p>}
      {!message && board.rows.map((row) => (
        <div
          key={row.user_id}
          onClick={() => openProfile(row.user_id)}
          className={`mb-1.5 flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-1.5 font-body transition-colors hover:bg-cubdle-yellow/30 ${row.is_me ? 'bg-cubdle-yellow/50 ring-2 ring-inset ring-black' : 'bg-black/5'}`}
        >
          <div className="flex min-w-0 items-center gap-3 max-[425px]:gap-2">
            <span className="w-6 shrink-0 text-center font-title font-extrabold">{row.rank}</span>
            <PlayerName player={row} />
          </div>
          <span className="shrink-0 font-title font-extrabold">
            {row.found_count}<span className="font-body text-xs font-bold text-black/50"> / {board.total}</span>
          </span>
        </div>
      ))}
      <p className="mt-2 text-center font-body text-xs text-black/50">Visible seulement par les inscrits de la compétition.</p>
    </section>
  );
}
