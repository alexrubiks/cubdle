import { Crown } from 'lucide-react';
import PlayerCube from './PlayerCube';
import { ROYAL_CUBE } from '../../utils/profile';

/** Le joueur vient de peindre le dégradé réservé au créateur : la dernière case est annulée. */
export default function RoyalDecree({ onClose }) {
  return (
    <div className="fixed inset-0 z-[10001] flex items-center justify-center bg-black/60 px-5" onMouseDown={onClose}>
      <div
        role="alertdialog"
        aria-label="Motif interdit"
        className="endless-pop flex w-full max-w-xs flex-col items-center rounded-2xl border-4 border-black bg-[#FDFBD4] p-5 text-center"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <Crown size={74} strokeWidth={1.6} className="-mb-2.5 fill-cubdle-yellow" />
        <PlayerCube cube={ROYAL_CUBE} size={104} />
        <p className="mt-4 font-title text-xl font-extrabold">Halte-là, manant !</p>
        <p className="mb-5 mt-2 font-body text-[0.9375rem] font-bold leading-snug">
          Non, tu n'as pas le droit de faire ce motif car tu n'es pas le Grand Alexrubiks.
        </p>
        <button
          type="button"
          autoFocus
          onClick={onClose}
          className="min-h-12 w-full rounded-xl border-[3px] border-black bg-cubdle-yellow font-title text-[0.9375rem] font-extrabold hover:opacity-90"
        >
          Pardon, Votre Majesté
        </button>
      </div>
    </div>
  );
}
