import { formatRecordValue } from '../../utils';

/* Affichage d'un podium à deviner : jeu du jour et mode infini. */

const MEDALS = { 1: "🥇", 2: "🥈", 3: "🥉" };
const MEDAL_COLORS = { 1: "bg-yellow-300/50", 2: "bg-gray-300/70", 3: "bg-orange-300/50" };

export function PodiumInfos({ eventSlug, eventName, competitionName }) {
  return (
    <div className="flex items-center justify-center gap-4">
      <img src={`/events-icons/${eventSlug}.svg`} alt={eventName} className="w-12 h-12 object-contain" />
      <div className="flex flex-col">
        <span className="font-title font-extrabold text-lg text-black uppercase">{competitionName}</span>
        <span className="font-body text-sm text-black">{eventName}</span>
      </div>
    </div>
  );
}

/** Les personnes du podium, une par ligne (carte de fin de partie du mode infini). */
export function PodiumNames({ podium }) {
  return (
    <ol className="flex flex-col gap-1 font-body text-base font-bold text-black">
      {podium.map((p) => <li key={`${p.position}-${p.name}`}>{MEDALS[p.position]} {p.name}</li>)}
    </ol>
  );
}

/** Podium déjà trouvé (historique du mode infini), sans cadre : épreuve et championnat, puis le podium. */
export function PodiumLine({ level }) {
  const { question, rows, attempts } = level;
  const podium = rows.filter((r) => r.correct).sort((a, b) => a.slot - b.slot);
  return (
    <div className="flex items-center gap-3 text-black">
      <img src={`/events-icons/${question.event_id}.svg`} alt={question.event_name} title={question.event_name} className="h-9 w-9 shrink-0 object-contain" />
      <div className="flex min-w-0 flex-1 flex-col font-body text-xs leading-tight">
        <span className="font-title text-sm font-extrabold">{question.competition_name}</span>
        <span>{question.event_name}</span>
        <span>{attempts} erreur{attempts > 1 ? 's' : ''}</span>
      </div>
      <ol className="flex min-w-0 flex-1 flex-col font-body text-xs font-bold leading-snug text-white">
        {podium.map((r) => <li key={r.id} className="truncate">{MEDALS[r.position]} {r.name}</li>)}
      </ol>
    </div>
  );
}

/**
 * Valeur sur laquelle la personne est classée : moyenne, ou single (finale en
 * "Best of", BLD, ou moyenne DNF dans une finale à la moyenne -> mention "single").
 */
function ScoreCell({ score, scoreType, rankedBy, eventSlug }) {
  if (score == null) return "—";
  const type = scoreType ?? rankedBy;
  return (
    <div className="flex flex-col items-center leading-tight">
      <span>{score > 0 ? formatRecordValue(score, eventSlug, type) : "DNF"}</span>
      {type === "single" && rankedBy === "average" && (
        <span className="font-body text-[0.625rem] font-normal uppercase tracking-wide text-black/50">single</span>
      )}
    </div>
  );
}

function scoreHeader(rankedBy, eventSlug) {
  if (eventSlug === "333mbf") return "Score";
  return rankedBy === "average" ? "Moyenne" : "Single";
}

function PodiumRow({ medal, cubeur, eventSlug, color, hint, rankedBy }) {
  return (
    <div
      className={`grid grid-cols-3 items-center border-b border-black/10 font-body text-sm ${
        cubeur ? color : ''
      }`}
    >
      <div className="px-3 py-3 text-center text-xl">
        {medal}
      </div>

      <div className="px-3 py-3 font-bold">
        {cubeur
          ? cubeur.name
          : (hint ? `${hint}...` : "???")}
      </div>

      <div className="px-3 py-3 text-center font-bold">
        {cubeur
          ? <ScoreCell score={cubeur.score} scoreType={cubeur.score_type} rankedBy={rankedBy} eventSlug={eventSlug} />
          : "??"}
      </div>
    </div>
  );
}

function GuessRow({ guess, eventSlug, rankedBy }) {
  return (
    <div className="grid grid-cols-3 items-center border-b border-black/10 font-body text-sm bg-cubdle-red/75">

      <div className="px-3 py-2 text-center font-bold">
        {guess.in_final
          ? `${guess.position}e`
          : "❌"}
      </div>

      <div className="px-3 py-2 font-bold">
        {guess.name}
      </div>

      <div className="px-3 py-2 text-center">
        <ScoreCell score={guess.score} scoreType={guess.score_type} rankedBy={rankedBy} eventSlug={eventSlug} />
      </div>

    </div>
  );
}

export function PodiumTable({ slots, positions, guesses, eventSlug, hints, rankedBy }) {
  return (
    <div className="border-2 border-black rounded-xl overflow-hidden bg-white mb-6">
      <div className="grid grid-cols-3 bg-black text-white font-body font-bold text-xs uppercase">
        <div className="px-3 py-2 text-center">Place</div>
        <div className="px-3 py-2">Cubeur</div>
        <div className="px-3 py-2 text-center">{scoreHeader(rankedBy, eventSlug)}</div>
      </div>

      {positions.map((pos, i) => (
        <PodiumRow
          key={i}
          medal={MEDALS[pos]}
          cubeur={slots[i]}
          eventSlug={eventSlug}
          color={MEDAL_COLORS[pos]}
          hint={hints[i]}
          rankedBy={rankedBy}
        />
      ))}

      {/* MAUVAISES REPONSES */}
      {[...guesses]
        .filter(guess => !guess.correct)
        .sort((a, b) => {
          if (a.position && !b.position) return -1;
          if (!a.position && b.position) return 1;
          if (a.position && b.position) return a.position - b.position;
          return 0;
        })
        .map((guess, index) => (
          <GuessRow key={index} guess={guess} eventSlug={eventSlug} rankedBy={rankedBy} />
        ))}
    </div>
  );
}
