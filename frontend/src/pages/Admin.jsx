import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Heart, Pencil, Check, X, Search } from 'lucide-react';
import { Coins } from '../components/ui/TokenStack';
import CubdleLogo from '../components/ui/CubdleLogo';
import NotFound from './NotFound';
import { GAMES } from '../utils/games';
import { addDays, formatDateFr, getParisToday, ARCHIVE_START } from '../utils/dates';
import { clearTeamName, fetchAdminStats, fetchAdminTeams, fetchAdminUsers, updateAdminUser } from '../utils/admin';
import { endlessGame } from '../utils/endless';
import { validatePseudo, PSEUDO_MAX_LENGTH } from '../utils/pseudo';

/*
 * Page d'admin (statistiques + joueurs). Le serveur répond 404 à tout compte
 * non admin : on affiche alors la page 404, comme si la page n'existait pas.
 */

const CARD = 'w-full rounded-2xl border-4 border-black bg-[#FDFBD4] p-5 max-[425px]:p-4';
const PERIODS = [
  { slug: 'day', label: 'Jour' },
  { slug: 'week', label: 'Semaine' },
  { slug: 'month', label: 'Mois' },
];
const GAME_LABELS = {
  cubeur: 'Cubeur', compet: 'Compétition', ranking: 'Classement', podium: 'Podium', nr: 'NR', location: 'Localisation',
};

function addMonths(date, n) {
  const [y, m] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
}

function short(date) {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

function periodLabel(stats) {
  if (!stats) return '…';
  if (stats.period === 'day') return formatDateFr(stats.start, { weekday: 'short', day: 'numeric', month: 'short' });
  if (stats.period === 'month') {
    const label = formatDateFr(stats.start, { month: 'long', year: 'numeric' });
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  return `${short(stats.start)} – ${short(stats.end)}`;
}


// ─── Stats ──────────────────────────────────────────────────────────────────

function Tile({ label, value, sub }) {
  return (
    <div className="flex flex-col rounded-xl border-2 border-black bg-white px-3 py-2">
      <span className="font-body text-[0.6875rem] uppercase tracking-wide text-black/50">{label}</span>
      <span className="font-title text-2xl font-extrabold tabular-nums">{value ?? '—'}</span>
      {sub && <span className="font-body text-[0.6875rem] text-black/50">{sub}</span>}
    </div>
  );
}

/** Nombre de joueurs connectés qui ont vu une annonce, depuis le début. */
function SeenLine({ label, count, children }) {
  if (count === undefined) return null;
  const s = count > 1 ? 's' : '';
  return (
    <p className="text-center font-body text-xs text-black/60">
      {label} : vue par <strong>{count}</strong> joueur{s} connecté{s} au total{children}
    </p>
  );
}

/**
 * Barres fines, info-bulle au survol (ou au toucher).
 * bars : [{ key, value, tick (sous la barre, ou null), tooltip }].
 */
function BarChart({ bars, label }) {
  const [hover, setHover] = useState(null);
  const W = 600, H = 160, PAD_L = 34, PAD_B = 22, PAD_T = 10;
  const max = Math.max(1, ...bars.map((b) => b.value));
  const step = (W - PAD_L) / bars.length;
  const barW = Math.max(2, step - 2); // 2 px d'écart entre les barres
  const y = (v) => PAD_T + (H - PAD_T - PAD_B) * (1 - v / max);
  const ticks = [0, Math.round(max / 2), max].filter((v, i, a) => a.indexOf(v) === i);
  // Le dessin rétrécit avec l'écran : texte plus grand sur téléphone pour rester lisible
  const text = 'fill-black/60 font-body text-[10px] max-[600px]:text-[17px]';

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={label}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD_L} x2={W} y1={y(t)} y2={y(t)} stroke="rgba(0,0,0,0.08)" />
            <text x={PAD_L - 5} y={y(t) + 4} textAnchor="end" className={text}>{t}</text>
          </g>
        ))}
        {bars.map((b, i) => {
          const x = PAD_L + i * step + 1;
          const top = y(b.value);
          const h = H - PAD_B - top;
          return (
            <g key={b.key} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              {/* zone de survol plus large que la barre */}
              <rect x={PAD_L + i * step} y={PAD_T} width={step} height={H - PAD_T - PAD_B} fill="transparent" />
              {b.value > 0 && (
                <path
                  d={`M${x},${H - PAD_B} V${top + Math.min(4, h)} Q${x},${top} ${x + Math.min(4, barW / 2)},${top} H${x + barW - Math.min(4, barW / 2)} Q${x + barW},${top} ${x + barW},${top + Math.min(4, h)} V${H - PAD_B} Z`}
                  className={hover === i ? 'fill-cubdle-red' : 'fill-cubdle-background'}
                />
              )}
              {b.tick && <text x={x + barW / 2} y={H - 5} textAnchor="middle" className={text}>{b.tick}</text>}
            </g>
          );
        })}
        <line x1={PAD_L} x2={W} y1={H - PAD_B} y2={H - PAD_B} stroke="rgba(0,0,0,0.25)" />
      </svg>
      {hover !== null && bars[hover] && (
        // Au-dessus du graphique, pour ne cacher aucune barre
        <div className="pointer-events-none absolute bottom-full right-0 z-10 mb-1 rounded-lg bg-black px-2 py-1 font-body text-[0.6875rem] text-white">
          {bars[hover].tooltip}
        </div>
      )}
    </div>
  );
}

