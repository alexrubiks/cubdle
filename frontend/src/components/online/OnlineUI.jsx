import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import CubdleLogo from '../ui/CubdleLogo';
import { useStartAtTop } from '../../utils/online';

/* Éléments communs aux pages du jeu en ligne. */

export const CARD = 'w-full rounded-2xl border-4 border-black bg-[#FDFBD4] p-5 max-[425px]:p-4';
export const BIG_BUTTON = 'flex items-center justify-center gap-2 rounded-xl border-4 border-black px-5 py-3 font-title font-extrabold text-lg max-[425px]:text-base transition-transform hover:scale-[1.03] active:scale-95 disabled:opacity-50 disabled:hover:scale-100';

export function OnlineHeader({ title = 'Jeu en ligne' }) {
  return (
    <div className="flex flex-col items-center">
      <Link to="/" className="flex items-center justify-center py-2 pt-6 md:pt-8 transition-transform hover:scale-105 active:scale-95">
        <CubdleLogo className="text-[4em] max-[360px]:text-[3.3em] md:text-[6em]" />
      </Link>
      {title && <h1 className="mt-1 font-body text-2xl max-[360px]:text-xl text-white/80">{title}</h1>}
    </div>
  );
}

export function OnlinePage({ title, children }) {
  useStartAtTop();
  return (
    <div className="flex flex-col items-center px-5 pb-10">
      <OnlineHeader title={title} />
      <div className="mt-4 flex w-full max-w-md flex-col gap-3.5">{children}</div>
    </div>
  );
}

/** Petit bouton de retour, plus discret que les autres. */
export function BackButton({ children = 'Retour', onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-11 items-center gap-1.5 self-center rounded-xl border-2 border-black bg-white px-4 font-body text-sm font-bold transition-transform active:scale-95"
    >
      <ArrowLeft size={16} strokeWidth={3} />
      {children}
    </button>
  );
}
