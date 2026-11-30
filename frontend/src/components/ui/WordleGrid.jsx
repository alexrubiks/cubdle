import { Fragment, useEffect, useRef, useState } from "react";

/**
 * Options (mode infini) :
 * - rowKey(guess, i) : clé stable d'une ligne (pour rejouer une animation à son changement)
 * - cellProps(guess, colIndex, i) : { className, style } ajoutés autour de chaque case
 * - une ligne { fullRow: true, content, className, style } occupe toute la largeur
 * - topSpacer : espace (px) au-dessus de l'en-tête, qui reste ainsi collé aux lignes
 * - scrollResetKey : quand cette valeur change, la grille revient en glissant en haut à gauche
 * - height : hauteur fixe (px) -> zone qui défile seule dans les deux sens, en-tête collé en haut
 */
export default function WordleGrid({ columns, guesses, rowKey, cellProps, topSpacer = 0, scrollResetKey, height }) {
  const scrollerRef = useRef(null);
  useEffect(() => {
    if (scrollResetKey === undefined) return;
    scrollerRef.current?.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
  }, [scrollResetKey]);
  const framed = height !== undefined;
  // En-tête « collé » (on a défilé sous lui) : c'est seulement là qu'il cache l'espace en dessous,
  // pour ne pas couper au repos le badge Départ/Starter qui dépasse au-dessus de la 1re ligne.
  const [stuck, setStuck] = useState(false);
  const onScroll = framed
    ? (e) => setStuck(e.currentTarget.scrollTop > topSpacer + 1)
    : undefined;
  const [openedCell, setOpenedCell] = useState(null);
  const gridTemplate = columns.map(col => col.width).join(' ');

  return (
    <div className="overflow-visible">
      {/* grid-bleed : la zone dépasse du bloc central (cf. index.css) ;
          flex + min-w-0 : centrée si elle tient en entier, sinon elle défile.
          Pas de transform ici : les bulles des cases sont en position: fixed. */}
      <div className="grid-bleed flex justify-center">
      <div
        ref={scrollerRef}
        className={`min-w-0 max-w-full overflow-x-auto pb-10 ${framed ? 'overflow-y-auto' : ''}`}
        style={framed ? { height } : undefined}
        onScroll={onScroll}
      >
        <div
          className="grid gap-x-1 gap-y-1"
          style={{ gridTemplateColumns: gridTemplate }}
        >

          {topSpacer > 0 && <div style={{ gridColumn: '1 / -1', height: topSpacer }} />}

          {/* ── HEADER ── */}
          {framed ? (
            /* Zone à hauteur fixe : en-tête = une seule bande pleine collée en haut, qui couvre
               aussi les espaces entre colonnes. mb-1 : avec gap-y-1, 8 px sous l'en-tête pour le
               badge Départ/Starter (-top-2) ; une fois collé, l'ombre basse couvre ces 8 px. */
            <div
              className={`sticky top-0 z-20 grid gap-x-1 mb-1 bg-cubdle-background ${
                stuck
                  ? 'shadow-[0_-0.25rem_0_0_#0088f7,0_0.5rem_0_0_#0088f7]'
                  : 'shadow-[0_-0.25rem_0_0_#0088f7]'
              }`}
              style={{ gridColumn: '1 / -1', gridTemplateColumns: gridTemplate }}
            >
              {columns.map(col => (
                <div key={col.key} className="flex flex-col items-center justify-center">
                  {col.header}
                </div>
              ))}
            </div>
          ) : (
            columns.map(col => (
              <div
                key={col.key}
                className="flex flex-col items-center justify-center"
              >
                {col.header}
              </div>
            ))
          )}

          {/* ── ROWS ── */}
          {guesses.map((guess, i) => {
            const row = rowKey ? rowKey(guess, i) : i;
            // Ligne pleine largeur (mode infini : espace, séparateur de niveau)
            if (guess.fullRow) {
              return (
                <div key={row} style={{ gridColumn: '1 / -1', ...guess.style }} className={guess.className}>
                  {guess.content}
                </div>
              );
            }
            return (
              <Fragment key={row}>
              {columns.map((col, c) => {
              const extra = cellProps?.(guess, c, i) ?? {};
              return (
                <div
                  key={`${row}-${col.key}`}
                  className={`flex items-center justify-center ${extra.className ?? ""}`}
                  style={extra.style}
                >
                  {col.renderCell(
                    guess,
                    `${row}-${col.key}`,
                    openedCell,
                    setOpenedCell
                  )}
                </div>
              );
              })}
              </Fragment>
            );
          })}

        </div>
      </div>
      </div>
    </div>
  );
}

// Le contrat de columns que GuessCubeur et GuessCompet devront respecter :
//
// const columns = [
//   {
//     key: 'nom',           // string unique, sert de key React
//     width: '150px',       // largeur CSS de la colonne
//     header: <span className="font-body text-xs uppercase text-black/50">Cubeur</span>,
//     renderCell: (guess) => <NameCell>{guess.name}</NameCell>,
//   },
//   {
//     key: 'genre',
//     width: '56px',
//     header: <span title="Genre">⚥</span>,
//     renderCell: (guess) => (
//       <RubikCell color={compareValues(guess.comparison.gender.value, guess.comparison.gender.target)}>
//         {genderLabel(guess.comparison.gender.value)}
//       </RubikCell>
//     ),
//   },
//   // ...
// ];