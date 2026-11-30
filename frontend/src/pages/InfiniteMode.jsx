import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Heart, Infinity as InfinityIcon, Trophy, RotateCcw, Play, LogIn, ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { API_URLS, isHomonym } from '../utils';
import CubdleLogo from '../components/ui/CubdleLogo';
import WordleGrid from '../components/ui/WordleGrid';
import ActionButtons from '../components/ui/ActionButtons';
import LeaderboardModal from '../components/ui/LeaderboardModal';
import HowToPlayModal from '../components/ui/HowToPlayModal';
import EndlessBoard from '../components/ui/EndlessBoard';
import TokenStack, { Coins } from '../components/ui/TokenStack';
import { useCountdown } from '../utils/useCountdown';
import { usePreference } from '../utils/preferences';
import { ShareBlock } from '../components/ui/VictoryCard';
import { cubeurColumns } from '../components/games/cubeurColumns';
import {
  isLoggedIn, fetchEndlessState, startEndlessRun, guessEndless, buildEndlessShareText, levelReached,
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
    : guess.isBase || guess.isStarter
    ? 'bg-cubdle-yellow'
    : 'bg-white';
  const tag = guess.isStarter ? 'Starter' : guess.isBase ? 'Départ' : null;
  return (
    <div className={`relative h-12 w-[10rem] ${style} border-4 border-black rounded-xl px-3 flex items-center min-w-0`}>
      {tag && (
        <span className="absolute -top-2 left-2 rounded bg-black px-1 font-title text-[0.5625rem] font-extrabold uppercase tracking-wide text-white">
          {tag}
        </span>
      )}
      <span className="font-body font-medium text-xs text-black truncate">{guess.name}</span>
    </div>
  );
}

const columns = cubeurColumns.map((col) =>
  col.key === 'nom' ? { ...col, renderCell: (guess) => <EndlessNameCell guess={guess} /> } : col
);

// Hauteurs fixes de la grille (RubikCell h-12 + gap-y-1) pour placer le départ en bas de l'écran
const ROW_H = 52;
// En-tête + 4 px (mb-1 de la bande d'en-tête de WordleGrid, place du badge Départ)
const GRID_HEADER_H = 60;
// Marge sous le départ (au-dessus du clavier) : ajustée sur téléphone, ~1/3 de case de moins qu'au départ
const BOTTOM_GAP = 8;
// Sous cette hauteur visible (téléphone, tablette en paysage avec le clavier), affichage compact
const COMPACT_BELOW = 600;
// Place laissée à la barre de défilement horizontale de la zone de jeu (ordinateur)
const SCROLLBAR_ALLOWANCE = 12;
// Hauteur minimale de la zone de jeu (px)
const MIN_GRID_HEIGHT = 160;

/** Lignes d'un niveau, empilées vers le haut : cubeur trouvé, propositions (récente en haut), départ en bas. */
function stackRows(rows, level, prefix) {
  const flagged = rows.map((r) => ({
    ...r,
    isBase: r.kind === 'base',
    isStarter: r.kind === 'base' && level === 1,  // le départ du niveau 1, c'est le starter
    isFound: r.kind === 'found',
    key: `${prefix}-${level}-${r.kind}-${r.id}`,
  }));
  const found = flagged.filter((r) => r.isFound);
  const base = flagged.filter((r) => r.isBase);
  const guesses = flagged.filter((r) => !r.isFound && !r.isBase).reverse();
  return [...found, ...guesses, ...base];
}

function levelLabel(level, detail = null) {
  return { fullRow: true, key: `label-${level}`, className: 'pt-3 pb-1', content: (
    <span className="font-body text-xs font-bold text-white/70">
      Niveau {level}{detail ? ` · ${detail}` : ''}
    </span>
  ) };
}

/**
 * Lignes d'un niveau passé, sans son départ (doublon avec le cubeur trouvé du niveau d'en dessous) :
 * nombre de lignes = nombre d'essais. Sauf au niveau 1, dont le départ est le starter :
 * il reste tout en bas de la pile, marqué « Starter ».
 */
