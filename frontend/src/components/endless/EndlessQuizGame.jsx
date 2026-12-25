import { useCallback, useEffect, useRef, useState } from 'react';
import ActionButtons from '../ui/ActionButtons';
import LeaderboardModal from '../ui/LeaderboardModal';
import HowToPlayModal from '../ui/HowToPlayModal';
import {
  EndlessHeader, EndlessSearch, GameOver, GameTabs, Lives, Lobby, LoginScreen,
} from './EndlessUI';
import BadgeCelebration, { BadgeCatchUp } from './BadgeCelebration';
import { isLoggedIn, levelTitle, fetchEndlessState, startEndlessRun, guessEndless } from '../../utils/endless';

/*
 * Mode infini des jeux « question » (NR, Podium) : du plus récent au plus ancien, sans starter.
 * Règles : core/endless_nr.py et core/endless_podium.py.
 *
 * `config` : { game, search, answer(item), login, labels, howTo, Question, Board, PastLevel }
 *  - Question : { question }                      ce qu'il faut deviner
 *  - Board    : { run, finished }                 propositions du niveau (finished : niveau réussi)
 *  - PastLevel: { level }                         une ligne de l'historique
 */

const NEXT_LEVEL_AT = 1500; // temps d'affichage de la bonne réponse (ms)

/** Niveaux passés, le plus récent en haut. */
function PastLevels({ history, PastLevel }) {
  if (history.length === 0) return null;
  return (
    <ol className="flex w-full max-w-md flex-col divide-y divide-white/20">
      {[...history].reverse().map((level) => <li key={level.level} className="py-2"><PastLevel level={level} /></li>)}
    </ol>
  );
}

