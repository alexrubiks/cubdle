import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { EndlessSearch, Lives } from '../endless/EndlessUI';
import { ENDLESS_CONFIGS, answerOf } from '../endless/configs';
import { endlessGame } from '../../utils/endless';
import { joinList, placeLabel, shortNames, useKeyboardOpen, useSecondsLeft } from '../../utils/online';
import { GridBoard, QuizBoard } from './OnlineBoard';
import QuitButton from './QuitButton';
import SpectatorView from './SpectatorView';
import VersusOver from './VersusOver';
import VersusStage from './VersusStage';

const WIN_MS = 2600;
const ANSWER_MS = 2000; // réponse en grand ; le nom du jeu suivant attend qu'elle ait disparu

/** Ce qui vient de se passer, en une ligne sous la bande : la partie ne s'arrête pas entre les manches. */
function eventText(event, me, names, answerShown) {
  const mine = (id) => id === me;
  if (event.kind === 'first') {
    return mine(event.winner)
      ? `Trouvé en premier !${event.bonus ? ' Perfect, +1 vie' : ''}`
      : `${names[event.winner]} a trouvé ! Plus que ${event.seconds} s`;
  }
  const gone = event.gone.map((id) => names[id]);
  if (event.kind === 'left') return gone.length ? `${joinList(gone)} ${gone.length > 1 ? 'sont partis' : 'est parti'}` : null;
  const parts = answerShown ? [] : [`C'était ${event.answer}`];
  if (event.bonus?.some(mine)) parts.push('Perfect, +1 vie');
  if (event.passed) parts.push('Manche passée');
  else if (event.race) {
    if (event.winner === null) parts.push('Personne n\'a trouvé');
    else if (event.place && event.severalFinish) parts.push(`${mine(event.winner) ? 'Tu arrives' : `${names[event.winner]} arrive`} en ${placeLabel(event.place)}\u00a0!`);
    else parts.push(mine(event.winner) ? 'Tu gagnes la manche' : `${names[event.winner]} gagne la manche`);
  }
  if (event.sudden) parts.push('Mort subite !');
  if (event.gone.some(mine)) parts.push('Tu es éliminé·e !');
  else if (gone.length) parts.push(`${joinList(gone)} éliminé·e${gone.length > 1 ? 's' : ''}`);
  return parts.join(' · ');
}

/** Message posé sur le bas de la bande. (key : un nouveau message à chaque événement) */
function StageMessage({ text, ms }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  if (!visible || !text) return null;
  return (
    <p role="status" className="absolute -bottom-[25px] left-1/2 w-max max-w-[94%] -translate-x-1/2 rounded-[9px] bg-black px-3 py-1 text-center font-body text-[13px] font-bold text-white">
      {text}
    </p>
  );
}

/**
 * La réponse en grand dans la bande, pour qui n'a pas trouvé (même effet que le nom du jeu, cf. drawTitle).
 * Pas plus bas : elle cacherait la question de la manche suivante.
 */
function BigAnswer({ answer }) {
  const [visible, setVisible] = useState(true);
  if (!visible) return null;
  const lines = answer.split(', '); // Podium : un nom par ligne
  const longest = Math.max(...lines.map((line) => line.length));
  const rows = lines.length * (longest > 24 ? 2 : 1); // un nom long peut prendre deux lignes
  return (
    <div role="status" className="pointer-events-none absolute inset-0 flex items-center justify-center" style={{ containerType: 'size' }}>
      <p
        className="versus-answer max-w-[90%] text-center font-title font-bold leading-[1.1] text-white"
        style={{
          fontSize: `min(clamp(22px, ${(145 / longest).toFixed(1)}cqw, 64px), ${(80 / rows).toFixed(1)}cqh)`,
          animationDuration: `${ANSWER_MS}ms`,
        }}
        onAnimationEnd={() => setVisible(false)}
      >
        {lines.map((line) => <span key={line} className="block">{line}</span>)}
      </p>
    </div>
  );
}

/** Après une erreur : le champ se vide en rouge, on peut chercher mais pas valider. */
function LockBar({ until, duration }) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    let frame;
    const update = () => {
      const ms = Math.max(0, until - performance.now());
      setLeft(ms);
      if (ms > 0) frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [until]);
  if (!left) return null;
  return (
    <div className="pointer-events-none absolute inset-0.5 overflow-hidden rounded-[10px]" role="status">
      <span className="absolute inset-y-0 left-0 bg-cubdle-red/35" style={{ width: `${(100 * left) / duration}%` }} />
      <b className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md border-2 border-black bg-cubdle-red px-2 font-body text-[13px]">
        Bloqué {Math.ceil(left / 1000)} s
      </b>
    </div>
  );
}

