import { useState } from 'react';
import { CalendarDays, Crown, Flame, Lock, Pencil, SlidersHorizontal, Star, X } from 'lucide-react';
import Banner from './Banner';
import PlayerBadges, { BadgeIcon } from './PlayerBadges';
import LaurelBadge from './LaurelBadge';
import PlayerCube from './PlayerCube';
import { IconButton, Section, Separator } from './ui';
import { GAMES } from '../../utils/games';
import { TIER_NAMES, endlessGame } from '../../utils/endless';
import { labelOf, shortLabelOf } from '../../utils/profile';
import { formatDateFr } from '../../utils/dates';

const STATS = [
  { key: 'days_played', one: 'jour joué', many: 'jours joués', icon: CalendarDays, fill: 'fill-cubdle-blue' },
  { key: 'best_streak', one: 'meilleure série', many: 'meilleure série', icon: Flame, fill: 'fill-cubdle-orange' },
  { key: 'perfects', one: 'perfect', many: 'perfects', icon: Star, fill: 'fill-cubdle-green' },
  { key: 'weeks_won', one: 'semaine gagnée', many: 'semaines gagnées', icon: Crown, fill: 'fill-cubdle-yellow' },
];
const GAME_NAMES = { cubeur: 'Cubeur', compet: 'Compétition', ranking: 'Classement', podium: 'Podium', nr: 'NR', location: 'Localisation' };

const Count = ({ n, one, many }) => (
  <><b className="font-title text-lg font-extrabold">{n}</b> {n > 1 ? many : one}</>
);

/** Prochain badge : meilleur niveau du joueur, sur le niveau à atteindre. */
function NextTier({ tier, level, best }) {
  return (
    <div className="mt-1 max-w-28">
      <div className="h-2 overflow-hidden rounded-full border-2 border-black bg-white">
        <div className="h-full bg-cubdle-green" style={{ width: `${(100 * best) / level}%` }} />
      </div>
      <div className="mt-0.5 font-body text-[0.6875rem] leading-tight">{TIER_NAMES[tier]} : {best}/{level}</div>
    </div>
  );
}

