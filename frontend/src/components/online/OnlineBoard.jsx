import WordleGrid from '../ui/WordleGrid';
import PastLevels from '../endless/PastLevels';
import { historyRows, pastLevelRows, stackRows } from '../endless/gridRows';
import { getParisToday } from '../../utils/dates';

/*
 * La partie elle-même, avec les mêmes composants que le mode infini solo.
 * Seule différence : la grille est toujours sous la recherche, à la suite de la page.
 */

const rowKey = (row) => row.key;

/**
 * `run` : { base, guesses, level, history }. `starter` : le départ est le starter du joueur.
 * `found` : réponse trouvée, affichée en vert pendant le passage au niveau suivant.
 */
export function GridBoard({ config, run, starter, found }) {
  const round = run.round ?? run.level;
  const base = run.base ? [{ ...run.base, kind: 'base' }] : [];
  // stackRows marque « Starter » le départ du niveau 1
  const rows = stackRows([...base, ...(run.guesses ?? []), ...(found ? [{ ...found, kind: 'found' }] : [])], starter ? 1 : 2, `r${round}`);
  const past = run.history?.length
    ? [
      { fullRow: true, key: 'sep', className: 'mt-4 border-t-2 border-dashed border-white/30', content: null },
      ...historyRows(run.history),
    ]
    : [];
  if (!rows.length) return null;
  return (
    <WordleGrid
      columns={config.columns(getParisToday())}
      guesses={[...rows, ...past]}
      rowKey={rowKey}
      cellProps={(row, c) => (row.dim
        ? { className: 'opacity-40' }
        : { className: 'tile-flip-intro', style: { animationDelay: `${c * 45}ms` } })}
    />
  );
}

export function QuizBoard({ config, run, finished }) {
  const { Board, PastLevel } = config;
  return (
    <>
      <div className="mx-auto w-full max-w-md"><Board run={run} finished={finished} /></div>
      {run.history?.length > 0 && (
        <div className="flex w-full justify-center"><PastLevels history={run.history} PastLevel={PastLevel} /></div>
      )}
    </>
  );
}

/** Partie de Coopération terminée : le niveau perdu, puis les précédents. */
export function FinishedBoard({ config, run }) {
  if (config.columns) {
    const rows = [
      ...(run.last_level ? pastLevelRows(run.last_level.rows, run.last_level.level, 'l', { dim: false, lost: true }) : []),
      ...historyRows(run.history ?? [], { dim: false }),
    ];
    return rows.length > 0 && <WordleGrid columns={config.columns(getParisToday())} guesses={rows} rowKey={rowKey} />;
  }
  const { Question, Board, PastLevel } = config;
  return (
    <div className="flex w-full flex-col items-center gap-3">
      {run.question && (
        <div className="flex w-full max-w-md flex-col gap-3">
          <Question question={run.question} />
          <Board run={run} />
        </div>
      )}
      <PastLevels history={run.history ?? []} PastLevel={PastLevel} />
    </div>
  );
}