function pastLevelRows(rows, level, prefix, { dim, lost = false }) {
  const kept = level === 1 ? rows : rows.filter((r) => r.kind !== 'base');
  return [
    levelLabel(level, lost ? 'perdu' : null),
    ...stackRows(kept, level, prefix).map((r) => ({ ...r, dim })),
  ];
}

/** Niveaux terminés, le plus récent en haut. */
function historyRows(history, { dim = true } = {}) {
  return [...history].reverse().flatMap((lvl) => pastLevelRows(lvl.rows, lvl.level, 'h', { dim }));
}

function Lives({ lives, max, lostAt }) {
  return (
    <div className="flex shrink-0 items-center justify-center gap-0.5 max-[425px]:gap-px" aria-label={`${lives} vies sur ${max}`}>
      {Array.from({ length: max }, (_, i) => {
        const full = i < lives;
        return (
          <Heart
            // la clé change quand ce cœur vient d'être perdu : l'animation se rejoue
            key={i === lives ? `${i}-${lostAt}` : i}
            size={20}
            strokeWidth={2.5}
            className={`max-[425px]:h-3.5 max-[425px]:w-3.5 ${full ? 'text-black fill-cubdle-red' : 'text-black/30'} ${!full && i === lives && lostAt ? 'endless-shake' : ''}`}
          />
        );
      })}
    </div>
  );
}

// ─── Recherche de cubeur (même fonctionnement que « Devine le cubeur ») ─────

/**
 * `blocked` : une proposition est en cours d'envoi (ou on change de niveau).
 * Le champ reste actif pour garder le clavier ouvert sur mobile : on ignore
 * juste les clics sur un nom pendant ce temps (pas d'envois en double).
 */