/** Tous les badges du joueur : toucher un badge affiche son explication dessous. */
function BadgeGrid({ badges }) {
  const [openKey, setOpenKey] = useState(null);
  const open = badges.find((b) => b.key === openKey);
  return (
    <>
      <div className="grid grid-cols-4 gap-x-2 gap-y-2 pt-1.5">
        {badges.map((b) => (
          <button
            key={b.key}
            type="button"
            title={labelOf(b)}
            aria-expanded={b.key === openKey}
            onClick={() => setOpenKey(b.key === openKey ? null : b.key)}
            className={`flex flex-col items-center gap-1.5 rounded-xl py-1.5 transition-colors ${b.key === openKey ? 'bg-black/10' : ''}`}
          >
            <BadgeIcon badge={b} className="h-14 w-14" />
            <span className="font-body text-xs">{shortLabelOf(b)}</span>
          </button>
        ))}
      </div>
      <p role="status" className="mt-2 min-h-5 text-center font-body text-sm font-bold">
        {open ? labelOf(open) : <span className="font-normal text-black/60">Touche un badge pour savoir d'où il vient.</span>}
      </p>
    </>
  );
}

/** Profil d'un joueur, le sien (is_me) ou celui d'un autre. */
export default function ProfileView({ profile, onClose, onCustomize, onSettings }) {
  const { stats, top1 } = profile;
  return (
    <>
      <Banner banner={profile.banner} className="h-28 md:h-32">
        {profile.is_me && <IconButton icon={SlidersHorizontal} label="Paramètres" onClick={onSettings} className="absolute left-2.5 top-2.5 z-10" />}
        <IconButton icon={X} label="Fermer" onClick={onClose} className="absolute right-2.5 top-2.5 z-10" />
      </Banner>

      <div className="relative -mt-[4.6rem] flex flex-col items-center px-4 pb-4 md:-mt-12 md:flex-row md:items-end md:gap-5 md:px-7">
        <PlayerCube cube={profile.avatar} size="7.5rem" className="md:scale-110 md:origin-bottom-left md:mr-3" />
        <div className="mt-3 flex min-w-0 max-w-full flex-1 flex-col items-center md:items-start">
          <div className="flex max-w-full items-center gap-1.5">
            <PlayerBadges badges={profile.badges} crowned={profile.crowned} className="h-7 w-7" />
            <h2 className="min-w-0 break-words font-title text-[1.625rem] font-extrabold leading-tight">{profile.pseudo}</h2>
          </div>
          {profile.since && <p className="mt-0.5 font-body text-sm">Joue depuis le {formatDateFr(profile.since, { day: 'numeric', month: 'long', year: 'numeric' }).replace(/^1 /, '1er ')}</p>}
        </div>
        {profile.is_me && (
          <button
            type="button"
            onClick={onCustomize}
            className="mt-3.5 flex h-11 items-center gap-2 rounded-xl border-[3px] border-black bg-cubdle-yellow px-4 font-title text-sm font-extrabold transition-transform hover:scale-105"
          >
            <Pencil size={17} strokeWidth={2.5} /> Personnaliser
          </button>
        )}
      </div>

      <Separator />
      <div className="grid grid-cols-4 gap-1 px-3 py-4 text-center md:px-7">
        {STATS.map(({ key, one, many, icon: Icon, fill }) => (
          <div key={key} className="flex min-w-0 flex-col items-center">
            <Icon size={25} strokeWidth={2.25} className={fill} />
            <span className="font-title text-xl font-extrabold leading-snug">{stats[key]}</span>
            <span className="font-body text-xs leading-tight">{stats[key] > 1 ? many : one}</span>
          </div>
        ))}
      </div>

      <Separator />
      <Section title="Top 1" right={<Count n={top1.total} one="victoire" many="victoires" />}>
        <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
          {GAMES.map((g) => (
            <div key={g.slug} className={`flex flex-col items-center gap-0.5 rounded-xl border-[3px] border-black px-1 py-2 ${g.color}`}>
              <span className="flex items-center gap-1.5">
                <img src={g.icon} alt="" className="h-6 w-6 object-contain" />
                <span className="font-title text-2xl font-extrabold leading-tight">{top1.games[g.slug] ?? 0}</span>
              </span>
              <span className="font-body text-xs font-bold max-[360px]:text-[0.625rem]">{GAME_NAMES[g.slug]}</span>
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between font-body text-sm font-bold">
          Classement général du jour
          <span className="font-title text-xl font-extrabold">{top1.days}</span>
        </div>
      </Section>

      <Separator />
      <div className="md:grid md:grid-cols-2">
        <Section title="Mode infini">
          <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 max-[360px]:gap-x-2">
            {profile.endless.map(({ game, level, tier, next }) => (
              <div key={game} className="flex items-center gap-2 max-[360px]:gap-1.5" title={tier ? labelOf({ type: 'endless', game, tier }) : undefined}>
                <LaurelBadge game={game} tier={tier} className="h-10 w-10 max-[360px]:h-8 max-[360px]:w-8" />
                <div className="min-w-0 flex-1">
                  <div className="font-body text-[0.8125rem] font-bold">{game === 'compet' ? 'Compétition' : endlessGame(game).label}</div>
                  <div className="font-title text-lg font-extrabold leading-tight">{level ? `Niv. ${level}` : '–'}</div>
                  {next && <NextTier {...next} best={level ?? 0} />}
                </div>
              </div>
            ))}
          </div>
        </Section>

        <div className="md:hidden"><Separator /></div>
        <Section title="Badges" right={<Count n={profile.owned_badges.length} one="gagné" many="gagnés" />}>
          {profile.owned_badges.length > 0 ? (
            <BadgeGrid badges={profile.owned_badges} />
          ) : (
            <p className="font-body text-sm text-black/60">Pas encore de badge : ils se gagnent en mode infini.</p>
          )}
        </Section>
      </div>

      <Separator />
      <Section title="Succès" right={<b>Bientôt</b>} className="pb-5">
        <div className="grid grid-cols-6 gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex h-12 items-center justify-center rounded-lg border-2 border-dashed border-black/50 text-black/50">
              <Lock size={18} strokeWidth={2.5} />
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}
