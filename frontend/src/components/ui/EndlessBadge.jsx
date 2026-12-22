import { useRef, useState } from 'react';
import { Infinity as InfinityIcon } from 'lucide-react';
import { BADGE_TIERS, SHOW_BADGES, badgeLabel } from '../../utils/endless';

const BACKGROUNDS = {
  bronze: '#D08A4E',
  silver: '#CDD5DE',
  gold: '#F2D24D',
  rainbow: 'conic-gradient(#F0455A, #FA9C59, #F2D24D, #7BD45A, #57def6, #BD71F4, #F0455A)',
};

/**
 * Badge des modes infinis (User.endless_badges = {jeu: palier}, donné par le serveur) : un ∞ à la
 * couleur du meilleur palier. Un tap affiche 2 s le détail, un jeu par ligne.
 */
export default function EndlessBadge({ badges, size = 22 }) {
  const [open, setOpen] = useState(false);
  const timer = useRef(null);
  const won = Object.entries(badges ?? {})
    .sort((a, b) => BADGE_TIERS.indexOf(b[1]) - BADGE_TIERS.indexOf(a[1]));
  if (!SHOW_BADGES || won.length === 0) return null;
  const labels = won.map(([game, tier]) => badgeLabel(game, tier));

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
        aria-label={labels.join(', ')}
        title={labels.join('\n')}
        style={{ width: size, height: size, background: BACKGROUNDS[won[0][1]] }}
        className="flex items-center justify-center rounded-full border-2 border-black transition-transform hover:scale-110"
      >
        <InfinityIcon size={size * 0.7} strokeWidth={3} className="text-black" />
      </button>
      {open && (
        <span className="absolute left-[calc(100%+6px)] top-1/2 z-10 -translate-y-1/2 whitespace-nowrap rounded-lg bg-black px-2 py-1 font-body text-[0.6875rem] font-bold text-white">
          {labels.map((label) => <span key={label} className="block">{label}</span>)}
        </span>
      )}
    </span>
  );
}
