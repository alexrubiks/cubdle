import { useEffect, useState } from 'react';
import { Eye, EyeOff, Play } from 'lucide-react';
import CompBadge from './CompBadge';
import CompBoard from './CompBoard';
import { phaseText } from '../../utils/comps';

const CARD = 'flex w-full flex-col items-center gap-4 rounded-2xl border-4 border-black bg-[#FDFBD4] p-5 text-center max-[425px]:p-4';

/** Recharge l'état à l'ouverture ou à la fermeture (setTimeout est limité à 24 jours : largement assez). */
function useReloadAt(date, onReload) {
  useEffect(() => {
    if (!date) return undefined;
    const id = setTimeout(onReload, Math.max(1000, new Date(date) - Date.now() + 1000));
    return () => clearTimeout(id);
  }, [date, onReload]);
}

/** Avant de jouer, ou entre deux journées. */
export function CompLobby({ state, onPlay, onReload }) {
  useReloadAt(state.changes_at, onReload);
  const open = state.phase === 'open';
  const over = state.phase === 'over';

  return (
    <div className="flex w-full flex-col gap-4">
      <div className={CARD}>
        <CompBadge badge={{ ...state, tier: 1 }} className="h-24 w-24" />
        {over ? (
          <p className="font-body text-sm">La compétition est finie, et tu n'as pas joué.</p>
        ) : (
          <>
            <p className="font-body text-sm leading-relaxed">
              Devine les <b>{state.total} autres inscrits</b>, du plus connu au moins connu. Ton point de départ, c'est toi !
            </p>
            {open ? (
              <>
                <button
                  type="button"
                  onClick={onPlay}
                  className="flex items-center justify-center gap-2 rounded-xl border-4 border-black bg-cubdle-blue px-5 py-3 font-title text-base font-extrabold transition-transform hover:scale-105 active:scale-95"
                >
                  <Play size={18} strokeWidth={3} className="fill-black" />
                  {state.played ? `Reprendre (niveau ${state.run.level})` : 'Jouer'}
                </button>
                <p className="font-body text-xs text-black/60"><b>Un seul essai</b>, {phaseText(state)}.</p>
              </>
            ) : (
              <p className="font-title text-lg font-extrabold first-letter:uppercase">
                {state.phase === 'paused' ? `Le jeu ${phaseText(state)}` : phaseText(state)}
              </p>
            )}
          </>
        )}
      </div>
      <CompBoard id={state.id} />
    </div>
  );
}

/** Partie finie : perdue, tout trouvé, ou arrêtée par la fin de la compétition. `children` : la partie rejouée. */
export function CompOver({ state, run, children }) {
  const [showGame, setShowGame] = useState(false);
  const completed = run.status === 'completed';
  const { answer } = run;

  return (
    <div className="flex w-full flex-col items-center gap-4">
      <div className={`${CARD} endless-pop max-w-md`}>
        <CompBadge badge={{ ...state, tier: completed ? 2 : 1 }} className="h-24 w-24" />
        <p className="font-title text-3xl font-extrabold">{run.found_count} <span className="text-lg text-black/50">/ {state.total} trouvés</span></p>
        {completed && <p className="font-body text-sm">Incroyable, tu as trouvé tout le monde !</p>}
        {answer && (
          <div className="flex items-center justify-center gap-4">
            <div>
              <p className="font-body text-sm text-black/60">
                {run.status === 'active' ? 'La compétition est finie. Il fallait trouver :' : 'Il fallait trouver :'}
              </p>
              <a
                href={`https://www.worldcubeassociation.org/persons/${answer.wca_id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-title text-xl font-extrabold hover:underline"
              >
                {answer.name}
              </a>
            </div>
            {answer.avatar_url && (
              <img
                src={answer.avatar_url}
                alt=""
                className="h-24 w-[4.5rem] shrink-0 rounded-xl border-4 border-black object-cover"
                onError={(e) => { e.currentTarget.style.display = 'none'; }}
              />
            )}
          </div>
        )}
      </div>
      <div className="w-full max-w-md"><CompBoard id={state.id} refresh={run.found_count} /></div>
      {children && (
        <button
          type="button"
          onClick={() => setShowGame((v) => !v)}
          className="flex items-center gap-2 rounded-full border-2 border-black bg-white px-4 py-1.5 font-body text-sm font-bold transition-transform hover:scale-105 active:scale-95"
        >
          {showGame ? <EyeOff size={16} strokeWidth={2.5} /> : <Eye size={16} strokeWidth={2.5} />}
          {showGame ? 'Masquer la partie' : 'Afficher la partie'}
        </button>
      )}
      {showGame && children}
    </div>
  );
}