const count = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

/** Joueurs actifs par jour (30 derniers jours). */
function PlayersChart({ series }) {
  const bars = series.map((d, i) => ({
    key: d.date,
    value: d.players,
    tick: i % 7 === 0 || (i === series.length - 1 && i % 7 >= 3) ? short(d.date) : null,
    tooltip: (
      <>
        <div className="font-bold">{formatDateFr(d.date, { weekday: 'short', day: 'numeric', month: 'short' })} : {count(d.players, 'joueur')}</div>
        {GAMES.filter((g) => d.games[g.slug]).map((g) => (
          <div key={g.slug}>{GAME_LABELS[g.slug]} : {d.games[g.slug]}</div>
        ))}
      </>
    ),
  }));
  return <BarChart bars={bars} label="Joueurs actifs par jour" />;
}

/** Heures de la journée où l'on joue (30 derniers jours, heure de Paris). */
function HoursChart({ hours }) {
  const bars = hours.map((h) => ({
    key: h.hour,
    value: h.players,
    tick: h.hour % 3 === 0 ? `${h.hour} h` : null,
    tooltip: (
      <>
        <div className="font-bold">{h.hour} h – {(h.hour + 1) % 24} h : {count(h.players, 'passage')}</div>
        <div>{h.games > 1 ? `${h.games} parties terminées` : `${h.games} partie terminée`}</div>
      </>
    ),
  }));
  return <BarChart bars={bars} label="Passages de joueurs par heure de la journée" />;
}

