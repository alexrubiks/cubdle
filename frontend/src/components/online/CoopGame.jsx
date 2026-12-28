import { useEffect, useMemo, useRef, useState } from 'react';
import { EndlessSearch, Lives } from '../endless/EndlessUI';
import { ENDLESS_CONFIGS, answerOf } from '../endless/configs';
import { levelTitle } from '../../utils/endless';
import { GONE_CUBE, shortNames, useStartAtTop } from '../../utils/online';
import CoopOver from './CoopOver';
import { FinishedBoard, GridBoard, QuizBoard } from './OnlineBoard';
import { OnlineHeader } from './OnlineUI';
import Proposals from './Proposals';
import QuitButton from './QuitButton';

const VERDICT_MS = { sent: 800, rejected: 1100 };
const WON_MS = 1600;

/**
 * Le serveur envoie directement le résultat. On montre d'abord la proposition « Envoyé ! » ou « Refusé »,
 * puis le niveau réussi, et seulement après le nouvel état.
 * Renvoie [partie affichée, étape en cours ({ step: 'verdict' | 'won', event } ou null)].
 */
function useStaged(game) {
  const [shown, setShown] = useState(game);
  const [stage, setStage] = useState(null);
  const latest = useRef(game);

  if (!stage && shown !== game) {
    if (game.event && game.event.id !== shown.event?.id) setStage({ step: 'verdict', event: game.event });
    else setShown(game);
  }
  useEffect(() => { latest.current = game; }, [game]);
  useEffect(() => {
    if (!stage) return undefined;
    const { step, event } = stage;
    const levelWon = event.correct && Boolean(event.finished || event.guess);
    const next = () => {
      if (step === 'verdict' && levelWon) {
        setStage({ step: 'won', event });
        return;
      }
      // Cet événement est passé, même si un autre est arrivé entre-temps (il sera montré ensuite)
      const now = latest.current;
      setShown(now.event?.id === event.id ? now : { ...now, event });
      setStage(null);
    };
    const timer = setTimeout(next, step === 'verdict' ? VERDICT_MS[event.kind] : WON_MS);
    return () => clearTimeout(timer);
  }, [stage]);
  return [shown, stage];
}

/** Coopération : une partie en cours, puis son écran de fin. */
export default function CoopGame({ room, act, onQuit }) {
  useStartAtTop();
  const [run, stage] = useStaged(room.game);
  const [lost, setLost] = useState({ lives: run.lives, at: 0 }); // rejoue l'animation du cœur perdu
  if (lost.lives !== run.lives) setLost({ lives: run.lives, at: lost.at + (run.lives < lost.lives) });
  const topRef = useRef(null);
  const config = ENDLESS_CONFIGS[run.game];

  // Auteur d'une proposition : { avatar, name }, même s'il est parti depuis
  const authors = useMemo(() => {
    const short = shortNames(room.players);
    return new Map(room.players.map((p) => [p.user_id, { avatar: p.avatar, name: short[p.user_id] }]));
  }, [room.players]);
  const authorOf = (id) => authors.get(id) ?? { avatar: GONE_CUBE, name: 'Joueur parti' };

  if (run.status !== 'active') {
    return (
      <CoopOver room={room} act={act} onQuit={onQuit} run={run} config={config}>
        <FinishedBoard config={config} run={run} />
      </CoopOver>
    );
  }

  const { event } = stage ?? {};
  const won = stage?.step === 'won';
  const starter = run.awaiting_starter;
  const propose = (item) => act('propose', { level: run.level, starter, ...answerOf(config, item) });
  // Téléphone : une fois le clavier ouvert, le niveau et les propositions restent visibles
  const onFocus = () => {
    if (window.matchMedia('(pointer: coarse)').matches) {
      setTimeout(() => topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 350);
    }
  };

  return (
    <div className="flex flex-col items-center px-5 pb-10">
      <OnlineHeader title={null} />
      <div ref={topRef} className="mt-3 flex w-full max-w-sm scroll-mt-2 flex-col items-center gap-3 md:w-3/4 md:max-w-[90.625rem]">
        <div className={`flex min-h-[56px] w-full max-w-md items-center justify-between gap-3 rounded-2xl border-4 border-black px-4 py-2 transition-colors duration-300 ${won ? 'bg-cubdle-green' : 'bg-[#FDFBD4]'}`}>
          <div className="flex min-w-0 flex-col">
            <span className="font-title text-lg font-extrabold leading-tight max-[425px]:text-base">
              {starter ? 'Votre starter' : levelTitle(run.level, won)}
            </span>
            {starter && <span className="font-body text-xs text-black/60">Votre premier essai est gratuit</span>}
            {!won && typeof run.hint === 'string' && run.hint && (
              <span className="font-body text-xs text-black/60">Indice : <b className="text-black">{run.hint}...</b></span>
            )}
          </div>
          <Lives lives={won ? event.lives : run.lives} max={run.max_lives} lostAt={lost.at} />
        </div>

        {config.Question && <config.Question question={run.question} />}

        <div className="flex w-full justify-center">
          <EndlessSearch
            source={starter ? { ...config.search, placeholder: 'Propose un starter' } : config.search}
            excludeIds={run.exclude_ids ?? []}
            blocked={Boolean(stage)}
            resetKey={run.level}
            onPick={propose}
            onFocus={onFocus}
          />
        </div>

        <Proposals
          proposals={won ? [] : run.proposals}
          verdict={stage?.step === 'verdict' ? event : null}
          voters={run.voters}
          authorOf={authorOf}
          blocked={Boolean(stage)}
          onVote={(id, yes) => act('vote', { id, yes })}
        />
        {!stage && run.proposals.length === 0 && run.level === 1 && run.guesses.length === 0 && (
          <p className="text-center font-body text-sm text-white">Cherche un nom pour lancer un vote.</p>
        )}

        <div className="w-full">
          {config.columns
            ? <GridBoard config={config} run={run} starter={run.level === 1} found={won ? event.guess : null} />
            : <QuizBoard config={config} run={run} finished={won ? event.finished : null} />}
        </div>
        <QuitButton onQuit={onQuit} />
      </div>
    </div>
  );
}
