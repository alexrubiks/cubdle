const RAINBOW = ['#F0455A', '#FA9C59', '#F2D24D', '#7BD45A', '#57def6', '#BD71F4'];
// De plus en plus spectaculaire à chaque palier
const TIERS = {
  bronze: { confetti: 16, colors: ['#D08A4E', '#EDB783', '#FDFBD4'] },
  silver: { confetti: 28, colors: ['#C6D0DB', '#F5F8FB', '#57def6'] },
  gold: { confetti: 48, colors: ['#F2D24D', '#FFF1A3', '#FA9C59'], rays: '#F2D24D' },
  rainbow: { confetti: 80, colors: RAINBOW, rays: '#ffffff' },
};

/** Trajectoires réparties en cercle, sans hasard : le rendu ne change pas si la page se redessine. */
function confettiStyle(i, count, colors) {
  const angle = (i / count) * 2 * Math.PI + (i % 3) * 0.4;
  const distance = 9 + ((i * 7) % 11);  // rem
  return {
    background: colors[i % colors.length],
    '--x': `${(Math.cos(angle) * distance).toFixed(1)}rem`,
    '--y': `${(Math.sin(angle) * distance - 3).toFixed(1)}rem`,
    '--turn': `${(i % 2 ? 1 : -1) * (180 + ((i * 53) % 360))}deg`,
    animationDelay: `${150 + ((i * 37) % 250)}ms`,
  };
}

/** Badge gagné, en plein écran jusqu'à « Continuer ». `children` : le dessin (h-full w-full). */
export default function Celebration({ tier, title, text, onClose, children }) {
  const { confetti, colors, rays } = TIERS[tier];
  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center overflow-hidden bg-black/85 px-5">
      <div role="alertdialog" aria-modal="true" aria-label={title} className="relative flex w-full max-w-sm flex-col items-center text-center text-white">
        <div className="relative mb-8 h-44 w-44">
          {rays && (
            <svg viewBox="-50 -50 100 100" className="badge-rays absolute -inset-[70%] h-[240%] w-[240%]" aria-hidden="true">
              {Array.from({ length: 12 }, (_, i) => (
                <path key={i} d="M0 0L-5 -50H5Z" transform={`rotate(${i * 30})`} fill={tier === 'rainbow' ? RAINBOW[i % 6] : rays} opacity="0.35" />
              ))}
            </svg>
          )}
          {Array.from({ length: confetti }, (_, i) => (
            <span key={i} className="badge-confetti absolute left-1/2 top-1/2 h-2.5 w-2.5 rounded-[2px]" style={confettiStyle(i, confetti, colors)} aria-hidden="true" />
          ))}
          <div className="badge-reveal relative h-full w-full">{children}</div>
        </div>
        <p className="endless-pop font-title text-[1.75rem] font-extrabold leading-tight" style={{ animationDelay: '450ms' }}>{title}</p>
        <p className="mb-6 mt-1.5 font-body text-base font-medium">{text}</p>
        <button
          type="button"
          autoFocus
          onClick={onClose}
          className="min-h-12 rounded-xl border-4 border-black bg-cubdle-yellow px-8 font-title text-lg font-extrabold text-black transition-transform hover:scale-105 active:scale-95"
        >
          Continuer
        </button>
      </div>
    </div>
  );
}
