import { NRTable } from '../games/NRRecord';
import { PodiumTable } from '../games/PodiumTable';

/* Propositions d'un niveau de NR ou de Podium. `finished` : niveau réussi. */

export function PodiumBoard({ run, finished }) {
  const { question, rows } = finished
    ? { question: finished.question, rows: finished.rows }
    : { question: run.question, rows: run.guesses };
  const slots = question.positions.map((_, i) => rows.find((r) => r.slot === i) ?? null);
  return (
    <PodiumTable
      slots={slots}
      positions={question.positions}
      guesses={rows}
      eventSlug={question.event_id}
      hints={finished ? [] : run.hint ?? []}
      rankedBy={question.ranked_by}
    />
  );
}

export function NRBoard({ run, finished }) {
  const right = finished?.answer ?? run.answer;  // niveau réussi, ou partie perdue
  const guesses = [...(right ? [{ ...right, correct: true }] : []), ...[...run.guesses].reverse()];
  return <NRTable guesses={guesses} hint={run.hint} />;
}
