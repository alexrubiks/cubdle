import { useId } from 'react';
import { colorOf } from '../../utils/profile';

const SQUARES = [[0, 0], [1, 0], [0, 1], [2, 1], [1, 2], [3, 2], [3, 0]];

/** Bandeau du haut du profil : une couleur et un motif discret par-dessus. */
export default function Banner({ banner, className = '', children }) {
  const id = useId();
  const { hex, dark } = colorOf(banner.color);
  return (
    <div className={`relative overflow-hidden border-b-4 border-black ${className}`} style={{ background: hex }}>
      {banner.pattern !== 'uni' && (
        <svg width="100%" height="100%" className="absolute inset-0" aria-hidden="true">
          <defs>
            {banner.pattern === 'points' ? (
              <pattern id={id} width="44" height="44" patternUnits="userSpaceOnUse">
                <circle cx="11" cy="11" r="7" />
                <circle cx="33" cy="33" r="7" />
              </pattern>
            ) : (
              <pattern id={id} width="144" height="108" patternUnits="userSpaceOnUse">
                {SQUARES.map(([x, y]) => <rect key={`${x}${y}`} x={x * 36 + 3} y={y * 36 + 3} width="30" height="30" />)}
              </pattern>
            )}
          </defs>
          <g fill={dark ? '#fff' : '#000'} opacity="0.14">
            <rect width="100%" height="100%" fill={`url(#${id})`} />
          </g>
        </svg>
      )}
      {children}
    </div>
  );
}
