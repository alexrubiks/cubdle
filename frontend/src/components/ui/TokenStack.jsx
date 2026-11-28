import { useCountdown } from '../../utils/useCountdown';

/*
 * Jetons de partie du mode infini, en « chenille » : les jetons se chevauchent,
 * le plus au fond (à gauche) est dépensé en premier.
 * Le chrono n'apparaît que pendant une recharge.
 */

const SIZES = {
  md: { coin: 'h-8 w-8 border-[3px]', inner: 'inset-[3px] border-2', overlap: '-ml-3' },
  sm: { coin: 'h-5 w-5 border-2', inner: 'inset-[2px] border', overlap: '-ml-2' },
};

export function Coins({ tokens, max, size = 'md' }) {
  const s = SIZES[size];
  return (
    <span className="inline-flex items-center" aria-label={`${tokens} jeton${tokens > 1 ? 's' : ''} sur ${max}`} title={`${tokens} jeton${tokens > 1 ? 's' : ''} de partie`}>
      {Array.from({ length: max }, (_, i) => {
        const full = i >= max - tokens; // les jetons vides sont au fond (à gauche)
        return (
          <span
            key={i}
            style={{ zIndex: i + 1 }}
            className={`relative shrink-0 rounded-full ${s.coin} ${i > 0 ? s.overlap : ''} ${
              full ? 'border-black bg-cubdle-yellow shadow-[2px_0_0_rgba(0,0,0,0.35)]' : 'border-black/30 border-dashed bg-white/40'
            }`}
          >
            {full && <span className={`absolute rounded-full border-black/25 ${s.inner}`} />}
          </span>
        );
      })}
    </span>
  );
}

/** Jetons + chrono « prochain jeton dans » (seulement si une recharge est en cours). */
export default function TokenStack({ tokens, max, nextAt, onRefill, size = 'md', timerClassName = 'text-black/50' }) {
  const left = useCountdown(nextAt, onRefill);
  return (
    <div className="flex flex-col items-end gap-1">
      <Coins tokens={tokens} max={max} size={size} />
      {left && (
        <span className={`font-body text-[0.6875rem] whitespace-nowrap ${timerClassName}`}>
          Prochain jeton dans <span className="font-bold tabular-nums">{left}</span>
        </span>
      )}
    </div>
  );
}
