import { Check, X } from 'lucide-react';
import PlayerCube from '../profile/PlayerCube';

/** Pour qui regarde un Versus : les essais de chacun dans la manche en cours, le dernier en premier. */
export default function SpectatorView({ players }) {
  const playing = players.filter((p) => p.out === null && !p.left && !p.place);
  return (
    <ul className="m-0 grid w-full max-w-md list-none gap-2.5 p-0 md:max-w-4xl md:grid-cols-2" aria-label="Essais des joueurs">
      {playing.map((p) => (
        <li
          key={p.user_id}
          className={`flex min-w-0 flex-col gap-1.5 rounded-xl border-4 border-black px-3 py-2 font-body text-sm transition-colors duration-300 ${p.found ? 'bg-cubdle-green' : 'bg-[#FDFBD4]'}`}
        >
          <div className="flex items-center gap-2 font-bold">
            <PlayerCube cube={p.avatar} size={24} />
            <span className="min-w-0 truncate">{p.pseudo}</span>
            {p.found && <span className="ml-auto shrink-0">{p.errors ? 'Trouvé\u00a0!' : 'Perfect\u00a0!'}</span>}
          </div>
          {p.tries?.length ? (
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
              {[...p.tries].reverse().map((t, i) => (
                <li
                  key={p.tries.length - i}
                  className={`endless-pop flex min-w-0 max-w-full items-center gap-1 rounded-lg border-2 border-black px-2 py-0.5 text-[13px] ${t.good ? 'bg-white font-bold' : 'bg-cubdle-red'}`}
                >
                  {t.good
                    ? <Check size={14} strokeWidth={4} className="shrink-0" aria-label="Bonne réponse" />
                    : <X size={14} strokeWidth={4} className="shrink-0" aria-label="Erreur" />}
                  <span className="truncate">{t.name}</span>
                </li>
              ))}
            </ul>
          ) : !p.found && <span className="text-[13px] text-black/50">Cherche encore…</span>}
        </li>
      ))}
    </ul>
  );
}