/** Réponse choisie pendant le blocage : elle partira toute seule. En choisir une autre la remplace. */
function QueuedAnswer({ name, onCancel }) {
  return (
    <div role="status" className="flex max-w-full items-center gap-1 rounded-xl border-2 border-black bg-cubdle-yellow pl-3 font-body text-[13px]">
      <span className="min-w-0 truncate py-1.5"><b>{name}</b> part à la fin du blocage</span>
      <button
        type="button"
        aria-label={`Annuler ${name}`}
        onMouseDown={(e) => e.preventDefault()} // le clavier reste ouvert
        onClick={onCancel}
        className="flex h-9 w-9 shrink-0 items-center justify-center"
      >
        <X size={17} strokeWidth={4} />
      </button>
    </div>
  );
}

function RoundBar({ game, mine, found, hint }) {
  const seconds = useSecondsLeft(game.endsAt) ?? 0;
  const battle = game.settings.type === 'battle';
  return (
    <div className={`flex w-full max-w-md items-center justify-between gap-3 rounded-2xl border-4 border-black px-4 py-2 transition-colors duration-300 ${found ? 'bg-cubdle-green' : 'bg-[#FDFBD4]'}`}>
      <div className="flex min-w-0 flex-col">
        <span className="font-title text-lg font-extrabold leading-tight max-[425px]:text-base">Manche {game.round}</span>
        <span className="font-body text-[13px] leading-tight">
          {endlessGame(game.game).label}{hint && <> · Indice : <b>{hint}...</b></>}
        </span>
      </div>
      <span className={`font-title text-2xl font-extrabold tabular-nums ${game.hurry ? 'versus-hurry text-cubdle-red' : ''}`}>
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
      </span>
      {mine && (battle
        ? <Lives lives={mine.lives} max={game.settings.lives} lostAt={`l${mine.lives}`} />
        : <b className="shrink-0 font-title text-lg" aria-label={`${mine.wins} manches gagnées sur ${game.settings.target}`}>{mine.wins} / {game.settings.target}</b>)}
    </div>
  );
}

/** Essais de la manche qui vient de finir, avec la réponse de ceux qui ont trouvé à l'instant. */
const withLastAnswers = (players, event) => players.map((p) => (
  p.found || !event.found?.includes(p.user_id)
    ? p
    : { ...p, found: true, tries: p.tries && [...p.tries, { name: event.answer, good: true }] }
));

