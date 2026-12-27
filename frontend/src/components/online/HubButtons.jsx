import { useNavigate } from 'react-router-dom';
import { CalendarDays, Infinity as InfinityIcon, Trophy } from 'lucide-react';

/*
 * Accueil : les quatre boutons du bas, creusés autour d'un rond central (jeu en ligne).
 * Tout est dessiné en SVG : un seul bouton est défini (en haut à gauche), les autres sont ses reflets.
 */
const W = 340;
const H = 114;
const CX = W / 2;
const CY = H / 2;
const HALF_GAP = 6.5;  // demi-espace entre deux boutons
const CUT = 13;        // coin extérieur coupé
const ROUND = 10;      // autres coins, arrondis
const HOLLOW = 36;     // rayon du creux autour du rond
const EDGE = 2;        // demi-épaisseur du contour

const RIGHT = CX - HALF_GAP;
const BOTTOM = CY - HALF_GAP;
const HOLLOW_Y = CY - Math.sqrt(HOLLOW ** 2 - (CX - RIGHT) ** 2);
const HOLLOW_X = CX - Math.sqrt(HOLLOW ** 2 - (CY - BOTTOM) ** 2);
const SHAPE = [
  `M${EDGE + CUT} ${EDGE}`,
  `H${RIGHT - ROUND}Q${RIGHT} ${EDGE} ${RIGHT} ${EDGE + ROUND}`,
  `V${HOLLOW_Y}A${HOLLOW} ${HOLLOW} 0 0 0 ${HOLLOW_X} ${BOTTOM}`,
  `H${EDGE + ROUND}Q${EDGE} ${BOTTOM} ${EDGE} ${BOTTOM - ROUND}`,
  `V${EDGE + CUT}Z`,
].join('');

const ICON = 16;
const ICON_GAP = 5;

/** Bouton SVG accessible : clic, Entrée ou Espace. */
function SvgButton({ label, onClick, children }) {
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        onClick();
      }}
      className="hub-button cursor-pointer outline-none"
    >
      {children}
    </g>
  );
}

/** `x` : centre du titre depuis le bord extérieur ; `width` : largeur du texte (même place avec toute police). */
function Corner({ right, bottom, fill, icon: Icon, iconStroke = 2.5, label, x, width, onClick, children }) {
  const center = right ? W - x : x;
  const y = bottom ? H - 26 : 26;
  const iconWidth = Icon ? ICON + ICON_GAP : 0;
  const start = center - (width + iconWidth) / 2;
  return (
    <SvgButton label={label} onClick={onClick}>
      <path
        d={SHAPE}
        transform={`translate(${right ? W : 0} ${bottom ? H : 0}) scale(${right ? -1 : 1} ${bottom ? -1 : 1})`}
        className={fill}
        stroke="#000"
        strokeWidth={EDGE * 2}
        strokeLinejoin="round"
      />
      {Icon && <Icon x={start} y={y - ICON / 2} width={ICON} height={ICON} strokeWidth={iconStroke} />}
      <text x={start + iconWidth} y={y + 4.8} textLength={width} lengthAdjust="spacingAndGlyphs">{label}</text>
      {children}
    </SvgButton>
  );
}

function Globe() {
  return (
    <svg
      x={CX - 18.5} y={CY - 18.5} width={37} height={37} viewBox="0 0 24 24"
      fill="none" stroke="#0088f7" strokeWidth={1.45} strokeLinecap="round"
    >
      <circle cx="12" cy="12" r="10.4" />
      <ellipse cx="12" cy="12" rx="5.4" ry="10.4" />
      <path d="M12 1.6v20.8M1.6 12h20.8M3.5 6.1Q12 9.3 20.5 6.1M3.5 17.9Q12 14.7 20.5 17.9" />
    </svg>
  );
}

export default function HubButtons({ onLeaderboard, onHowToPlay, hasNews }) {
  const navigate = useNavigate();
  return (
    <svg
      viewBox={`-2 -2 ${W + 4} ${H + 4}`}
      className="mt-6 block w-[93%] overflow-visible font-title text-[14px] font-extrabold"
    >
      <Corner fill="fill-cubdle-blue" icon={CalendarDays} label="Anciens défis" x={72} width={93} onClick={() => navigate('/archives')} />
      <Corner right fill="fill-cubdle-red" icon={InfinityIcon} iconStroke={3} label="Mode infini" x={72} width={79} onClick={() => navigate('/infini')}>
        {hasNews && (
          <g className="endless-pop" style={{ transformBox: 'fill-box', transformOrigin: 'center' }}>
            <circle cx={W - 4} cy={5} r={10.5} className="fill-cubdle-yellow" stroke="#000" strokeWidth={3} />
            <text x={W - 4} y={9.8} textAnchor="middle">!</text>
          </g>
        )}
      </Corner>
      <Corner bottom fill="fill-cubdle-yellow" icon={Trophy} iconStroke={2} label="Classements" x={72} width={87} onClick={onLeaderboard} />
      <Corner right bottom fill="fill-white" label="Comment jouer" x={70} width={102} onClick={onHowToPlay} />
      <SvgButton label="Jeu en ligne" onClick={() => navigate('/online')}>
        <circle cx={CX} cy={CY} r={26} fill="#fff" stroke="#000" strokeWidth={EDGE * 2} />
        <Globe />
      </SvgButton>
    </svg>
  );
}
