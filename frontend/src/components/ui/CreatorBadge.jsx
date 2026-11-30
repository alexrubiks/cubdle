import { useRef, useState } from 'react';

// Motif « progression » : chaque diagonale d'une couleur, de la case fausse au bleu Cubdle
const DIAGONALS = ['#F0455A', '#FA9C59', '#F2D24D', '#7BD45A', '#57def6'];

/** Mini cube 3×3 dessiné (pas un caractère : impossible à imiter dans un pseudo). */
export function MiniCube({ size = 22, className = '' }) {
  // Dessiné sur une base 22 × 22, mis à l'échelle par width/height
  const pad = 2;
  const gap = 1.5;
  const cell = (22 - 2 * pad - 2 * gap) / 3;
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" className={className} aria-hidden="true">
      <rect width="22" height="22" rx="5" fill="#000" />
      {Array.from({ length: 9 }, (_, i) => {
        const col = i % 3;
        const row = Math.floor(i / 3);
        return (
          <rect
            key={i}
            x={pad + col * (cell + gap)}
            y={pad + row * (cell + gap)}
            width={cell}
            height={cell}
            rx="1.5"
            fill={DIAGONALS[col + row]}
          />
        );
      })}
    </svg>
  );
}

/**
 * Badge « Créateur de Cubdle » (User.is_creator, coché dans l'admin Django).
 * Même comportement que le cœur des soutiens : un tap affiche la bulle 2 s.
 */
export default function CreatorBadge({ size = 22 }) {
  const [open, setOpen] = useState(false);
  const timer = useRef(null);
  const label = 'Créateur de Cubdle';

  return (
    <span className="relative shrink-0 inline-flex">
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
        <MiniCube size={size} className="max-[425px]:h-[18px] max-[425px]:w-[18px]" />
      </button>
      {open && (
        <span className="absolute left-[calc(100%+6px)] top-1/2 z-10 -translate-y-1/2 whitespace-nowrap rounded-lg bg-black px-2 py-1 font-body text-[0.6875rem] font-bold text-white">
          {label}
        </span>
      )}
    </span>
  );
}