function StatsTab({ onNotFound }) {
  const today = getParisToday();
  const [period, setPeriod] = useState('day');
  const [date, setDate] = useState(today);
  const [stats, setStats] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetchAdminStats(period, date).then(({ ok, status, data }) => {
      if (cancelled) return;
      if (status === 404) onNotFound();
      else if (ok) setStats(data);
    });
    return () => { cancelled = true; };
  }, [period, date, onNotFound]);

  const step = (dir) => {
    let next = period === 'month' ? addMonths(date, dir) : addDays(date, period === 'week' ? 7 * dir : dir);
    if (next > today) next = today;
    if (next < ARCHIVE_START) next = ARCHIVE_START;
    setDate(next);
  };
  const atEnd = stats && String(stats.end) >= today;
  const t = stats?.totals;
  const current = stats && stats.period === period ? stats : null;

  return (
    <div className="flex flex-col gap-4">
      <div className={`${CARD} flex flex-col items-center gap-3`}>
        <div className="flex overflow-hidden rounded-xl border-2 border-black">
          {PERIODS.map((p) => (
            <button
              key={p.slug}
              onClick={() => setPeriod(p.slug)}
              className={`border-r-2 border-black px-4 py-1 font-body text-xs font-bold last:border-r-0 ${period === p.slug ? 'bg-black text-white' : 'bg-white hover:bg-cubdle-yellow/20'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <button onClick={() => step(-1)} className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-black bg-white hover:bg-cubdle-yellow/30" title="Période précédente">
            <ChevronLeft size={16} strokeWidth={3} />
          </button>
          <span className="min-w-[10rem] text-center font-body text-sm font-bold">{periodLabel(current)}</span>
          <button onClick={() => step(1)} disabled={atEnd} className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-black bg-white hover:bg-cubdle-yellow/30 disabled:opacity-30" title="Période suivante">
            <ChevronRight size={16} strokeWidth={3} />
          </button>
        </div>

        {current && (
          <div className="grid w-full grid-cols-2 gap-2 md:grid-cols-4">
            <Tile label="Joueurs actifs" value={t.active_players} />
            <Tile label="Parties terminées" value={t.games_completed} sub={t.late_games ? `+ ${t.late_games} en décalé` : null} />
            <Tile label="Nouveaux joueurs" value={t.new_players} />
            <Tile
              label="Mode infini"
              value={t.endless_runs}
              sub={t.endless_runs ? `${t.endless_players} joueur${t.endless_players > 1 ? 's' : ''}` : null}
            />
          </div>
        )}
        <SeenLine label="Annonce des nouveaux modes infinis" count={current?.announcement_seen} />
        <SeenLine label="Annonce du profil et des badges" count={current?.profile_news_seen}>
          {' · '}<strong>{current?.profiles_customized}</strong> profil{current?.profiles_customized > 1 ? 's' : ''} personnalisé{current?.profiles_customized > 1 ? 's' : ''}
        </SeenLine>
        <SeenLine label="Annonce des badges à collectionner" count={current?.badges_news_seen} />
      </div>

      {current && (
        <>
          <div className={CARD}>
            <h2 className="mb-3 font-title font-extrabold uppercase">Par jeu</h2>
            <div className="overflow-x-auto">
              <table className="w-full font-body text-sm">
                <thead>
                  <tr className="text-left text-[0.6875rem] uppercase tracking-wide text-black/50">
                    <th className="py-1 pr-2">Jeu</th>
                    <th className="px-2 text-right">Joueurs</th>
                    <th className="px-2 text-right">Score moy.</th>
                    <th className="px-2 text-right">Perfect</th>
                    <th className="pl-2 text-right" title="Commencé mais pas terminé">Abandons</th>
                  </tr>
                </thead>
                <tbody>
                  {current.per_game.map((g) => {
                    const game = GAMES.find((x) => x.slug === g.slug);
                    return (
                      <tr key={g.slug} className="border-t border-black/10">
                        <td className="py-1.5 pr-2">
                          <span className="inline-flex items-center gap-2 font-bold">
                            <span className={`h-3 w-3 rounded-sm border border-black ${game?.color ?? 'bg-white'}`} />
                            {GAME_LABELS[g.slug]}
                          </span>
                        </td>
                        <td className="px-2 text-right tabular-nums">{g.players}</td>
                        <td className="px-2 text-right tabular-nums">{g.avg_score ?? '—'}</td>
                        <td className="px-2 text-right tabular-nums">{g.perfects}</td>
                        <td className="pl-2 text-right tabular-nums">{g.abandoned}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className={CARD}>
            <h2 className="mb-3 font-title font-extrabold uppercase">Mode infini</h2>
            <table className="w-full font-body text-sm">
              <thead>
                <tr className="text-left text-[0.6875rem] uppercase tracking-wide text-black/50">
                  <th className="py-1 pr-2">Jeu</th>
                  <th className="px-2 text-right">Parties</th>
                  <th className="px-2 text-right">Joueurs</th>
                  <th className="pl-2 text-right" title="Meilleur niveau des parties commencées dans la période">Record</th>
                </tr>
              </thead>
              <tbody>
                {current.per_endless_game?.map((g) => (
                  <tr key={g.game} className="border-t border-black/10">
                    <td className="py-1.5 pr-2">
                      <span className="inline-flex items-center gap-2 font-bold">
                        <span className={`h-3 w-3 rounded-sm border border-black ${GAMES.find((x) => x.slug === g.game)?.color ?? 'bg-white'}`} />
                        {GAME_LABELS[g.game]}
                      </span>
                    </td>
                    <td className="px-2 text-right tabular-nums">{g.runs}</td>
                    <td className="px-2 text-right tabular-nums">{g.players}</td>
                    <td className="pl-2 text-right tabular-nums">{g.best_level === null ? '—' : `niv. ${g.best_level}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className={CARD}>
            <h2 className="mb-1 font-title font-extrabold uppercase">Joueurs actifs par jour</h2>
            <p className="mb-3 font-body text-xs text-black/50">30 derniers jours jusqu'à la fin de la période (parties à l'heure uniquement)</p>
            <PlayersChart series={current.series} />
          </div>

          {current.hours && (
            <div className={CARD}>
              <h2 className="mb-1 font-title font-extrabold uppercase">Heures de jeu</h2>
              <p className="mb-3 font-body text-xs text-black/50">
                30 derniers jours jusqu'à la fin de la période, heure de Paris. Un passage = un joueur actif dans cette heure, un jour donné
                (anciens défis et mode infini compris)
              </p>
              <HoursChart hours={current.hours} />
            </div>
          )}
        </>
      )}
    </div>
  );
}