function CubeurSearch({ excludeIds, blocked, onPick, onFocus }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const inputRef = useRef(null);
  const dropdownRef = useRef(null);
  const exclude = excludeIds.join(',');
  const visible = query.length < 2 ? [] : results;

  useEffect(() => {
    if (query.length < 2) return undefined;
    const controller = new AbortController();
    fetch(`${API_URLS.cubeurs}search/?q=${encodeURIComponent(query)}&exclude_ids=${exclude}`, { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => { setResults(data); setSelectedIndex(-1); })
      .catch((err) => { if (err.name !== 'AbortError') console.error(err); });
    return () => controller.abort();
  }, [query, exclude]);

  useEffect(() => {
    function handleClickOutside(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) setResults([]);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);


  const pick = (cubeur) => {
    if (blocked) return;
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
        onFocus={onFocus}
        enterKeyHint="search"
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
        className={`w-full pl-9 pr-4 py-3 bg-white border-2 border-black rounded-xl font-body text-sm text-black placeholder:text-black/30 outline-none focus:border-cubdle-yellow transition-colors`}
      />
      {visible.length > 0 && (
        <ul role="listbox" className="absolute top-[calc(100%+4px)] left-0 right-0 bg-white border-2 border-black rounded-xl z-50 overflow-hidden list-none m-0 p-0 shadow-lg">
          {visible.map((c, i) => (
            <li
              key={c.id}
              role="option"
              aria-selected={i === selectedIndex}
              onMouseDown={(e) => { e.preventDefault(); pick(c); }}
              onMouseEnter={() => setSelectedIndex(i)}
              className={`flex items-center gap-3 px-4 py-2 cursor-pointer border-b border-black/10 last:border-b-0 transition-colors ${i === selectedIndex ? 'bg-cubdle-yellow/40' : 'hover:bg-cubdle-yellow/20'}`}
            >
              <span className="font-body text-sm font-medium flex-1 text-black">{c.first_name} {c.last_name}</span>
              {/* WCA ID : seulement pour distinguer des homonymes */}
              {isHomonym(visible, c) && <span className="font-body text-xs text-black/40">{c.wca_id}</span>}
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
        {/* Jetons en haut à droite */}
        <div className="-mb-2 flex w-full justify-end">
          <TokenStack tokens={tokens} max={maxTokens} nextAt={nextAt} onRefill={onRefill} />
        </div>

        <div className="flex flex-col items-center">
          <span className="font-body text-xs uppercase tracking-wide text-black/50">Ton record</span>
          <span className="font-title font-extrabold text-3xl">
            {best ? `Niveau ${levelReached(best.found_count)}` : '—'}
          </span>
        </div>

        {active ? (
          <div className="flex flex-col items-center gap-2">
            <button onClick={onResume} className={`${BIG_BUTTON} bg-cubdle-blue`}>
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
          <button onClick={onStart} disabled={starting || tokens === 0} className={`${BIG_BUTTON} bg-cubdle-blue`}>
            <Play size={18} strokeWidth={3} className="fill-black" />
            Lancer une partie
          </button>
        )}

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

/** Fin de partie, dans le style de la VictoryCard des jeux du jour. */
function GameOver({ run, previousBest, state, starting, onRestart, onLobby, onLeaderboard, onRefill }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  const newRecord = run.found_count > 0 && run.found_count > (previousBest ?? 0);
  const answer = run.answer;
  const { tokens, max_tokens: maxTokens, next_token_at: nextAt } = state;
  const left = useCountdown(nextAt, onRefill);
  const [showGame, setShowGame] = useState(false);

  // « Afficher la partie » : le niveau perdu en haut, puis les niveaux précédents
  const gameRows = [
    ...(run.last_level
      ? pastLevelRows(run.last_level.rows, run.last_level.level, 'l', { dim: false, lost: true })
      : []),
    ...historyRows(run.history ?? [], { dim: false }),
  ];

  return (
    <div className="flex w-full flex-col items-center gap-4">
    <div ref={ref} className="flex w-full flex-col sm:flex-row gap-6 bg-white border-4 border-black rounded-2xl p-6 endless-pop">
      {/* ── GAUCHE ── */}
      <div className="flex flex-1 flex-col items-center gap-4">
        <p className="font-body text-sm text-black/50 text-center">Partie terminée ! Le cubeur à trouver était :</p>

        <div className="flex flex-row items-center justify-center gap-5">
          <div className="flex flex-col items-center gap-4">
            <span className="font-title font-extrabold text-2xl text-black text-center">
              {answer ? (
                <a
                  href={`https://www.worldcubeassociation.org/persons/${answer.wca_id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="decoration-2 hover:text-cubdle-background transition-colors"
                >
                  {answer.name}
                </a>
              ) : '—'}
            </span>
            <div className="flex flex-col items-center gap-1">
              <span className="font-body text-xs text-black/40 uppercase tracking-wide">Niveau atteint</span>
              <span className="font-title font-extrabold text-4xl text-cubdle-background">{levelReached(run.found_count)}</span>
              {newRecord && (
                <span className="mt-1 font-title text-sm font-extrabold text-cubdle-green endless-pop">
                  Nouveau record ! 🎉
                </span>
              )}
            </div>
          </div>
          {answer?.avatar_url && (
            <div className="w-24 h-32 md:w-28 md:h-36 rounded-xl border-4 border-black overflow-hidden bg-black/5 flex-shrink-0">
              <img src={answer.avatar_url} alt={answer.name} className="w-full h-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
            </div>
          )}
        </div>

        {run.chain?.length > 0 && (
          <>
            <div className="w-full h-[2px] bg-black/10 rounded-full" />
            <div className="flex w-full flex-col items-center gap-1">
              <span className="font-body text-xs text-black/40 uppercase tracking-wide">Cubeurs trouvés</span>
              {/* le plus haut niveau en haut ; la liste défile si elle est longue */}
              <ol className="max-h-[7.5rem] w-full overflow-y-auto rounded-xl bg-black/5 px-3 py-1.5">
                {[...run.chain].map((c, i) => ({ ...c, level: i + 1 })).reverse().map((c) => (
                  <li key={c.level} className="flex items-baseline gap-2 py-0.5 font-body text-xs text-black/70">
                    <span className="w-14 shrink-0 font-bold text-black/40">Niveau {c.level}</span>
                    <span className="truncate">{c.name}</span>
                    <span className="ml-auto shrink-0 tabular-nums text-black/40">({c.attempts})</span>
                  </li>
                ))}
              </ol>
            </div>
          </>
        )}

        <div className="w-full h-[2px] bg-black/10 rounded-full" />

        <div className="flex w-full items-stretch gap-2.5">
          <button
            onClick={onRestart}
            disabled={starting || tokens === 0}
            className="flex flex-1 items-center justify-center gap-3 rounded-xl border-4 border-black bg-cubdle-blue py-3 font-title font-extrabold transition-transform hover:scale-105 active:scale-95 disabled:opacity-50 disabled:hover:scale-100"
          >
            <span className="inline-flex items-center gap-2">
              <RotateCcw size={18} strokeWidth={3} />
              Rejouer
            </span>
            <Coins tokens={tokens} max={maxTokens} size="sm" />
          </button>
          <button
            onClick={onLeaderboard}
            title="Classement du mode infini"
            className="flex w-12 items-center justify-center rounded-xl border-2 border-black bg-cubdle-yellow transition-transform hover:scale-105 active:scale-95"
          >
            <Trophy size={20} />
          </button>
          <button
            onClick={onLobby}
            title="Retour à l'accueil du mode infini"
            className="flex w-12 items-center justify-center rounded-xl border-2 border-black bg-white transition-transform hover:scale-105 active:scale-95"
          >
            <ArrowLeft size={20} strokeWidth={2.5} />
          </button>
        </div>
        {left && (
          <span className="-mt-2 font-body text-[0.6875rem] text-black/50">
            Prochain jeton dans <span className="font-bold tabular-nums">{left}</span>
          </span>
        )}
      </div>

      <div className="hidden sm:block w-[2px] bg-black/10 rounded-full" />

      {/* ── DROITE : partage ── */}
      <div className="flex-1">
        <ShareBlock guesses={run} buildShareText={buildEndlessShareText} />
      </div>
    </div>

    {gameRows.length > 0 && (
      <button
        onClick={() => setShowGame((v) => !v)}
        className="flex items-center gap-2 rounded-full border-2 border-black bg-white px-4 py-1.5 font-body text-sm font-bold transition-transform hover:scale-105 active:scale-95"
      >
        {showGame ? <EyeOff size={16} strokeWidth={2.5} /> : <Eye size={16} strokeWidth={2.5} />}
        {showGame ? 'Masquer la partie' : 'Afficher la partie'}
      </button>
    )}
    {showGame && (
      <div className="w-full max-w-[100vw] px-1">
        <WordleGrid columns={columns} guesses={gameRows} rowKey={(g) => g.key} />
      </div>
    )}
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
  const [gridPosition] = usePreference('infiniteGridPosition');  // 'bottom' | 'top'
  const timers = useRef([]);
  const topRef = useRef(null);     // niveau, vies, recherche
  const gridRef = useRef(null);
  const [layout, setLayout] = useState({ viewport: 0, offset: 0, rem: 16 });
  const titleRef = useRef(null);  // « ∞ Mode infini » : haut de l'écran pendant la partie

  // Hauteur RÉELLEMENT visible (visualViewport : sans le clavier du téléphone) et
  // distance titre → grille, pour poser le départ juste au-dessus du clavier.
  // La page est cadrée sur le titre « Mode infini » pendant la partie.
  useEffect(() => {
    const vv = window.visualViewport;
    const measure = () => {
      if (!gridRef.current || !titleRef.current) return;
      const viewport = Math.round(vv ? vv.height : window.innerHeight);
      const offset = Math.round(gridRef.current.getBoundingClientRect().top - titleRef.current.getBoundingClientRect().top);
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setLayout((l) => (l.viewport === viewport && l.offset === offset && l.rem === rem ? l : { viewport, offset, rem }));
    };
    const observer = new ResizeObserver(measure);
    if (topRef.current) observer.observe(topRef.current);
    window.addEventListener('resize', measure);
    vv?.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      vv?.removeEventListener('resize', measure);
    };
  }, [screen, run?.awaiting_starter]);

  /** Place le titre « Mode infini » en haut de l'écran. */
  // Position « absolue » : on vise le haut de la zone RÉELLEMENT visible (visualViewport),
  // qui sur iPhone peut être décalée par rapport à la page quand le clavier est ouvert.
  const scrollToTitle = useCallback((smooth = true) => {
    if (!titleRef.current) return;
    const vvOffset = window.visualViewport?.offsetTop ?? 0;
    const top = window.scrollY + titleRef.current.getBoundingClientRect().top - vvOffset - 8;
    window.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  // À chaque nouveau départ (starter donné, niveau suivant) : recadrage une fois la nouvelle
  // grille affichée (le navigateur peut aussi bouger la page pour garder le champ actif visible).
  const level = run?.status === 'active' && !run.awaiting_starter ? run.level : null;
  useEffect(() => {
    if (screen !== 'play' || level === null) return undefined;
    const ids = [80, 400].map((ms) => setTimeout(() => scrollToTitle(), ms));
    return () => ids.forEach(clearTimeout);
  }, [screen, level, scrollToTitle]);

  // Le clavier met un instant à s'ouvrir (et le navigateur fait défiler la page à sa façon) :
  // on recadre sur le titre une fois qu'il est ouvert.
  const onSearchFocus = useCallback(() => {
    timers.current.push(setTimeout(() => scrollToTitle(), 350));
  }, [scrollToTitle]);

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
    timers.current.push(setTimeout(() => scrollToTitle(), 50));
  };

  const resume = () => {
    setPreviousBest(state?.best?.found_count ?? 0);
    setRun(state.run);
    setScreen('play');
    timers.current.push(setTimeout(() => scrollToTitle(), 50));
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

    if (data.starter) {
      setRun(data.run);
      setFlipLevel(data.run.level);
      return;
    }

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
      else {
        setFlipLevel(data.run.level);  // le recadrage se fait à l'affichage du niveau (effet plus haut)
      }
    }, NEXT_LEVEL_AT));
  };

  const endRun = (finished) => {
    setRun(finished);
    setScreen('over');
    loadState();  // jetons et record à jour
  };

  // ── Lignes de la grille ──
  // Niveau en cours empilé vers le haut (départ en bas), précédé d'un espace qui place
  // le départ en bas de l'écran ; les niveaux précédents dessous, en opacité réduite.
  let current = [];
  let previous = [];
  if (run?.status === 'active' || levelUp) {
    const base = run?.base ? [{ ...run.base, kind: 'base' }] : [];
    const level = stackRows([...base, ...(run?.guesses ?? [])], run?.level, 'c');
    current = levelUp ? [{ ...levelUp.row, isFound: true, key: `c-found-${levelUp.row.id}` }, ...level] : level;
    if (run?.history?.length) {
      previous = [
        { fullRow: true, key: 'sep', className: 'mt-4 border-t-2 border-dashed border-white/30', content: null },
        ...historyRows(run.history),
      ];
    }
  }
  // Les cases sont en rem et la taille de base grandit sur les très grands écrans (cf. index.css)
  // La grille est une zone à part (hauteur = reste de l'écran sous la recherche) qui défile
  // seule : niveau, vies et recherche restent en place quand on regarde les anciens niveaux.
  const rem = layout.rem / 16;
  const gridHeight = layout.viewport > 0
    ? Math.max(MIN_GRID_HEIGHT, Math.round(layout.viewport - layout.offset - BOTTOM_GAP * rem))
    : undefined;
  // Préférence « en bas de l'écran » : un espace pose le départ en bas de la zone.
  // « Sous la recherche » : pas d'espace, la grille démarre juste sous la recherche.
  const spacer = gridPosition === 'top' || gridHeight === undefined
    ? 0
    : Math.max(0, gridHeight - (GRID_HEADER_H + current.length * ROW_H) * rem - SCROLLBAR_ALLOWANCE);
  // Compact selon la hauteur visible (et plus seulement selon la largeur)
  const compact = screen === 'play' && layout.viewport > 0 && layout.viewport < COMPACT_BELOW;
  const rows = current.length ? [...current, ...previous] : [];

  const rowKey = (g) => g.key;
  const cellProps = (g, c) => {
    if (g.dim) return { className: 'opacity-40' };
    if (levelUp?.fading && !g.isFound) return { className: 'opacity-40 transition-opacity duration-500' };
    // Cases qui se retournent à l'apparition de la ligne : chaque nouvelle proposition,
    // et le départ au début d'un niveau (les lignes déjà affichées ne bougent pas).
    if (!g.dim && (!g.isBase || flipLevel === run?.level)) {
      return { className: 'tile-flip-intro', style: { animationDelay: `${c * 45}ms` } };
    }
    return null;
  };

  const header = (
    <div className="flex flex-col items-center">
      <Link to="/" className="flex items-center justify-center py-2 pt-6 md:pt-8 transition-transform hover:scale-105 active:scale-95">
        <CubdleLogo className="text-[4em] max-[360px]:text-[3.3em] md:text-[6em]" />
      </Link>
      <span ref={titleRef} className={`${compact ? 'mt-1' : 'mt-4'} flex items-center gap-2 font-body text-2xl max-[360px]:text-xl text-white/80`}>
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
        state={state}
        starting={busy}
        onRestart={start}
        onLobby={() => setScreen('lobby')}
        onLeaderboard={() => setShowLeaderboard(true)}
        onRefill={loadState}
      />
    );
  } else if (screen === 'play' && run) {
    const starterPhase = run.awaiting_starter && !levelUp;
    // Pendant l'enchaînement, le cœur regagné s'affiche déjà
    const shownLives = levelUp ? Math.min(run.max_lives, run.lives + 1) : run.lives;
    body = (
      <div className={`flex w-full flex-col items-center ${compact ? 'gap-2' : 'gap-3'}`}>
        <div ref={topRef} className={`flex w-full flex-col items-center ${compact ? 'gap-2' : 'gap-3'}`}>
        {starterPhase ? (
          <div className="flex max-w-md flex-col items-center gap-1 text-center endless-pop">
            <span className="font-title font-extrabold text-xl text-white">Choisis ton starter</span>
            <span className="font-body text-sm text-white/70">
              Ton premier essai est gratuit : il te servira de point de départ.
            </span>
          </div>
        ) : (
          /* Niveau + vies (+ indice) : compact sur une ligne sur mobile, pour garder de la place
             au-dessus du clavier ; passe au vert quelques instants quand on trouve le cubeur */
          <div
            className={`flex w-full max-w-md items-center justify-between gap-3 rounded-2xl border-4 border-black px-4 py-2 transition-colors duration-300 ${compact ? '' : 'md:flex-col md:justify-center md:gap-2 md:py-3'} ${
              levelUp ? 'bg-cubdle-green' : 'bg-[#FDFBD4]'
            }`}
          >
            <div className={`flex min-w-0 flex-col ${compact ? '' : 'md:items-center'}`}>
              <span className="font-title text-lg font-extrabold leading-tight max-[425px]:text-base">
                {levelUp ? `Niveau ${run.level} réussi !` : `Niveau ${run.level}`}
              </span>
              {!levelUp && run.hint && (
                <span className="font-body text-xs text-black/60">
                  Indice : <span className="font-bold text-black">{run.hint}...</span>
                </span>
              )}
            </div>
            <Lives lives={shownLives} max={run.max_lives} lostAt={lostAt} />
          </div>
        )}

        <div className="flex w-full justify-center px-2 md:px-5">
          <CubeurSearch excludeIds={run.exclude_ids ?? []} blocked={busy || Boolean(levelUp)} onPick={guess} onFocus={onSearchFocus} />
        </div>
        {error && <p className="font-body text-xs font-bold text-white">{error}</p>}
        </div>

        <div ref={gridRef} className="w-full px-1 md:px-5">
          {rows.length > 0 && (
            <WordleGrid
              columns={columns}
              guesses={rows}
              rowKey={rowKey}
              cellProps={cellProps}
              topSpacer={spacer}
              height={gridHeight}
              scrollResetKey={current.length > 0 ? `${run?.level}-${current.length}` : undefined}
            />
          )}
        </div>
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
      <div className={`w-full ${(screen === 'play' || screen === 'over') && !needLogin ? (screen === 'over' ? 'max-w-sm sm:max-w-2xl' : 'max-w-sm md:w-3/4 md:max-w-[90.625rem]') : 'max-w-md'} flex flex-col items-center ${compact ? 'gap-3' : 'gap-6'}`}>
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
