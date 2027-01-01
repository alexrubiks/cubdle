import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Heart, Infinity as InfinityIcon, Trophy, RotateCcw, Play, LogIn, ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { API_URLS, isHomonym } from '../../utils';
import CubdleLogo from '../ui/CubdleLogo';
import LaurelBadge from '../profile/LaurelBadge';
import EndlessBoard from '../ui/EndlessBoard';
import TokenStack, { Coins } from '../ui/TokenStack';
import { ShareBlock } from '../ui/VictoryCard';
import { useCountdown } from '../../utils/useCountdown';
import { ENDLESS_GAMES, buildEndlessShareText } from '../../utils/endless';

/* Éléments communs aux modes infinis de tous les jeux. */

const CARD = 'w-full rounded-2xl border-4 border-black bg-[#FDFBD4] p-5 max-[425px]:p-4';
const BIG_BUTTON = 'flex items-center justify-center gap-2 rounded-xl border-4 border-black px-5 py-3 font-title font-extrabold text-base max-[425px]:text-sm transition-transform hover:scale-105 active:scale-95 disabled:opacity-50 disabled:hover:scale-100';


/** Logo + « Mode infini », ou `children` à la place. */
export function EndlessHeader({ titleRef, compact = false, children }) {
  return (
    <div className="flex flex-col items-center">
      <Link to="/" className="flex items-center justify-center py-2 pt-6 md:pt-8 transition-transform hover:scale-105 active:scale-95">
        <CubdleLogo className="text-[4em] max-[360px]:text-[3.3em] md:text-[6em]" />
      </Link>
      <span ref={titleRef} className={`${compact ? 'mt-1' : 'mt-4'} flex items-center gap-2 text-center font-body text-2xl max-[360px]:text-xl text-white/80`}>
        {children ?? (
          <>
            <InfinityIcon size={28} strokeWidth={3} className="text-cubdle-red" />
            Mode infini
          </>
        )}
      </span>
    </div>
  );
}

