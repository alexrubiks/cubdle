import { formatRecordValue } from '../../utils';
import { formatDateFr } from '../../utils/dates';

/* Affichage d'un NR à deviner : jeu du jour et mode infini. */

export function RecordInfos({ nr }) {
  return (
    <div className="flex items-center justify-center gap-4">
      <img
        src={`/events-icons/${nr.event_id}.svg`}
        alt={nr.event_name}
        className="w-12 h-12 object-contain"
      />
      <div className="flex flex-col">
        <span className="font-title font-extrabold text-lg text-black uppercase">
          {formatRecordValue(nr.value, nr.event_id, nr.record_type)}
        </span>
        {/* épreuve et type sur une ligne, date sur la suivante */}
        <span className="font-body text-sm text-black">
          {nr.event_name} · {nr.record_type === 'average' ? 'moyenne' : 'single'}
        </span>
        <span className="font-body text-xs text-black/70">
          le {formatDateFr(nr.date, { day: 'numeric', month: 'long', year: 'numeric' })}
        </span>
      </div>
    </div>
  );
}

/**
 * Même construction que le tableau du Podium : la ligne de la réponse en haut
 * (??? puis l'indice, verte une fois trouvée), puis les mauvais essais en rouge.
 */
export function NRTable({ guesses, hint }) {
  const victory = guesses.find((g) => g.correct);
  const wrong = [...guesses].filter((g) => !g.correct).reverse(); // ordre chronologique

  const row = 'grid grid-cols-[3rem_1fr_3rem] items-center border-b border-black/10 font-body';

  return (
    <div className="border-2 border-black rounded-xl overflow-hidden bg-white mb-6">
      <div className="grid grid-cols-[3rem_1fr_3rem] bg-black text-white font-body font-bold text-xs uppercase">
        <div />
        <div className="px-3 py-2 text-center">Cubeur</div>
        <div />
      </div>

      <div className={`${row} ${victory ? 'bg-cubdle-green/50' : ''}`}>
        <div className="py-3 text-center text-xl">🏅</div>
        <div className="px-3 py-3 text-center font-bold text-base md:text-lg">
          {victory ? victory.name : hint ? `${hint}...` : '???'}
        </div>
        <div />
      </div>

      {wrong.map((guess) => (
        <div key={guess.wca_id} className={`${row} bg-cubdle-red/75`}>
          <div className="py-2 text-center">❌</div>
          <div className="px-3 py-2 text-center font-bold text-base md:text-lg">{guess.name}</div>
          <div />
        </div>
      ))}
    </div>
  );
}

/**
 * Record déjà trouvé (historique du mode infini) : icône, puis temps, type et date sur trois
 * lignes, et le nom à droite. Sans cadre, posé directement sur le fond.
 */
export function RecordLine({ nr, name, attempts }) {
  return (
    <div className="flex items-center gap-3 text-black">
      <img src={`/events-icons/${nr.event_id}.svg`} alt={nr.event_name} title={nr.event_name} className="h-9 w-9 shrink-0 object-contain" />
      <div className="flex shrink-0 flex-col font-body text-xs leading-tight">
        <span className="font-title text-sm font-extrabold">{formatRecordValue(nr.value, nr.event_id, nr.record_type)}</span>
        <span>{nr.record_type === 'average' ? 'average' : 'single'}</span>
        <span className="tabular-nums">{nr.date.split('-').reverse().join('/')}</span>
      </div>
      <div className="ml-auto flex min-w-0 flex-col items-end font-body leading-tight">
        <span className="max-w-full truncate text-sm font-bold text-white">{name}</span>
        <span className="text-xs">{attempts} essai{attempts > 1 ? 's' : ''}</span>
      </div>
    </div>
  );
}
