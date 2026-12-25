import { useId } from 'react';

/*
 * Badges des modes infinis : une médaille par palier, de plus en plus ornée (lauriers, puis couronne).
 * Icônes propres aux badges : le reste du site garde celles des épreuves (utils/games.js).
 */

// Cadrage au plus près du dessin : tous les badges occupent la même place, avec ou sans lauriers
const MEDAL_BOX = '7 9 50 50';
const FULL_BOX = '0 0 64 64';

const TIERS = {
  bronze: { base: '#D08A4E', light: '#EDB783', dark: '#9C5E2B', leaves: 0, box: MEDAL_BOX },
  silver: { base: '#C6D0DB', light: '#F5F8FB', dark: '#8D9AA9', leaves: 3, box: '0 4.3 64 64' },
  gold: { base: '#F2C93A', light: '#FFF1A3', dark: '#C98F12', leaves: 5, box: FULL_BOX, crown: true },
  rainbow: { base: '#ffffff', light: '#ffffff', dark: '#ffffff', leaves: 5, box: FULL_BOX, crown: true, rainbow: true },
};
/** Pas encore de badge : la médaille à gagner, éteinte. */
const LOCKED = { base: '#d9d6b8', light: '#e9e6c8', dark: '#c4c1a2', leaves: 0, box: MEDAL_BOX, locked: true };
const RAINBOW = ['#F0455A', '#FA9C59', '#F2D24D', '#7BD45A', '#57def6', '#BD71F4'];

// Médaille : centre vertical, rayons du tour et du centre, taille de l'icône
const CENTER = 34;
const OUTER = 23;
const INNER = 18;
const ICON = 23;
const LEAVES = 26;  // rayon des lauriers, en partie glissés sous la médaille

const rad = (deg) => (deg * Math.PI) / 180;
const WEDGES = Array.from({ length: 12 }, (_, i) => {
  const [a, b] = [rad(30 * i - 105), rad(30 * i - 74.5)];
  const point = (angle) => `${(32 + 44 * Math.cos(angle)).toFixed(2)} ${(CENTER + 44 * Math.sin(angle)).toFixed(2)}`;
  return { d: `M32 ${CENTER}L${point(a)}L${point(b)}Z`, fill: RAINBOW[i % 6] };
});
const CUBE = [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => ({ x: 2 + 7 * col, y: 2 + 7 * row })));

/** Icône du jeu sur une base 24 × 24. `paper` : couleur du fond, pour les détails évidés. */
function GameIcon({ game, paper }) {
  if (game === 'nr') {
    return <text x="12" y="17.8" textAnchor="middle" fontSize="16" letterSpacing="-0.3" className="font-title font-bold">NR</text>;
  }
  if (game === 'podium') {
    return (
      <>
        <rect x="8.3" y="3" width="7.4" height="19" rx="1" />
        <rect x="0.8" y="9.5" width="6.9" height="12.5" rx="1" />
        <rect x="16.3" y="13" width="6.9" height="9" rx="1" />
        <path d="M10.2 7.4L12.3 5.6H13.3V12H11.7V7.7L10.9 8.4Z" fill={paper} />
      </>
    );
  }
  if (game === 'compet') {
    return (
      <>
        <circle cx="5" cy="9.5" r="2.9" />
        <circle cx="19" cy="9.5" r="2.9" />
        <path d="M0 21.5V18.5Q0 13.5 5 13.5Q8 13.5 9 15V21.5ZM24 21.5V18.5Q24 13.5 19 13.5Q16 13.5 15 15V21.5Z" />
        <circle cx="12" cy="6.5" r="4" stroke={paper} strokeWidth="1.2" />
        <path d="M5.5 22.5V18Q5.5 11.5 12 11.5Q18.5 11.5 18.5 18V22.5Z" stroke={paper} strokeWidth="1.2" />
      </>
    );
  }
  return CUBE.map(({ x, y }) => <rect key={`${x}-${y}`} x={x} y={y} width="6" height="6" rx="1.2" />);
}

/** Une branche de laurier (celle de gauche ; l'autre est son miroir). */
function Branch({ tier }) {
  return Array.from({ length: tier.leaves }, (_, i) => {
    const angle = 112 + i * 24.5;
    const x = 32 + LEAVES * Math.cos(rad(angle));
    const y = CENTER + LEAVES * Math.sin(rad(angle));
    return (
      <ellipse
        key={i}
        cx={x}
        cy={y}
        rx="7.2"
        ry="4"
        transform={`rotate(${angle + 58} ${x} ${y})`}
        fill={tier.rainbow ? RAINBOW[i] : tier.base}
        stroke="#000"
        strokeWidth="2.4"
      />
    );
  });
}

/** Badge d'un mode infini : le même dessin partout, du classement au badge gagné. Sans palier : médaille éteinte. */
export default function LaurelBadge({ game, tier: tierKey, className = '' }) {
  const id = useId();
  const tier = TIERS[tierKey] ?? LOCKED;
  const line = tier.locked ? '#8b8970' : '#000';

  return (
    <svg viewBox={tier.box} className={`shrink-0 overflow-visible ${className}`} aria-hidden="true">
      <Branch tier={tier} />
      <g transform="translate(64 0) scale(-1 1)"><Branch tier={tier} /></g>

      <clipPath id={`${id}r`}><circle cx="32" cy={CENTER} r={OUTER} /></clipPath>
      <g clipPath={`url(#${id}r)`}>
        {tier.rainbow
          ? WEDGES.map((w) => <path key={w.d} d={w.d} fill={w.fill} />)
          : (
            <>
              <rect width="64" height="64" fill={tier.base} />
              <path d="M0 66L64 2V66Z" fill={tier.dark} fillOpacity="0.6" />
            </>
          )}
      </g>
      <circle cx="32" cy={CENTER} r={OUTER} fill="none" stroke={line} strokeWidth="3.6" />

      {/* Arc-en-ciel : le centre reprend les couleurs du tour, éclaircies */}
      <circle cx="32" cy={CENTER} r={INNER} fill={tier.light} fillOpacity={tier.rainbow ? 0.35 : 1} />
      {!tier.locked && (
        <>
          <clipPath id={`${id}c`}><circle cx="32" cy={CENTER} r={INNER} /></clipPath>
          <g clipPath={`url(#${id}c)`}>
            <path d="M8 44L42 10L49 10L8 51Z" fill="#fff" fillOpacity="0.6" className="badge-shine" />
          </g>
        </>
      )}
      <circle cx="32" cy={CENTER} r={INNER} fill="none" stroke={line} strokeWidth="2" />

      <g transform={`translate(${32 - ICON / 2} ${CENTER - ICON / 2}) scale(${ICON / 24})`} fill={line}>
        <GameIcon game={game} paper={tier.light} />
      </g>

      {tier.crown && (
        <path
          d="M21.5 14.5L18.5 3L26 8L32 1.5L38 8L45.5 3L42.5 14.5Z"
          fill="#F2D24D"
          stroke="#000"
          strokeWidth="3"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
