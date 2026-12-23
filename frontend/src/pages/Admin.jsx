import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Heart, Pencil, Check, X, Search, RotateCcw } from 'lucide-react';
import { Coins } from '../components/ui/TokenStack';
import CubdleLogo from '../components/ui/CubdleLogo';
import NotFound from './NotFound';
import { GAMES } from '../utils/games';
import { addDays, formatDateFr, getParisToday, ARCHIVE_START } from '../utils/dates';
import { fetchAdminStats, fetchAdminUsers, updateAdminUser } from '../utils/admin';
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

/** Joueurs actifs par jour (30 derniers jours) : barres fines, info-bulle au survol. */
function PlayersChart({ series }) {
  const [hover, setHover] = useState(null);
  const W = 600, H = 160, PAD_L = 28, PAD_B = 20, PAD_T = 8;
  const max = Math.max(1, ...series.map((d) => d.players));
  const step = (W - PAD_L) / series.length;
  const barW = Math.max(2, step - 2); // 2 px d'écart entre les barres
  const y = (v) => PAD_T + (H - PAD_T - PAD_B) * (1 - v / max);
  const ticks = [0, Math.round(max / 2), max].filter((v, i, a) => a.indexOf(v) === i);
  const hovered = hover != null ? series[hover] : null;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Joueurs actifs par jour">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD_L} x2={W} y1={y(t)} y2={y(t)} stroke="rgba(0,0,0,0.08)" />
            <text x={PAD_L - 6} y={y(t) + 3} textAnchor="end" className="fill-black/50 font-body text-[10px]">{t}</text>
          </g>
        ))}
        {series.map((d, i) => {
          const x = PAD_L + i * step + 1;
          const top = y(d.players);
          const h = H - PAD_B - top;
          return (
            <g key={d.date} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              {/* zone de survol plus large que la barre */}
              <rect x={PAD_L + i * step} y={PAD_T} width={step} height={H - PAD_T - PAD_B} fill="transparent" />
              {d.players > 0 && (
                <path
                  d={`M${x},${H - PAD_B} V${top + Math.min(4, h)} Q${x},${top} ${x + Math.min(4, barW / 2)},${top} H${x + barW - Math.min(4, barW / 2)} Q${x + barW},${top} ${x + barW},${top + Math.min(4, h)} V${H - PAD_B} Z`}
                  className={hover === i ? 'fill-cubdle-red' : 'fill-cubdle-background'}
                />
              )}
              {(i % 7 === 0 || (i === series.length - 1 && i % 7 >= 3)) && (
                <text x={x + barW / 2} y={H - 6} textAnchor="middle" className="fill-black/50 font-body text-[10px]">{short(d.date)}</text>
              )}
            </g>
          );
        })}
        <line x1={PAD_L} x2={W} y1={H - PAD_B} y2={H - PAD_B} stroke="rgba(0,0,0,0.25)" />
      </svg>
      {hovered && (
        <div className="pointer-events-none absolute right-0 top-0 rounded-lg bg-black px-2 py-1 font-body text-[0.6875rem] text-white">
          <div className="font-bold">{formatDateFr(hovered.date, { weekday: 'short', day: 'numeric', month: 'short' })} : {hovered.players} joueur{hovered.players > 1 ? 's' : ''}</div>
          {GAMES.filter((g) => hovered.games[g.slug]).map((g) => (
            <div key={g.slug}>{GAME_LABELS[g.slug]} : {hovered.games[g.slug]}</div>
          ))}
        </div>
      )}
    </div>
  );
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
              sub={t.endless_runs ? `${t.endless_players} joueur${t.endless_players > 1 ? 's' : ''} · record Cubeur niv. ${t.endless_best_level}` : null}
            />
          </div>
        )}
        {current?.announcement_seen !== undefined && (
          <p className="text-center font-body text-xs text-black/60">
            Annonce des nouveaux modes infinis : vue par <strong>{current.announcement_seen}</strong> joueur{current.announcement_seen > 1 ? 's' : ''} connecté{current.announcement_seen > 1 ? 's' : ''} au total
          </p>
        )}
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
            <h2 className="mb-1 font-title font-extrabold uppercase">Joueurs actifs par jour</h2>
            <p className="mb-3 font-body text-xs text-black/50">30 derniers jours jusqu'à la fin de la période (parties à l'heure uniquement)</p>
            <PlayersChart series={current.series} />
          </div>
        </>
      )}
    </div>
  );
}


// ─── Joueurs ────────────────────────────────────────────────────────────────

