import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Heart, Infinity as InfinityIcon, Trophy, RotateCcw, Play, LogIn } from 'lucide-react';
import { API_URLS } from '../utils';
import CubdleLogo from '../components/ui/CubdleLogo';
import WordleGrid from '../components/ui/WordleGrid';
import ActionButtons from '../components/ui/ActionButtons';
import LeaderboardModal from '../components/ui/LeaderboardModal';
import HowToPlayModal from '../components/ui/HowToPlayModal';
import EndlessBoard from '../components/ui/EndlessBoard';
import { cubeurColumns } from '../components/games/cubeurColumns';
import {
  isLoggedIn, fetchEndlessState, startEndlessRun, guessEndless, buildEndlessShareText, plural,
} from '../utils/endless';

/*
 * Mode infini : une suite de cubeurs à deviner, 10 vies, le cubeur trouvé
 * devient la ligne de départ du suivant. Règles et API : core/endless.py.
 */

// Durées de l'enchaînement « cubeur trouvé → niveau suivant » (ms)
const FADE_AT = 1100;
const NEXT_LEVEL_AT = 1700;

const CARD = 'w-full rounded-2xl border-4 border-black bg-[#FDFBD4] p-5 max-[425px]:p-4';
const BIG_BUTTON = 'flex items-center justify-center gap-2 rounded-xl border-4 border-black px-5 py-3 font-title font-extrabold text-base max-[425px]:text-sm transition-transform hover:scale-105 active:scale-95 disabled:opacity-50 disabled:hover:scale-100';


// ─── Petits composants ──────────────────────────────────────────────────────

function EndlessNameCell({ guess }) {
  const style = guess.isFound
    ? 'bg-cubdle-green'
    : guess.isBase
    ? 'bg-cubdle-yellow'
    : 'bg-white';
  return (
    <div className={`relative h-12 w-[160px] ${style} border-4 border-black rounded-xl px-3 flex items-center min-w-0`}>
      {guess.isBase && (
        <span className="absolute -top-2 left-2 rounded bg-black px-1 font-title text-[0.5625rem] font-extrabold uppercase tracking-wide text-white">
          Départ
        </span>
      )}
      <span className="font-body font-medium text-xs text-black truncate">{guess.name}</span>
    </div>
  );
}

const columns = cubeurColumns.map((col) =>
  col.key === 'nom' ? { ...col, renderCell: (guess) => <EndlessNameCell guess={guess} /> } : col
);

function Lives({ lives, max, lostAt }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-0.5" aria-label={`${lives} vies sur ${max}`}>
      {Array.from({ length: max }, (_, i) => {
        const full = i < lives;
        return (
          <Heart
            // la clé change quand ce cœur vient d'être perdu : l'animation se rejoue
            key={i === lives ? `${i}-${lostAt}` : i}
            size={20}
            strokeWidth={2.5}
            className={`max-[425px]:w-4 max-[425px]:h-4 ${full ? 'text-black fill-cubdle-red' : 'text-black/30'} ${!full && i === lives && lostAt ? 'endless-shake' : ''}`}
          />
        );
      })}
    </div>
  );
}

function useCountdown(target, onDone) {
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(null);

  useEffect(() => {
    if (!target) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [target]);

  const ms = target ? new Date(target).getTime() - now : null;
  const reached = ms !== null && ms <= 0;

  // une seule fois par échéance : le parent recharge l'état (nouveau jeton)
  useEffect(() => {
    if (reached && fired.current !== target) {
      fired.current = target;
      onDone?.();
    }
  }, [reached, target, onDone]);

  if (ms === null) return null;
  const left = Math.max(0, ms);
  const m = String(Math.floor(left / 60000)).padStart(2, '0');
  const sec = String(Math.floor((left % 60000) / 1000)).padStart(2, '0');
  return `${m}:${sec}`;
}

function Tokens({ tokens, max, nextAt, onRefill }) {
  const left = useCountdown(nextAt, onRefill);
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="flex items-center gap-1.5" aria-label={`${tokens} jetons sur ${max}`}>
        {Array.from({ length: max }, (_, i) => (
          <span
            key={i}
            className={`h-4 w-4 rounded-full border-[3px] border-black ${i < tokens ? 'bg-cubdle-yellow' : 'bg-white/60'}`}
          />
        ))}
        <span className="ml-1 font-body text-xs font-bold text-black/70">
          {plural(tokens, 'jeton')} de partie
        </span>
      </div>
      {left && (
        <span className="font-body text-[0.6875rem] text-black/50">
          Prochain jeton dans <span className="font-bold tabular-nums">{left}</span>
        </span>
      )}
    </div>
  );
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };
  return (
    <button
      onClick={copy}
      className={`w-full py-2 border-2 border-black rounded-xl font-title font-bold text-sm transition-colors ${copied ? 'bg-cubdle-green' : 'bg-white hover:bg-black/5'}`}
    >
      {copied ? '✓ Copié !' : 'Copier'}
    </button>
  );
}


