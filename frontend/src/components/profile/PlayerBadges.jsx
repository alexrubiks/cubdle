import { useRef, useState } from 'react';
import { Crown, Heart } from 'lucide-react';
import CompBadge from '../comps/CompBadge';
import LaurelBadge from './LaurelBadge';
import { badgeImage } from '../../utils/badges';
import { ROYAL_CUBE, colorOf, labelOf } from '../../utils/profile';

const LIST_SIZE = 'h-6 w-6';  // le même pour tous les badges
const CROWN = { key: 'crown', type: 'crown' };

/** Mini cube du créateur, avec son dégradé. */
function MiniCube({ className }) {
  return (
    <svg viewBox="-1 -1 24 24" className={`shrink-0 ${className}`} aria-hidden="true">
      <rect width="22" height="22" rx="5" fill="#000" />
      {ROYAL_CUBE.map((key, i) => (
        <rect key={i} x={2 + 6.5 * (i % 3)} y={2 + 6.5 * Math.floor(i / 3)} width="5" height="5" rx="1.5" fill={colorOf(key).hex} />
      ))}
    </svg>
  );
}

/** Dessin d'un badge, sans interaction. Icônes dessinées, impossibles à imiter dans un pseudo. */
export function BadgeIcon({ badge, className = LIST_SIZE }) {
  if (badge.type === 'endless') {
    return <LaurelBadge game={badge.game} tier={badge.tier} className={className} />;
  }
  if (badge.type === 'comp') return <CompBadge badge={badge} className={className} />;
  if (badge.type === 'collection') {
    return <img src={badgeImage(badge.key, badge.tier)} alt="" className={`shrink-0 ${className}`} />;
  }
  return <SimpleBadge type={badge.type} className={className} />;
}

function SimpleBadge({ type, className }) {
  if (type === 'crown') return <Crown strokeWidth={2.5} className={`shrink-0 fill-cubdle-yellow text-black ${className}`} />;
  if (type === 'creator') return <MiniCube className={className} />;
  return <Heart strokeWidth={2.5} className={`shrink-0 fill-cubdle-red text-black ${className}`} />;
}

/** Badge avec son explication : un tap affiche la bulle 2 s. */
function TapBadge({ badge, className }) {
  const [open, setOpen] = useState(false);
  const timer = useRef(null);
  const label = labelOf(badge);
  return (
    <span className="relative inline-flex shrink-0">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setOpen(false), 2000);
        }}
        aria-label={label}
        title={label}
        className="block leading-none transition-transform hover:scale-110"
      >
        <BadgeIcon badge={badge} className={className} />
      </button>
      {open && (
        <span className="absolute left-[calc(100%+6px)] top-1/2 z-10 w-max max-w-40 -translate-y-1/2 rounded-lg bg-black px-2 py-1 text-left font-body text-[0.6875rem] font-bold leading-tight text-white">
          {label}
        </span>
      )}
    </span>
  );
}

/**
 * Badges d'un joueur (`badges`, donnés par le serveur) : un seul devant un pseudo, trois dans le profil.
 * Avec la couronne de la semaine : la couronne à la place du badge.
 */
export default function PlayerBadges({ badges = [], crowned = false, className, interactive = true }) {
  const shown = crowned ? [CROWN] : badges;
  if (shown.length === 0) return null;
  const Badge = interactive ? TapBadge : BadgeIcon;
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {shown.map((badge) => <Badge key={badge.key} badge={badge} className={className} />)}
    </span>
  );
}