// ─── Joueurs ────────────────────────────────────────────────────────────────

/** « Aujourd'hui », « Hier », « Il y a 5 j », sinon la date. */
function lastPlayedLabel(date, today) {
  if (!date) return 'Jamais joué';
  const days = Math.round((Date.parse(today) - Date.parse(date)) / 86400000);
  if (days <= 0) return "Aujourd'hui";
  if (days === 1) return 'Hier';
  if (days < 30) return `Il y a ${days} j`;
  return `Le ${date.split('-').reverse().join('/')}`;
}

const bestLevel = (user) => Math.max(0, ...user.endless.map((g) => g.best_level ?? 0));

const SORTS = [
  { slug: 'days', label: 'Jours joués', value: (u) => u.days_played },
  { slug: 'last', label: 'Dernière visite', value: (u) => (u.last_played ? Date.parse(u.last_played) : 0) },
  { slug: 'streak', label: 'Série', value: (u) => u.streak_current },
  { slug: 'endless', label: 'Mode infini', value: bestLevel },
];

const ICON_BUTTON = 'flex h-9 w-9 shrink-0 items-center justify-center transition-transform hover:scale-110 disabled:opacity-50';

/** Mode infini d'un jeu : record, et jetons (un clic les remet au maximum). */
function EndlessCell({ entry, max, saving, onRefill }) {
  const game = endlessGame(entry.game);
  const full = entry.tokens >= max;
  return (
    <div className="flex flex-col overflow-hidden rounded-lg border-2 border-black bg-white">
      <span className={`py-0.5 text-center font-body text-[0.6875rem] font-bold ${game.color}`}>{game.label}</span>
      <span className={`pt-1 text-center font-title text-sm font-extrabold leading-none ${entry.best_level ? '' : 'text-black/30'}`}>
        {entry.best_level ? `Niv. ${entry.best_level}` : '–'}
      </span>
      <button
        onClick={onRefill}
        disabled={saving || full}
        aria-label={full ? `${game.label} : jetons au maximum` : `Redonner les jetons ${game.label}`}
        className="flex min-h-9 items-center justify-center enabled:hover:bg-cubdle-yellow/30 enabled:active:bg-cubdle-yellow/60"
      >
        <Coins tokens={entry.tokens} max={max} size="sm" />
      </button>
    </div>
  );
}