export default function EndlessQuizGame({ config }) {
  const { game, Question, Board, PastLevel } = config;
  const [state, setState] = useState(null);       // jetons, record, partie en cours
  const [loadError, setLoadError] = useState(null);
  const [needLogin, setNeedLogin] = useState(() => !isLoggedIn());
  const [screen, setScreen] = useState('lobby');  // lobby | play | over
  const [run, setRun] = useState(null);
  const [previousBest, setPreviousBest] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [won, setWon] = useState(null);           // { finished, lives } pendant l'enchaînement
  const [badge, setBadge] = useState(null);       // { tier, run, next } badge gagné, à fêter
  const [lostAt, setLostAt] = useState(0);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showHowToPlay, setShowHowToPlay] = useState(false);
  const timer = useRef(null);

  const loadState = useCallback(() => {
    if (!isLoggedIn()) return;
    fetchEndlessState(game)
      .then(({ ok, status, data }) => {
        if (status === 401) setNeedLogin(true);
        else if (!ok) setLoadError(data?.error ?? 'Impossible de charger le mode infini.');
        else setState(data);
      })
      .catch(() => setLoadError('Impossible de joindre le serveur, réessaie.'));
  }, [game]);

  useEffect(() => {
    loadState();
    return () => clearTimeout(timer.current);
  }, [loadState]);

  const play = (next) => {
    setPreviousBest(state?.best?.found_count ?? 0);
    setRun(next);
    setError(null);
    setScreen('play');
  };

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const { ok, status, data } = await startEndlessRun(game);
      if (status === 401) { setNeedLogin(true); return; }
      if (!ok) {
        setError(data?.error ?? 'Impossible de lancer une partie.');
        if (data?.tokens !== undefined) setState((s) => ({ ...s, ...data }));
        setScreen('lobby');
        return;
      }
      setState((s) => ({ ...s, tokens: data.tokens, next_token_at: data.next_token_at, run: data.run }));
      play(data.run);
    } catch {
      setError('Impossible de joindre le serveur, réessaie.');
    } finally {
      setBusy(false);
    }
  };

  const showRun = (next) => {
    setRun(next);
    if (next.status !== 'active') {
      setScreen('over');
      loadState();  // jetons et record à jour
    }
  };

  const guess = async (item) => {
    if (busy || won) return;
    setBusy(true);
    try {
      const { ok, status, data } = await guessEndless(game, config.answer(item));
      if (status === 401) { setNeedLogin(true); return; }
      if (!ok) { setError(data?.error ?? 'Erreur pendant la proposition.'); return; }
      setError(null);
      if (!data.finished) {  // erreur, ou bonne réponse mais niveau pas encore complet (Podium)
        if (!data.correct) setLostAt((n) => n + 1);
        showRun(data.run);
        return;
      }
      setWon({ finished: data.finished, lives: data.lives });
      const next = () => { setWon(null); showRun(data.run); };
      // Nouveau badge : on le fête d'abord, la partie reprend à « Continuer »
      timer.current = setTimeout(
        data.new_badge ? () => setBadge({ tier: data.new_badge, run: data.run, next }) : next,
        NEXT_LEVEL_AT,
      );
    } catch {
      setError('Impossible de joindre le serveur, réessaie.');
    } finally {
      setBusy(false);
    }
  };

  let body;
  if (needLogin) {
    body = (
      <LoginScreen>{config.login}</LoginScreen>
    );
  } else if (loadError) {
    body = <p className="font-body text-sm font-bold text-white text-center">{loadError}</p>;
  } else if (!state) {
    body = <p className="font-body text-sm text-white/70 text-center">Chargement...</p>;
  } else if (screen === 'over' && run) {
    body = (
      <GameOver
        run={run}
        labels={config.labels}
        previousBest={previousBest}
        state={state}
        starting={busy}
        onRestart={start}
        onLobby={() => setScreen('lobby')}
        onLeaderboard={() => setShowLeaderboard(true)}
        onRefill={loadState}
      >
        {(run.history.length > 0 || run.question) && (
          <>
            {run.question && (
              <div className="flex w-full max-w-md flex-col gap-3">
                <Question question={run.question} />
                <Board run={run} />
              </div>
            )}
            <PastLevels history={run.history} PastLevel={PastLevel} />
          </>
        )}
      </GameOver>
    );
  } else if (screen === 'play' && run) {
    body = (
      <div className="flex w-full flex-col items-center gap-3">
        <div className={`flex w-full max-w-md items-center justify-between gap-3 rounded-2xl border-4 border-black px-4 py-2 transition-colors duration-300 ${won ? 'bg-cubdle-green' : 'bg-[#FDFBD4]'}`}>
          <span className="font-title text-lg font-extrabold leading-tight max-[425px]:text-base">
            {levelTitle(run.level, Boolean(won))}
          </span>
          <Lives lives={won ? won.lives : run.lives} max={run.max_lives} lostAt={lostAt} />
        </div>

        <Question question={run.question} />

        <div className="flex w-full justify-center">
          <EndlessSearch source={config.search} excludeIds={run.exclude_ids ?? []} blocked={busy || Boolean(won)} onPick={guess} />
        </div>
        {error && <p className="font-body text-xs font-bold text-white">{error}</p>}

        <div className="w-full max-w-md"><Board run={run} finished={won?.finished} /></div>
        <div className="flex w-full justify-center"><PastLevels history={run.history} PastLevel={PastLevel} /></div>
      </div>
    );
  } else {
    body = (
      <Lobby
        game={game}
        state={state}
        starting={busy}
        error={error}
        onStart={start}
        onResume={() => play(state.run)}
        onRefill={loadState}
        onLeaderboard={() => setShowLeaderboard(true)}
      />
    );
  }

  return (
    <div className="flex flex-col items-center px-5 pt-[clamp(8px,2vh,20px)] pb-8">
      <div className={`w-full ${screen === 'over' ? 'max-w-sm sm:max-w-2xl' : screen === 'play' ? 'max-w-2xl' : 'max-w-md'} flex flex-col items-center gap-6`}>
        <EndlessHeader />
        {(needLogin || screen === 'lobby') && <GameTabs current={game} />}
        {body}
        <ActionButtons
          onLeaderboard={() => setShowLeaderboard(true)}
          onHowToPlay={() => setShowHowToPlay(true)}
        />
      </div>

      {screen === 'lobby' && <BadgeCatchUp badges={state?.badges_to_celebrate} />}
      {badge && (
        <BadgeCelebration game={game} tier={badge.tier} run={badge.run} onClose={() => { setBadge(null); badge.next(); }} />
      )}
      {showLeaderboard && <LeaderboardModal initialGame="infini" initialEndless={game} onClose={() => setShowLeaderboard(false)} />}
      {showHowToPlay && <HowToPlayModal gameKey={config.howTo} onClose={() => setShowHowToPlay(false)} />}
    </div>
  );
}