/** Versus : une partie en cours, puis son écran de fin. */
export default function VersusGame({ room, act, onQuit }) {
  const { game } = room;
  const me = room.players.find((p) => p.is_me)?.user_id;
  const over = game.status !== 'play';
  const [last, setLast] = useState(game);   // la dernière manche reste affichée pendant l'arrivée du vainqueur
  // Débrief : la manche finie reste affichée jusqu'au départ de la suivante, le même pour tous
  const [started, setStarted] = useState(game.round);
  const debrief = !over && game.round !== started;
  if (!over && !debrief && last !== game) setLast(game);
  useEffect(() => {
    if (!debrief) return undefined;
    const timer = setTimeout(() => setStarted(game.round), Math.max(0, (game.startsAt ?? 0) - performance.now()));
    return () => clearTimeout(timer);
  }, [debrief, game.round, game.startsAt]);
  const [done, setDone] = useState(over); // page rechargée après la partie : directement l'écran de fin
  const keyboardOpen = useKeyboardOpen(); // la bande se réduit pour lui laisser la place
  const [firstEvent] = useState(game.event?.id); // page rechargée : on ne remontre pas l'ancien message

  useEffect(() => {
    if (!over) return undefined;
    const timer = setTimeout(() => setDone(true), WIN_MS);
    return () => clearTimeout(timer);
  }, [over]);

  // Pas de ligne « Bonjour » au-dessus de la bande (cf. index.css)
  useEffect(() => {
    if (done) return undefined;
    document.body.classList.add('versus-playing');
    window.scrollTo(0, 0);
    return () => document.body.classList.remove('versus-playing');
  }, [done]);

  // Réponse choisie pendant un blocage : { round, name, answer }, envoyée dès qu'il se termine
  const [queued, setQueued] = useState(null);
  const waiting = !over && queued?.round === game.round ? queued : null;
  const blockedUntil = game.players.find((p) => p.user_id === me)?.blockedUntil ?? 0;
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => {
      setQueued(null);
      act('guess', { round: waiting.round, ...waiting.answer });
    }, Math.max(100, blockedUntil - performance.now()));
    return () => clearTimeout(timer);
  }, [waiting, blockedUntil, act]);

  if (over && done) return <VersusOver room={room} act={act} me={me} onQuit={onQuit} />;

  const round = over || debrief ? last : game;
  const mine = game.players.find((p) => p.user_id === me);
  const active = Boolean(mine) && mine.out === null && !mine.left && !mine.place;
  const race = game.settings.type === 'race';
  const event = game.event && game.event.id !== firstEvent ? { ...game.event, race, severalFinish: game.settings.finishers > 1 } : null;
  // (found absent : ancien serveur, la réponse reste dans la ligne sous la bande)
  const missed = event?.kind === 'round' && Boolean(event.answer) && event.found?.includes(me) === false;
  let watching = 'Tu regardes la partie : tu joueras à la prochaine.';
  if (mine?.place) watching = `Arrivé·e en ${placeLabel(mine.place)}\u00a0! Tu regardes la fin de la course.`;
  else if (mine) watching = 'Tu es éliminé·e : tu regardes la fin de la partie.';
  const { board } = round;
  const config = ENDLESS_CONFIGS[round.game];
  const found = debrief ? Boolean(game.event?.found?.includes(me)) : Boolean(mine?.found);
  const canPlay = active && !found && !over && !debrief;

  const guess = (item) => {
    const next = { round: game.round, name: config.search.name(item), answer: answerOf(config, item) };
    if (blockedUntil > performance.now()) {
      setQueued(next);
      return;
    }
    setQueued(null);
    act('guess', { round: next.round, ...next.answer })
      // Deux réponses coup sur coup : le blocage de la 1re n'était pas encore arrivé ici
      .then((result) => { if (result === 'blocked') setQueued(next); });
  };
  // Téléphone : la bande, la question et le champ restent visibles au-dessus du clavier
  const phone = () => window.matchMedia('(pointer: coarse), (max-width: 700px)').matches;

  return (
    <div className="flex flex-col items-center pb-10">
      <VersusStage game={game} shownRound={round.round} me={me} mini={keyboardOpen} answerMs={missed ? ANSWER_MS : 0}>
        {missed && <BigAnswer key={`answer-${event.id}`} answer={event.answer} />}
        {event && <StageMessage key={event.id} text={eventText(event, me, shortNames(game.players), missed)} ms={over ? 4000 : 3600} />}
      </VersusStage>
      {board && (
        <div className="mt-7 flex w-full flex-col items-center gap-3 px-5">
          <RoundBar game={round} mine={mine} found={found} hint={canPlay && typeof board.hint === 'string' ? board.hint : ''} />
          {config.Question && <config.Question question={board.question} />}
          {/* Le champ reste là quand on a trouvé : on garde la main (et le clavier) pour la manche suivante */}
          {active && !over && (
            <div className="flex w-full max-w-md justify-center md:max-w-4xl">
              <EndlessSearch
                source={config.search}
                excludeIds={board.exclude_ids ?? []}
                blocked={found || debrief}
                idle={found || debrief ? 'Manche suivante dans un instant…' : ''}
                resetKey={round.round}
                onPick={guess}
                onFocus={() => { if (phone()) window.scrollTo(0, 0); }}
              >
                {canPlay && mine.blockedUntil > 0 && <LockBar key={mine.blockedUntil} until={mine.blockedUntil} duration={mine.blockedFor} />}
              </EndlessSearch>
            </div>
          )}
          {canPlay && waiting && <QueuedAnswer name={waiting.name} onCancel={() => setQueued(null)} />}
          {!over && active && mine.found && <p className="text-center font-title text-lg font-extrabold text-white">{mine.bonus ? 'Perfect, +1 vie\u00a0!' : 'Trouvé\u00a0!'} Les autres cherchent encore.</p>}
          {!over && !active && (
            <p className="text-center font-body text-white">
              {watching}
            </p>
          )}
          {active ? (
            <div className="w-full max-w-sm md:w-3/4 md:max-w-[90.625rem]">
              {config.columns
                ? <GridBoard config={config} run={{ ...board, round: round.round }} starter={board.base_is_starter} />
                : <QuizBoard config={config} run={board} />}
            </div>
          ) : <SpectatorView key={round.round} players={debrief ? withLastAnswers(round.players, game.event) : round.players} />}
          <div className="mt-1.5 flex flex-wrap justify-center gap-2.5">
            {race && active && !over && !found && (
              <button
                type="button"
                disabled={debrief}
                aria-pressed={game.skipping}
                onMouseDown={(e) => e.preventDefault()} // on reste dans le champ
                onClick={() => act('skip', { round: game.round, on: !game.skipping })}
                className={`min-h-11 rounded-xl border-2 border-black px-4 font-body text-sm font-bold transition-transform active:scale-95 ${game.skipping ? 'bg-cubdle-yellow' : 'bg-white'}`}
              >
                Passer la manche {game.skips > 0 && <span className="text-black/60">{game.skips}/{game.skips_needed}</span>}
              </button>
            )}
            <QuitButton onQuit={onQuit} />
          </div>
        </div>
      )}
    </div>
  );
}