// ─── Recherche de cubeur (même fonctionnement que « Devine le cubeur ») ─────

function CubeurSearch({ excludeIds, disabled, onPick }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const inputRef = useRef(null);
  const dropdownRef = useRef(null);
  const exclude = excludeIds.join(',');
  const visible = disabled || query.length < 2 ? [] : results;

  useEffect(() => {
    if (disabled || query.length < 2) return undefined;
    const controller = new AbortController();
    fetch(`${API_URLS.cubeurs}search/?q=${encodeURIComponent(query)}&exclude_ids=${exclude}`, { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => { setResults(data); setSelectedIndex(-1); })
      .catch((err) => { if (err.name !== 'AbortError') console.error(err); });
    return () => controller.abort();
  }, [query, exclude, disabled]);

  useEffect(() => {
    function handleClickOutside(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) setResults([]);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // l'input se réactive après une proposition : on lui redonne le focus
  useEffect(() => {
    if (!disabled) inputRef.current?.focus();
  }, [disabled]);

  const pick = (cubeur) => {
    setQuery('');
    setResults([]);
    onPick(cubeur);
  };

  return (
    <div className="w-full md:w-1/2 relative" ref={dropdownRef}>
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm opacity-40 pointer-events-none">🔍</span>
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Ex : Jonathan Dammann…"
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSelectedIndex((i) => Math.min(i + 1, visible.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSelectedIndex((i) => Math.max(i - 1, -1));
          } else if (e.key === 'Enter' && selectedIndex >= 0) {
            e.preventDefault();
            pick(visible[selectedIndex]);
          }
        }}
        className={`${disabled ? 'opacity-50' : ''} w-full pl-9 pr-4 py-3 bg-white border-2 border-black rounded-xl font-body text-sm text-black placeholder:text-black/30 outline-none focus:border-cubdle-yellow transition-colors`}
      />
      {visible.length > 0 && (
        <ul role="listbox" className="absolute top-[calc(100%+4px)] left-0 right-0 bg-white border-2 border-black rounded-xl z-50 overflow-hidden list-none m-0 p-0 shadow-lg">
          {visible.map((c, i) => (
            <li
              key={c.id}
              role="option"
              aria-selected={i === selectedIndex}
              onMouseDown={() => !disabled && pick(c)}
              onMouseEnter={() => setSelectedIndex(i)}
              className={`flex items-center gap-3 px-4 py-2 cursor-pointer border-b border-black/10 last:border-b-0 transition-colors ${i === selectedIndex ? 'bg-cubdle-yellow/40' : 'hover:bg-cubdle-yellow/20'}`}
            >
              <span className="font-body text-sm font-medium flex-1 text-black">{c.first_name} {c.last_name}</span>
              <span className="font-body text-xs text-black/40">{c.wca_id}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}


// ─── Écrans ─────────────────────────────────────────────────────────────────

function LoginScreen() {
  return (
    <div className={`${CARD} flex flex-col items-center gap-4 text-center`}>
      <InfinityIcon size={40} strokeWidth={3} className="text-cubdle-red" />
      <p className="font-body text-sm text-black/80 leading-relaxed">
        Enchaîne les cubeurs à deviner sans t'arrêter : chaque cubeur trouvé te sert de point de départ
        pour le suivant, et ils sont de plus en plus durs. Tu as <strong>10 vies</strong>… jusqu'où iras-tu ?
      </p>
      <p className="font-body text-sm text-black/80">
        Le mode infini est réservé aux joueurs connectés.
      </p>
      <button
        onClick={() => { window.location.href = API_URLS.authWcaLogin; }}
        className={`${BIG_BUTTON} bg-cubdle-yellow`}
      >
        <LogIn size={18} strokeWidth={3} />
        Se connecter avec la WCA
      </button>
    </div>
  );
}

function Lobby({ state, onStart, onResume, starting, error, onRefill, onLeaderboard }) {
  const { tokens, max_tokens: maxTokens, next_token_at: nextAt, best, run } = state;
  const active = run?.status === 'active';

  return (
    <div className="flex flex-col gap-4 w-full">
      <div className={`${CARD} flex flex-col items-center gap-4 text-center`}>
        <div className="flex flex-col items-center">
          <span className="font-body text-xs uppercase tracking-wide text-black/50">Ton record</span>
          <span className="font-title font-extrabold text-3xl">
            {best ? best.found_count : '—'}
            {best && <span className="font-body text-sm font-bold text-black/50"> {best.found_count > 1 ? 'cubeurs' : 'cubeur'}</span>}
          </span>
        </div>

        {active ? (
          <div className="flex flex-col items-center gap-2">
            <button onClick={onResume} className={`${BIG_BUTTON} bg-cubdle-red`}>
              <Play size={18} strokeWidth={3} className="fill-black" />
              Reprendre la partie (niveau {run.level})
            </button>
            <button
              onClick={onStart}
              disabled={starting || tokens === 0}
              className="font-body text-xs font-bold text-black/60 underline underline-offset-2 hover:text-black disabled:opacity-40 disabled:no-underline"
            >
              Recommencer une partie (1 jeton)
            </button>
          </div>
        ) : (
          <button onClick={onStart} disabled={starting || tokens === 0} className={`${BIG_BUTTON} bg-cubdle-red`}>
            <Play size={18} strokeWidth={3} className="fill-black" />
            Lancer une partie
          </button>
        )}

        <Tokens tokens={tokens} max={maxTokens} nextAt={nextAt} onRefill={onRefill} />
        {error && <p className="font-body text-xs font-bold text-red-600">{error}</p>}
      </div>

      <div className={CARD}>
        <div className="mb-3 flex items-center justify-center gap-2">
          <Trophy size={20} strokeWidth={3} className="fill-cubdle-yellow" />
          <h2 className="font-title font-extrabold uppercase">Meilleurs joueurs</h2>
        </div>
        <EndlessBoard limit={5} compact />
        <button
          onClick={onLeaderboard}
          className="mt-2 w-full font-body text-xs font-bold text-black/60 underline underline-offset-2 hover:text-black"
        >
          Voir tout le classement
        </button>
      </div>
    </div>
  );
}

function GameOver({ run, previousBest, tokens, onRestart, onLobby, starting }) {
  const newRecord = run.found_count > 0 && run.found_count > (previousBest ?? 0);
  const answer = run.answer;

  return (
    <div className={`${CARD} flex flex-col items-center gap-4 text-center endless-pop`}>
      <span className="font-title font-extrabold text-xl uppercase">Partie terminée</span>

      {answer && (
        <div className="flex flex-col items-center gap-2">
          {answer.avatar_url && (
            <img src={answer.avatar_url} alt="" className="h-20 w-20 rounded-full border-4 border-black object-cover" />
          )}
          <span className="font-body text-sm text-black/70">
            Le cubeur à trouver était{' '}
            <a
              href={`https://www.worldcubeassociation.org/persons/${answer.wca_id}`}
              target="_blank"
              rel="noreferrer"
              className="font-bold text-black underline underline-offset-2"
            >
              {answer.name}
            </a>
          </span>
        </div>
      )}

      <div className="flex flex-col items-center">
        <span className="font-title font-extrabold text-4xl">{run.found_count}</span>
        <span className="font-body text-sm font-bold text-black/60">
          {run.found_count > 1 ? 'cubeurs trouvés' : 'cubeur trouvé'} · {plural(run.errors_total, 'erreur')}
        </span>
        {newRecord && (
          <span className="mt-2 rounded-lg border-2 border-black bg-cubdle-yellow px-2 py-0.5 font-title text-sm font-extrabold endless-pop">
            Nouveau record ! 🎉
          </span>
        )}
      </div>

      {run.chain?.length > 0 && (
        <p className="font-body text-xs text-black/60 leading-relaxed">
          <span className="font-bold">Ta chaîne : </span>{run.chain.join(' → ')}
        </p>
      )}

      <div className="flex w-full flex-col gap-2">
        <pre className="font-body text-sm text-black bg-black/5 rounded-xl p-3 whitespace-pre-wrap text-left">
          {buildEndlessShareText(run)}
        </pre>
        <CopyButton text={buildEndlessShareText(run)} />
      </div>

      <div className="flex w-full gap-2.5">
        <button onClick={onRestart} disabled={starting || tokens === 0} className={`${BIG_BUTTON} flex-1 bg-cubdle-red`}>
          <RotateCcw size={18} strokeWidth={3} />
          Rejouer
        </button>
        <button onClick={onLobby} className={`${BIG_BUTTON} flex-1 bg-white`}>
          Retour
        </button>
      </div>
      {tokens === 0 && <p className="font-body text-xs text-black/60">Plus de jeton : reviens dans un moment !</p>}
    </div>
  );
}


// ─── Page ───────────────────────────────────────────────────────────────────

export default function InfiniteMode() {
  const logged = isLoggedIn();
  const [state, setState] = useState(null);       // jetons, record, partie en cours
  const [loadError, setLoadError] = useState(null);
  const [needLogin, setNeedLogin] = useState(!logged);
  const [screen, setScreen] = useState('lobby');   // lobby | play | over
  const [run, setRun] = useState(null);            // partie affichée
  const [previousBest, setPreviousBest] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [levelUp, setLevelUp] = useState(null);    // { found, row, fading } pendant l'enchaînement
  const [flipLevel, setFlipLevel] = useState(null);
  const [lostAt, setLostAt] = useState(0);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showHowToPlay, setShowHowToPlay] = useState(false);
  const timers = useRef([]);

  const loadState = useCallback(() => {
    if (!isLoggedIn()) return;
    fetchEndlessState().then(({ ok, status, data }) => {
      if (status === 401) { setNeedLogin(true); return; }
      if (!ok) { setLoadError(data?.error ?? 'Impossible de charger le mode infini.'); return; }
      setState(data);
    });
  }, []);

  useEffect(() => {
    loadState();
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, [loadState]);

  const start = async () => {
    setBusy(true);
    setError(null);
    const { ok, status, data } = await startEndlessRun();
    setBusy(false);
    if (status === 401) { setNeedLogin(true); return; }
    if (!ok) {
      setError(data?.error ?? 'Impossible de lancer une partie.');
      if (data?.tokens !== undefined) setState((s) => ({ ...s, ...data }));
      setScreen('lobby');
      return;
    }
    setPreviousBest(state?.best?.found_count ?? 0);
    setState((s) => ({ ...s, tokens: data.tokens, next_token_at: data.next_token_at, run: data.run }));
    setRun(data.run);
    setFlipLevel(null);
    setScreen('play');
  };

  const resume = () => {
    setPreviousBest(state?.best?.found_count ?? 0);
    setRun(state.run);
    setScreen('play');
  };

  const guess = async (cubeur) => {
    if (busy || levelUp) return;
    setBusy(true);
    const { ok, status, data } = await guessEndless(cubeur.id);
    setBusy(false);
    if (status === 401) { setNeedLogin(true); return; }
    if (!ok) {
      setError(data?.error ?? 'Erreur pendant la proposition.');
      return;
    }
    setError(null);

    if (!data.correct) {
      setLostAt((n) => n + 1);
      setRun(data.run);
      if (data.run.status !== 'active') endRun(data.run);
      return;
    }

    // Cubeur trouvé : ligne verte + bandeau, les autres lignes s'effacent, puis niveau suivant
    setLevelUp({ found: data.found, row: { ...data.guess, isFound: true }, fading: false });
    timers.current.push(setTimeout(() => setLevelUp((l) => l && { ...l, fading: true }), FADE_AT));
    timers.current.push(setTimeout(() => {
      setLevelUp(null);
      setRun(data.run);
      if (data.run.status !== 'active') endRun(data.run);
      else setFlipLevel(data.run.level);
    }, NEXT_LEVEL_AT));
  };

  const endRun = (finished) => {
    setRun(finished);
    setScreen('over');
    loadState();  // jetons et record à jour
  };

  // ── Lignes de la grille ──
  let rows = [];
  if (run?.status === 'active' || levelUp) {
    const base = run?.base ? [{ ...run.base, isBase: true }] : [];
    const guesses = [...(run?.guesses ?? [])].reverse();  // la plus récente en haut
    rows = [...(levelUp ? [levelUp.row] : []), ...base, ...guesses];
  }

  const rowKey = (g) => (g.isFound ? `found-${g.id}` : g.isBase ? `base-${g.id}-${run?.level}` : `g-${g.id}`);
  const cellProps = (g, c) => {
    if (levelUp?.fading && !g.isFound) return { className: 'endless-fade-out' };
    if (g.isBase && flipLevel === run?.level) {
      return { className: 'tile-flip-intro', style: { animationDelay: `${c * 45}ms` } };
    }
    return null;
  };

  const header = (
    <div className="flex flex-col items-center">
      <Link to="/" className="flex items-center justify-center py-2 pt-6 md:pt-8 transition-transform hover:scale-105 active:scale-95">
        <CubdleLogo className="text-[4em] max-[360px]:text-[3.3em] md:text-[6em]" />
      </Link>
      <span className="mt-4 flex items-center gap-2 font-body text-2xl max-[360px]:text-xl text-white/80">
        <InfinityIcon size={28} strokeWidth={3} className="text-cubdle-red" />
        Mode infini
      </span>
    </div>
  );

  let body;
  if (needLogin) {
    body = <LoginScreen />;
  } else if (loadError) {
    body = <p className="font-body text-sm font-bold text-white text-center">{loadError}</p>;
  } else if (!state) {
    body = <p className="font-body text-sm text-white/70 text-center">Chargement...</p>;
  } else if (screen === 'over' && run) {
    body = (
      <GameOver
        run={run}
        previousBest={previousBest}
        tokens={state.tokens}
        starting={busy}
        onRestart={start}
        onLobby={() => setScreen('lobby')}
      />
    );
  } else if (screen === 'play' && run) {
    body = (
      <div className="flex w-full flex-col items-center gap-3">
        {/* Niveau + vies */}
        <div className="flex w-full max-w-md flex-col items-center gap-2 rounded-2xl border-4 border-black bg-[#FDFBD4] px-4 py-3">
          <div className="flex w-full items-center justify-between font-title font-extrabold">
            <span className="text-lg">Niveau {run.level}</span>
            <span className="font-body text-xs font-bold text-black/60">{plural(run.found_count, 'cubeur trouvé', 'cubeurs trouvés')}</span>
          </div>
          <Lives lives={run.lives} max={run.max_lives} lostAt={lostAt} />
        </div>

        {levelUp ? (
          <div className="endless-pop rounded-xl border-4 border-black bg-cubdle-green px-4 py-2 text-center font-title font-extrabold">
            Niveau {run.level} réussi ! C'était {levelUp.found.name} 🎉
            {run.lives < run.max_lives && <span className="ml-1 font-body text-sm">+1 ❤️</span>}
          </div>
        ) : (
          <>
            {run.hint && (
              <span className="font-body text-sm text-white/70">
                Indice : <span className="font-bold text-cubdle-yellow">{run.hint}...</span>
              </span>
            )}
            {run.base && run.guesses.length === 0 && (
              <span className="font-body text-xs text-white/70 text-center">
                Ton dernier cubeur trouvé sert de point de départ : ses cases sont comparées au nouveau cubeur.
              </span>
            )}
          </>
        )}

        <div className="flex w-full justify-center px-2 md:px-5">
          <CubeurSearch excludeIds={run.exclude_ids ?? []} disabled={busy || Boolean(levelUp)} onPick={guess} />
        </div>
        {error && <p className="font-body text-xs font-bold text-white">{error}</p>}

        {rows.length > 0 && (
          <div className="w-full px-1 md:px-5">
            <WordleGrid columns={columns} guesses={rows} rowKey={rowKey} cellProps={cellProps} />
          </div>
        )}
      </div>
    );
  } else {
    body = (
      <Lobby
        state={state}
        starting={busy}
        error={error}
        onStart={start}
        onResume={resume}
        onRefill={loadState}
        onLeaderboard={() => setShowLeaderboard(true)}
      />
    );
  }

  return (
    <div className="flex flex-col items-center px-5 pt-[clamp(8px,2vh,20px)] pb-8">
      <div className={`w-full ${screen === 'play' && !needLogin ? 'max-w-sm md:w-3/4 md:max-w-[90.625rem]' : 'max-w-md'} flex flex-col items-center gap-6`}>
        {header}
        {body}
        <ActionButtons
          onLeaderboard={() => setShowLeaderboard(true)}
          onHowToPlay={() => setShowHowToPlay(true)}
        />
      </div>

      {showLeaderboard && <LeaderboardModal initialGame="infini" onClose={() => setShowLeaderboard(false)} />}
      {showHowToPlay && <HowToPlayModal gameKey="infini" onClose={() => setShowHowToPlay(false)} />}
    </div>
  );
}