/** Carte d'un joueur : identité, activité, puis mode infini. */
function PlayerCard({ user, today, onChange }) {
  const [editing, setEditing] = useState(false);
  const [pseudo, setPseudo] = useState(user.pseudo);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const save = async (changes) => {
    setSaving(true);
    const { ok, data } = await updateAdminUser(user.id, changes);
    setSaving(false);
    if (!ok) { setError(data?.error ?? 'Erreur'); return false; }
    setError(null);
    onChange(data);
    return true;
  };

  const savePseudo = async () => {
    const { pseudo: clean, error: invalid } = validatePseudo(pseudo);
    if (invalid) { setError(invalid); return; }
    if (await save({ pseudo: clean })) setEditing(false);
  };

  const cancel = () => { setEditing(false); setPseudo(user.pseudo); setError(null); };
  const heartLabel = user.is_supporter ? 'Retirer le badge ❤️' : 'Donner le badge ❤️';

  return (
    <li className="flex flex-col gap-2.5 rounded-xl bg-black/5 p-3">
      {editing ? (
        <div className="flex items-center gap-1.5">
          <input
            autoFocus
            value={pseudo}
            maxLength={PSEUDO_MAX_LENGTH}
            aria-label="Nouveau pseudo"
            onChange={(e) => setPseudo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') savePseudo();
              if (e.key === 'Escape') cancel();
            }}
            className="min-h-10 min-w-0 flex-1 rounded-lg border-2 border-black bg-white px-2 font-body text-base font-bold"
          />
          <button onClick={savePseudo} disabled={saving} aria-label="Valider" className={`${ICON_BUTTON} rounded-full border-2 border-black bg-cubdle-yellow`}><Check size={16} strokeWidth={3} /></button>
          <button onClick={cancel} aria-label="Annuler" className={`${ICON_BUTTON} rounded-full border-2 border-black bg-white`}><X size={16} strokeWidth={3} /></button>
        </div>
      ) : (
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center">
            <span className="min-w-0 break-words font-body text-base font-bold leading-tight">{user.pseudo}</span>
            {/* -my : grandes zones de clic sans écarter les lignes */}
            <button onClick={() => setEditing(true)} title="Modifier le pseudo" aria-label="Modifier le pseudo" className={`${ICON_BUTTON} -my-2`}>
              <Pencil size={14} strokeWidth={2.5} />
            </button>
            <button onClick={() => save({ is_supporter: !user.is_supporter })} disabled={saving} title={heartLabel} aria-label={heartLabel} className={`${ICON_BUTTON} -my-2 ml-auto`}>
              <Heart size={17} strokeWidth={2.5} className={user.is_supporter ? 'fill-cubdle-red' : 'text-black/25'} />
            </button>
            {/* Série : grisée tant que les jeux du jour ne sont pas tous finis. Largeur fixe : cœurs alignés */}
            <span
              title={`Meilleure série : ${user.streak_best}`}
              className={`flex min-w-[3.25rem] shrink-0 items-center justify-end gap-1 font-title text-base font-extrabold leading-tight ${user.streak_today_done ? '' : 'text-black/40'}`}
            >
              {user.streak_current > 0 && (
                <><span className={user.streak_today_done ? '' : 'opacity-60 grayscale'}>🔥</span>{user.streak_current}</>
              )}
            </span>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 font-body text-xs text-black/60">
            <a href={`https://www.worldcubeassociation.org/persons/${user.wca_id}`} target="_blank" rel="noreferrer" className="font-light underline-offset-2 hover:underline">
              {user.wca_id}
            </a>
            <span title={`${user.days_live} en direct, ${user.days_late} en décalé`}>
              <strong className="text-black">{user.days_played} jour{user.days_played > 1 ? 's' : ''}</strong>
              {' · '}{lastPlayedLabel(user.last_played && String(user.last_played), today)}
            </span>
          </div>
        </div>
      )}
      {error && <span className="font-body text-xs font-bold text-red-600">{error}</span>}

      <div className="grid grid-cols-4 gap-1.5">
        {user.endless.map((entry) => (
          <EndlessCell
            key={entry.game}
            entry={entry}
            max={user.endless_max_tokens}
            saving={saving}
            onRefill={() => save({ endless_tokens: user.endless_max_tokens, game: entry.game })}
          />
        ))}
      </div>
    </li>
  );
}

function PlayersTab({ onNotFound }) {
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState(null);
  const [sortSlug, setSortSlug] = useState('days');
  const [onlySupporters, setOnlySupporters] = useState(false);
  const today = getParisToday();

  useEffect(() => {
    let cancelled = false;
    const id = setTimeout(() => {
      fetchAdminUsers(query).then(({ ok, status, data }) => {
        if (cancelled) return;
        if (status === 404) onNotFound();
        else if (ok) setUsers(data);
      });
    }, 200);
    return () => { cancelled = true; clearTimeout(id); };
  }, [query, onNotFound]);

  // La réponse d'une modification ne contient ni les scores ni les records : on ne reprend que le reste
  const replace = (updated) => setUsers((list) => list.map((u) => (u.id === updated.id ? {
    ...u,
    is_supporter: updated.is_supporter,
    pseudo: updated.pseudo,
    endless: u.endless.map((g, i) => ({ ...g, tokens: updated.endless[i].tokens })),
  } : u)));

  const sort = SORTS.find((s) => s.slug === sortSlug);
  const supporters = users?.filter((u) => u.is_supporter).length ?? 0;
  const activeToday = users?.filter((u) => String(u.last_played) === today).length ?? 0;
  const visible = (users ?? [])
    .filter((u) => !onlySupporters || u.is_supporter)
    .sort((a, b) => sort.value(b) - sort.value(a) || b.days_played - a.days_played || a.pseudo.localeCompare(b.pseudo));

  return (
    <div className={`${CARD} flex flex-col gap-3`}>
      <div className="relative">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-black/40" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Pseudo ou ID WCA…"
          className="w-full rounded-xl border-2 border-black bg-white py-2 pl-9 pr-3 font-body text-base outline-none focus:border-cubdle-yellow"
        />
      </div>

      <div className="flex items-center gap-2">
        <label className="flex min-w-0 flex-1 items-center gap-2 font-body text-xs text-black/60">
          <span className="shrink-0 max-[360px]:sr-only">Trier par</span>
          <select value={sortSlug} onChange={(e) => setSortSlug(e.target.value)} className="min-h-10 min-w-0 flex-1 rounded-lg border-2 border-black bg-white px-2 font-body text-sm font-bold text-black">
            {SORTS.map((s) => <option key={s.slug} value={s.slug}>{s.label}</option>)}
          </select>
        </label>
        <button
          onClick={() => setOnlySupporters((v) => !v)}
          aria-pressed={onlySupporters}
          className={`flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border-2 border-black px-3 font-body text-sm font-bold ${onlySupporters ? 'bg-cubdle-yellow' : 'bg-white'}`}
        >
          <Heart size={14} strokeWidth={2.5} className="fill-cubdle-red" /> Soutiens
        </button>
      </div>

      {users === null ? (
        <p className="py-4 text-center font-body text-sm text-black/50">Chargement...</p>
      ) : (
        <>
          <span className="font-body text-xs text-black/50">
            {users.length} joueur{users.length > 1 ? 's' : ''} · {activeToday} aujourd'hui · {supporters} soutien{supporters > 1 ? 's' : ''}
          </span>
          <ul className="flex flex-col gap-2">
            {visible.map((u) => <PlayerCard key={u.id} user={u} today={today} onChange={replace} />)}
          </ul>
        </>
      )}
    </div>
  );
}


