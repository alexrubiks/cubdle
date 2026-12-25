import { useCallback, useEffect, useRef, useState } from 'react';
import WordleGrid from '../ui/WordleGrid';
import ActionButtons from '../ui/ActionButtons';
import LeaderboardModal from '../ui/LeaderboardModal';
import HowToPlayModal from '../ui/HowToPlayModal';
import {
  EndlessHeader, EndlessSearch, GameOver, GameTabs, Lives, Lobby, LoginScreen,
} from './EndlessUI';
import BadgeCelebration, { BadgeCatchUp } from './BadgeCelebration';
import { getParisToday } from '../../utils/dates';
import { usePreference } from '../../utils/preferences';
import { isLoggedIn, levelTitle, fetchEndlessState, startEndlessRun, guessEndless } from '../../utils/endless';

/*
 * Mode infini des jeux à grille (Cubeur, Compétition) : une suite de réponses à deviner,
 * la réponse trouvée devient la ligne de départ de la suivante. Règles : core/endless_grid.py.
 *
 * `config` : { game, columns, search, answerKey, login, labels, howTo } (cf. pages/InfiniteCubeur).
 */

// Durées de l'enchaînement « réponse trouvée → niveau suivant » (ms)
const FADE_AT = 1100;
const NEXT_LEVEL_AT = 1700;

// ─── Petits composants ──────────────────────────────────────────────────────

export function EndlessNameCell({ guess, width = 'w-[10rem]' }) {
  const style = guess.isFound
    ? 'bg-cubdle-green'
    : guess.isBase || guess.isStarter
    ? 'bg-cubdle-yellow'
    : 'bg-white';
  const tag = guess.isStarter ? 'Starter' : guess.isBase ? 'Départ' : null;
  return (
    <div className={`relative h-12 ${width} ${style} border-4 border-black rounded-xl px-3 flex items-center min-w-0`}>
      {tag && (
        <span className="absolute -top-2 left-2 rounded bg-black px-1 font-title text-[0.5625rem] font-extrabold uppercase tracking-wide text-white">
          {tag}
        </span>
      )}
      <span className="font-body font-medium text-xs text-black truncate">{guess.name}</span>
    </div>
  );
}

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

/** Lignes d'un niveau, empilées vers le haut : réponse trouvée, propositions (récente en haut), départ en bas. */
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
 * Lignes d'un niveau passé, sans son départ (doublon avec le réponse trouvée du niveau d'en dessous) :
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

// ─── Page ───────────────────────────────────────────────────────────────────

export default function EndlessGridGame({ config }) {
  const { game, labels } = config;
  const columns = config.columns(getParisToday());
  const logged = isLoggedIn();
  const [state, setState] = useState(null);       // jetons, record, partie en cours
  const [loadError, setLoadError] = useState(null);
  const [needLogin, setNeedLogin] = useState(!logged);
  const [screen, setScreen] = useState('lobby');   // lobby | play | over
  const [run, setRun] = useState(null);            // partie affichée
  const [previousBest, setPreviousBest] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [levelUp, setLevelUp] = useState(null);    // { row, lives, fading } pendant l'enchaînement
  const [badge, setBadge] = useState(null);        // { tier, run, next } badge gagné, à fêter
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
    fetchEndlessState(game).then(({ ok, status, data }) => {
      if (status === 401) { setNeedLogin(true); return; }
      if (!ok) { setLoadError(data?.error ?? 'Impossible de charger le mode infini.'); return; }
      setState(data);
    });
  }, [game]);

  useEffect(() => {
    loadState();
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, [loadState]);

  const start = async () => {
    setBusy(true);
    setError(null);
    const { ok, status, data } = await startEndlessRun(game);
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

  const guess = async (item) => {
    if (busy || levelUp) return;
    setBusy(true);
    const { ok, status, data } = await guessEndless(game, { [config.answerKey]: item.id });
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

    // Réponse trouvée : ligne verte + bandeau, les autres lignes s'effacent, puis niveau suivant
    setLevelUp({ lives: data.lives, row: { ...data.guess, isFound: true }, fading: false });
    timers.current.push(setTimeout(() => setLevelUp((l) => l && { ...l, fading: true }), FADE_AT));
    const next = () => {
      setLevelUp(null);
      setRun(data.run);
      if (data.run.status !== 'active') endRun(data.run);
      else {
        setFlipLevel(data.run.level);  // le recadrage se fait à l'affichage du niveau (effet plus haut)
      }
    };
    // Nouveau badge : on le fête d'abord, la partie reprend à « Continuer »
    timers.current.push(setTimeout(
      data.new_badge ? () => setBadge({ tier: data.new_badge, run: data.run, next }) : next,
      NEXT_LEVEL_AT,
    ));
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
    // « Afficher la partie » : le niveau perdu en haut, puis les niveaux précédents
    const gameRows = [
      ...(run.last_level
        ? pastLevelRows(run.last_level.rows, run.last_level.level, 'l', { dim: false, lost: true })
        : []),
      ...historyRows(run.history ?? [], { dim: false }),
    ];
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
        labels={labels}
      >
        {gameRows.length > 0 && (
          <div className="w-full max-w-[100vw] px-1">
            <WordleGrid columns={columns} guesses={gameRows} rowKey={rowKey} />
          </div>
        )}
      </GameOver>
    );
  } else if (screen === 'play' && run) {
    const starterPhase = run.awaiting_starter && !levelUp;
    const shownLives = levelUp ? levelUp.lives : run.lives;  // le cœur regagné s'affiche déjà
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
             au-dessus du clavier ; passe au vert quelques instants quand on trouve */
          <div
            className={`flex w-full max-w-md items-center justify-between gap-3 rounded-2xl border-4 border-black px-4 py-2 transition-colors duration-300 ${compact ? '' : 'md:flex-col md:justify-center md:gap-2 md:py-3'} ${
              levelUp ? 'bg-cubdle-green' : 'bg-[#FDFBD4]'
            }`}
          >
            <div className={`flex min-w-0 flex-col ${compact ? '' : 'md:items-center'}`}>
              <span className="font-title text-lg font-extrabold leading-tight max-[425px]:text-base">
                {levelTitle(run.level, Boolean(levelUp))}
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
          <EndlessSearch source={config.search} excludeIds={run.exclude_ids ?? []} blocked={busy || Boolean(levelUp)} onPick={guess} onFocus={onSearchFocus} />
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
        game={game}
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
        <EndlessHeader titleRef={titleRef} compact={compact} />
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