/** Choix du jeu, sur l'accueil du mode infini. */
export function GameTabs({ current }) {
  return (
    <nav className="grid w-full grid-cols-2 gap-2.5" aria-label="Jeu du mode infini">
      {ENDLESS_GAMES.map((g) => {
        const active = g.slug === current;
        return (
          <Link
            key={g.slug}
            to={g.path}
            replace
            aria-current={active ? 'page' : undefined}
            className={`flex items-center justify-center gap-2 rounded-xl border-4 border-black px-2 py-2 font-title text-sm font-extrabold transition-transform hover:scale-105 active:scale-95 ${active ? g.color : 'bg-white'}`}
          >
            <img src={g.icon} alt="" className="h-5 w-5" />
            {g.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function Lives({ lives, max, lostAt }) {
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

// ─── Recherche (même fonctionnement que dans les jeux du jour) ──────────────

/** Enlève le texte déjà effacé que le clavier vient de remettre. Taper normalement commence par une seule lettre. */
const withoutErased = (text, erased) => (
  erased.length > 1 && text.toLowerCase().startsWith(erased.toLowerCase()) ? text.slice(erased.length).trimStart() : text
);

/**
 * `blocked` : une proposition est en cours d'envoi (ou on change de niveau).
 * Le champ reste actif pour garder le clavier ouvert sur mobile : on ignore
 * juste les clics sur un nom pendant ce temps (pas d'envois en double).
 * `idle` : texte affiché quand il n'y a rien à chercher pour l'instant. Rien ne s'écrit, mais le champ
 * reste sélectionné (et le clavier ouvert) pour la suite.
 * `resetKey` : le champ se vide quand cette valeur change ; `children` : posé par-dessus le champ.
 * `source` : { url(query, exclude), id(item), name(item), placeholder } selon le jeu. Avec `find(query, exclude)`
 * à la place de `url`, la recherche se fait dans le navigateur. `extra(item)` : affiché à droite du nom.
 */
export function EndlessSearch({ source, excludeIds, blocked, idle = '', onPick, onFocus, resetKey, children }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [resultsFor, setResultsFor] = useState(''); // recherche à laquelle `results` répond
  const [selectedIndex, setSelectedIndex] = useState(0);
  const entered = useRef(null);     // Entrée appuyée avant l'arrivée des résultats de cette recherche
  const latestPick = useRef(null);
  const inputRef = useRef(null);
  const dropdownRef = useRef(null);
  const exclude = excludeIds.join(',');
  const visible = idle || query.length < 2 ? [] : results;
  // Texte effacé en dernier : certains claviers de téléphone gardent le mot en cours et le réécrivent
  // à la lettre suivante (cf. withoutErased)
  const [erased, setErased] = useState('');
  const [shownKey, setShownKey] = useState(resetKey);
  if (shownKey !== resetKey) {
    setShownKey(resetKey);
    if (query) setErased(query);
    setQuery('');
    setResults([]);
  }

  useEffect(() => {
    if (query.length < 2) return undefined;
    const controller = new AbortController();
    const search = source.find
      ? Promise.resolve(source.find(query, exclude.split(',')))
      : fetch(source.url(encodeURIComponent(query), exclude), { signal: controller.signal }).then((r) => r.json());
    search
      .then((data) => {
        if (controller.signal.aborted) return;
        setResults(data);
        setResultsFor(query);
        setSelectedIndex(0);
        if (entered.current === query && data.length) latestPick.current(data[0]);
        entered.current = null;
      })
      .catch((err) => { if (err.name !== 'AbortError') console.error(err); });
    return () => controller.abort();
  }, [query, exclude, source]);

  useEffect(() => {
    function handleClickOutside(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) setResults([]);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);


  const pick = (item) => {
    if (blocked) return;
    setErased(query);
    setQuery('');
    setResults([]);
    onPick(item);
  };
  useEffect(() => { latestPick.current = pick; });

  return (
    <div className="w-full md:w-1/2 relative" ref={dropdownRef}>
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm opacity-40 pointer-events-none">🔍</span>
      <input
        ref={inputRef}
        value={idle ? '' : query}
        onChange={(e) => {
          const text = e.target.value;
          entered.current = null;
          if (idle) {
            setErased(text);
            return;
          }
          const kept = withoutErased(text, erased);
          if (kept === text) setErased('');
          setQuery(kept);
        }}
        placeholder={idle || source.placeholder}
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
            setSelectedIndex((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter') {
            // Valide le nom surligné : le premier, sauf si on en a choisi un autre
            e.preventDefault();
            if (idle || query.length < 2) return;
            if (resultsFor !== query) entered.current = query;
            else if (visible[selectedIndex]) pick(visible[selectedIndex]);
          }
        }}
        className={`w-full pl-9 pr-4 py-3 ${idle ? 'bg-white/70' : 'bg-white'} border-2 border-black rounded-xl font-body text-sm text-black placeholder:text-black/30 outline-none focus:border-cubdle-yellow transition-colors`}
      />
      {children}
      {visible.length > 0 && (
        <ul role="listbox" className="absolute top-[calc(100%+4px)] left-0 right-0 bg-white border-2 border-black rounded-xl z-50 overflow-hidden list-none m-0 p-0 shadow-lg">
          {visible.map((c, i) => (
            <li
              key={source.id(c)}
              role="option"
              aria-selected={i === selectedIndex}
              onMouseDown={(e) => { e.preventDefault(); pick(c); }}
              onMouseEnter={() => setSelectedIndex(i)}
              className={`flex items-center gap-3 px-4 py-2 cursor-pointer border-b border-black/10 last:border-b-0 transition-colors ${i === selectedIndex ? 'bg-cubdle-yellow/40' : 'hover:bg-cubdle-yellow/20'}`}
            >
              <span className="font-body text-sm font-medium flex-1 text-black">{source.name(c)}</span>
              {/* WCA ID : seulement pour distinguer des homonymes */}
              {isHomonym(visible, c, source.name) && <span className="font-body text-xs text-black/40">{c.wca_id}</span>}
              {source.extra?.(c)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}


// ─── Écrans ─────────────────────────────────────────────────────────────────

export function LoginScreen({ children }) {
  return (
    <div className={`${CARD} flex flex-col items-center gap-4 text-center`}>
      <InfinityIcon size={40} strokeWidth={3} className="text-cubdle-red" />
      <p className="font-body text-sm text-black/80 leading-relaxed">
        {children}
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

export function Lobby({ game, state, onStart, onResume, starting, error, onRefill, onLeaderboard }) {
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
            {best ? `Niveau ${best.level}` : '—'}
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
        <EndlessBoard key={game} game={game} limit={5} compact />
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

/**
 * Fin de partie, dans le style de la VictoryCard des jeux du jour.
 * `labels` : { answer, found, link(answer), details(answer)?, attempts(n)? } ; `children` : la partie rejouée (« Afficher la partie »).
 * Partie terminée de bout en bout (status completed) : plus de réponse à montrer, un badge gagné.
 */
export function GameOver({ run, labels, children, previousBest, state, starting, onRestart, onLobby, onLeaderboard, onRefill }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  const newRecord = run.found_count > 0 && run.found_count > (previousBest ?? 0);
  const answer = run.answer;
  const { tokens, max_tokens: maxTokens, next_token_at: nextAt } = state;
  const left = useCountdown(nextAt, onRefill);
  const [showGame, setShowGame] = useState(false);

  const completed = run.status === 'completed';

  return (
    <div className="flex w-full flex-col items-center gap-4">
    <div ref={ref} className="flex w-full flex-col sm:flex-row gap-6 bg-white border-4 border-black rounded-2xl p-6 endless-pop">
      {/* ── GAUCHE ── */}
      <div className="flex flex-1 flex-col items-center gap-4">
        <p className="font-body text-sm text-black/50 text-center">{completed ? 'Incroyable, tu as tout trouvé !' : labels.answer}</p>

        <div className="flex flex-row items-center justify-center gap-5">
          <div className="flex flex-col items-center gap-4">
            {completed ? (
              <span className="flex items-center gap-2 font-body text-sm text-black/70">
                <LaurelBadge game={run.game} tier="rainbow" className="h-12 w-12" />
                Badge arc-en-ciel gagné, à vie
              </span>
            ) : (
            <span className="font-title font-extrabold text-2xl text-black text-center">
              {answer ? (
                <a
                  href={labels.link(answer)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="decoration-2 hover:text-cubdle-background transition-colors"
                >
                  {answer.name}
                </a>
              ) : '—'}
            </span>
            )}
            {!completed && answer && labels.details?.(answer)}
            <div className="flex flex-col items-center gap-1">
              <span className="font-body text-xs text-black/40 uppercase tracking-wide">{completed ? 'Niveaux réussis' : 'Niveau atteint'}</span>
              <span className="font-title font-extrabold text-4xl text-cubdle-background">{run.level}</span>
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
              <span className="font-body text-xs text-black/40 uppercase tracking-wide">{labels.found}</span>
              {/* le plus haut niveau en haut ; la liste défile si elle est longue */}
              <ol className="max-h-[7.5rem] w-full overflow-y-auto rounded-xl bg-black/5 px-3 py-1.5">
                {[...run.chain].map((c, i) => ({ ...c, level: i + 1 })).reverse().map((c) => (
                  <li key={c.level} className="flex items-baseline gap-2 py-0.5 font-body text-xs text-black/70">
                    <span className="w-14 shrink-0 font-bold text-black/40">Niveau {c.level}</span>
                    <span className="truncate">{c.name}</span>
                    <span className="ml-auto shrink-0 tabular-nums text-black/40">({labels.attempts ? labels.attempts(c.attempts) : c.attempts})</span>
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

    {children && (
      <button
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