function PlayerRow({ user, onChange }) {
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

  return (
    <div className="flex items-center gap-3 rounded-lg bg-black/5 px-3 py-2">
      <button
        onClick={() => save({ is_supporter: !user.is_supporter })}
        disabled={saving}
        title={user.is_supporter ? 'Retirer le badge ❤️' : 'Donner le badge ❤️'}
        className="shrink-0 transition-transform hover:scale-110 disabled:opacity-50"
      >
        <Heart size={22} strokeWidth={2.5} className={user.is_supporter ? 'text-black fill-cubdle-red' : 'text-black/25'} />
      </button>

      <div className="flex min-w-0 flex-1 flex-col">
        {editing ? (
          <div className="flex items-center gap-1.5">
            <input
              autoFocus
              value={pseudo}
              maxLength={PSEUDO_MAX_LENGTH}
              onChange={(e) => setPseudo(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') savePseudo();
                if (e.key === 'Escape') { setEditing(false); setPseudo(user.pseudo); setError(null); }
              }}
              className="min-w-0 flex-1 rounded-lg border-2 border-black px-2 py-0.5 font-body text-sm font-bold"
            />
            <button onClick={savePseudo} disabled={saving} title="Valider" className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-black bg-cubdle-yellow">
              <Check size={14} strokeWidth={3} />
            </button>
            <button onClick={() => { setEditing(false); setPseudo(user.pseudo); setError(null); }} title="Annuler" className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-black bg-white">
              <X size={14} strokeWidth={3} />
            </button>
          </div>
        ) : (
          <span className="flex min-w-0 items-center gap-1.5 font-body text-sm font-bold">
            <span className="truncate">{user.pseudo}</span>
            <button onClick={() => setEditing(true)} title="Modifier le pseudo" className="shrink-0 hover:opacity-60">
              <Pencil size={13} strokeWidth={2.5} />
            </button>
          </span>
        )}
        {/* Une info par ligne */}
        <div className="flex flex-col font-body text-[0.6875rem] leading-snug text-black/50">
          <a href={`https://www.worldcubeassociation.org/persons/${user.wca_id}`} target="_blank" rel="noreferrer" className="w-fit underline-offset-2 hover:underline">{user.wca_id}</a>
          <span>
            {user.days_played} jour{user.days_played > 1 ? 's' : ''} joué{user.days_played > 1 ? 's' : ''}
            {user.days_played > 0 && ` (${user.days_live ?? 0} en direct · ${user.days_late ?? 0} rattrapé${(user.days_late ?? 0) > 1 ? 's' : ''})`}
          </span>
          {user.last_played && <span>Dernier jour joué : {short(String(user.last_played))}</span>}
          {user.streak_best > 0 && <span>🔥 Meilleure série : {user.streak_best}</span>}
          {user.endless_best_level && <span>∞ Mode infini Cubeur : niv. {user.endless_best_level}</span>}
        </div>
        {error && <span className="font-body text-xs font-bold text-red-600">{error}</span>}
      </div>

      {/* Série en cours, comme dans le menu : grisée tant que les jeux du jour ne sont pas tous finis */}
      {user.streak_current > 0 && (
        <span
          title={user.streak_today_done
            ? `Série de ${user.streak_current} jour${user.streak_current > 1 ? 's' : ''}, jeux du jour terminés`
            : `Série de ${user.streak_current} jour${user.streak_current > 1 ? 's' : ''}, jeux du jour pas encore tous terminés`}
          className="flex shrink-0 items-center gap-1 font-title text-lg font-extrabold leading-none"
        >
          <span className={user.streak_today_done ? '' : 'grayscale opacity-60'}>🔥</span>
          <span className={user.streak_today_done ? 'text-black' : 'text-black/40'}>{user.streak_current}</span>
        </span>
      )}

      {/* Jetons du mode infini : un clic les remet au maximum */}
      <button
        onClick={() => save({ endless_tokens: user.endless_max_tokens })}
        disabled={saving || user.endless_tokens >= user.endless_max_tokens}
        title={user.endless_tokens >= user.endless_max_tokens ? 'Jetons au maximum' : 'Remettre les jetons du mode infini au maximum'}
        className="flex shrink-0 items-center gap-1.5 rounded-full border-2 border-black bg-white px-2 py-1 transition-transform hover:scale-105 disabled:cursor-default disabled:border-black/20 disabled:hover:scale-100"
      >
        <Coins tokens={user.endless_tokens} max={user.endless_max_tokens} size="sm" />
        {user.endless_tokens < user.endless_max_tokens && <RotateCcw size={14} strokeWidth={3} />}
      </button>
    </div>
  );
}

function PlayersTab({ onNotFound }) {
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState(null);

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

  const replace = (updated) => setUsers((list) => list.map((u) => (u.id === updated.id ? { ...u, is_supporter: updated.is_supporter, pseudo: updated.pseudo, endless_tokens: updated.endless_tokens } : u)));
  const supporters = users?.filter((u) => u.is_supporter).length ?? 0;

  return (
    <div className={`${CARD} flex flex-col gap-3`}>
      <div className="relative">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-black/40" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Pseudo ou ID WCA…"
          className="w-full rounded-xl border-2 border-black bg-white py-2 pl-9 pr-3 font-body text-sm outline-none focus:border-cubdle-yellow"
        />
      </div>
      {users && (
        <span className="font-body text-xs text-black/50">
          {users.length} joueur{users.length > 1 ? 's' : ''} · {supporters} soutien{supporters > 1 ? 's' : ''} ❤️
        </span>
      )}
      {users === null ? (
        <p className="py-4 text-center font-body text-sm text-black/50">Chargement...</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {users.map((u) => <PlayerRow key={u.id} user={u} onChange={replace} />)}
        </div>
      )}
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

        <div className="grid w-full max-w-sm grid-cols-2 gap-2.5">
          {[['stats', 'Stats'], ['players', 'Joueurs']].map(([slug, label]) => (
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
          {tab === 'stats' ? <StatsTab onNotFound={hide} /> : <PlayersTab onNotFound={hide} />}
        </div>
      </div>
    </div>
  );
}