// ─── Équipes ────────────────────────────────────────────────────────────────

/** Noms d'équipes de la Coopération en ligne, pour en effacer un (l'équipe et ses parties restent). */
function TeamsTab({ onNotFound }) {
  const [teams, setTeams] = useState(null);
  const [asking, setAsking] = useState(null); // équipe dont on demande confirmation
  useEffect(() => {
    fetchAdminTeams().then(({ ok, data }) => (ok ? setTeams(data) : onNotFound()));
  }, [onNotFound]);

  const clear = async (id) => {
    if (asking !== id) { setAsking(id); return; }
    const { ok } = await clearTeamName(id);
    if (ok) setTeams((list) => list.filter((t) => t.id !== id));
    setAsking(null);
  };

  return (
    <div className={`${CARD} flex flex-col gap-2`}>
      {teams === null && <p className="py-4 text-center font-body text-sm text-black/50">Chargement...</p>}
      {teams?.length === 0 && <p className="py-4 text-center font-body text-sm text-black/50">Aucune équipe n'a de nom.</p>}
      {teams?.map((t) => (
        <div key={t.id} className="flex items-center gap-3 rounded-xl border-2 border-black bg-white px-3 py-2 font-body">
          <div className="min-w-0 flex-1">
            <b className="block truncate text-sm">{t.name}</b>
            <span className="text-xs text-black/60">{t.members.join(', ')}</span>
          </div>
          <button onClick={() => clear(t.id)} className={`min-h-10 shrink-0 rounded-lg border-2 border-black px-3 text-xs font-bold ${asking === t.id ? 'bg-cubdle-red' : 'bg-white'}`}>
            {asking === t.id ? 'Confirmer' : 'Effacer le nom'}
          </button>
        </div>
      ))}
    </div>
  );
}


// ─── Page ───────────────────────────────────────────────────────────────────

export default function Admin() {
  const [notFound, setNotFound] = useState(() => !localStorage.getItem('access_token'));
  const [tab, setTab] = useState('stats');
  const hide = useCallback(() => setNotFound(true), []);

  if (notFound) return <NotFound />;

  return (
    <div className="flex flex-col items-center px-5 pt-[clamp(8px,2vh,20px)] pb-8">
      <div className="flex w-full max-w-3xl flex-col items-center gap-5">
        <Link to="/" className="flex items-center justify-center py-2 pt-6 transition-transform hover:scale-105">
          <CubdleLogo className="text-[4em] max-[360px]:text-[3.3em]" />
        </Link>
        <span className="font-body text-2xl text-white/80">Admin</span>

        <div className="grid w-full max-w-sm grid-cols-3 gap-2.5">
          {[['stats', 'Stats'], ['players', 'Joueurs'], ['teams', 'Équipes']].map(([slug, label]) => (
            <button
              key={slug}
              onClick={() => setTab(slug)}
              className={`rounded-xl border-4 border-black py-2 font-title text-sm font-extrabold transition-transform hover:scale-105 ${tab === slug ? 'bg-cubdle-yellow' : 'bg-white'}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="w-full">
          {tab === 'stats' && <StatsTab onNotFound={hide} />}
          {tab === 'players' && <PlayersTab onNotFound={hide} />}
          {tab === 'teams' && <TeamsTab onNotFound={hide} />}
        </div>
      </div>
    </div>
  );
}
