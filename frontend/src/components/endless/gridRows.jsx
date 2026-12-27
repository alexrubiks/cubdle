/* Lignes des grilles du mode infini (Cubeur, Compétition), pour WordleGrid. */

/** Lignes d'un niveau, empilées vers le haut : réponse trouvée, propositions (récente en haut), départ en bas. */
export function stackRows(rows, level, prefix) {
  const flagged = rows.map((r) => ({
    ...r,
    isBase: r.kind === 'base',
    isStarter: r.kind === 'base' && level === 1,  // le départ du niveau 1, c'est le starter
    isFound: r.kind === 'found',
    key: `${prefix}-${level}-${r.kind}-${r.id}`,
  }));
  const found = flagged.filter((r) => r.isFound);
  const base = flagged.filter((r) => r.isBase);
  const guesses = flagged.filter((r) => !r.isFound && !r.isBase).reverse();
  return [...found, ...guesses, ...base];
}

function levelLabel(level, detail = null) {
  return { fullRow: true, key: `label-${level}`, className: 'pt-3 pb-1', content: (
    <span className="font-body text-xs font-bold text-white/70">
      Niveau {level}{detail ? ` · ${detail}` : ''}
    </span>
  ) };
}

/**
 * Lignes d'un niveau passé, sans son départ (doublon avec le réponse trouvée du niveau d'en dessous) :
 * nombre de lignes = nombre d'essais. Sauf au niveau 1, dont le départ est le starter :
 * il reste tout en bas de la pile, marqué « Starter ».
 */
export function pastLevelRows(rows, level, prefix, { dim, lost = false }) {
  const kept = level === 1 ? rows : rows.filter((r) => r.kind !== 'base');
  return [
    levelLabel(level, lost ? 'perdu' : null),
    ...stackRows(kept, level, prefix).map((r) => ({ ...r, dim })),
  ];
}

/** Niveaux terminés, le plus récent en haut. */
export function historyRows(history, { dim = true } = {}) {
  return [...history].reverse().flatMap((lvl) => pastLevelRows(lvl.rows, lvl.level, 'h', { dim }));
}
