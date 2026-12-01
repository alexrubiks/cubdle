import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Options (mode infini) :
 * - rowKey(guess, i) : clé stable d'une ligne (pour rejouer une animation à son changement)
 * - cellProps(guess, colIndex, i) : { className, style } ajoutés autour de chaque case
 * - une ligne { fullRow: true, content, className, style } occupe toute la largeur
 * - topSpacer : espace (px) au-dessus de l'en-tête, qui reste ainsi collé aux lignes
 * - scrollResetKey : quand cette valeur change, la grille revient en glissant en haut à gauche
 * - height : hauteur fixe (px) -> zone qui défile seule dans les deux sens. L'en-tête (transparent)
 *   suit les lignes puis reste en haut ; les lignes sont coupées juste sous lui en montant.
 */
export default function WordleGrid({ columns, guesses, rowKey, cellProps, topSpacer = 0, scrollResetKey, height }) {
  const scrollerRef = useRef(null);
  useEffect(() => {
    if (scrollResetKey === undefined) return;
    scrollerRef.current?.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
  }, [scrollResetKey]);
  const framed = height !== undefined;

  /* Zone à hauteur fixe : l'en-tête est dessiné par-dessus la zone (overlay, hors du défilement),
     à la place d'un en-tête invisible resté dans la grille (placeholder, qui garde la mise en page).
     Il suit le placeholder puis s'arrête en haut ; la zone est coupée (clip-path) juste sous lui,
     donc les lignes disparaissent en montant au lieu de passer derrière un fond. */
  const placeholderRef = useRef(null);
  const overlayRef = useRef(null);
  const overlayInnerRef = useRef(null);
  const syncHeader = useCallback(() => {
    const scroller = scrollerRef.current;
    const placeholder = placeholderRef.current;
    const overlay = overlayRef.current;
    const inner = overlayInnerRef.current;
    if (!scroller || !placeholder || !overlay || !inner) return;
    const top = Math.max(0, placeholder.offsetTop - scroller.scrollTop);
    const bottom = top + placeholder.offsetHeight;
    inner.style.transform = `translate(${-scroller.scrollLeft}px, ${top}px)`;
    overlay.style.width = `${scroller.clientWidth}px`;
    overlay.style.height = `${bottom}px`;
    scroller.style.clipPath = `inset(${bottom}px 0 0 0)`;
  }, []);
  useLayoutEffect(() => {
    if (framed) syncHeader();
  });
  useEffect(() => {
    if (!framed || !scrollerRef.current) return undefined;
    const observer = new ResizeObserver(syncHeader);
    observer.observe(scrollerRef.current);
    return () => observer.disconnect();
  }, [framed, syncHeader]);
  const [openedCell, setOpenedCell] = useState(null);
  const gridTemplate = columns.map(col => col.width).join(' ');

  return (
    <div className="overflow-visible">
      {/* grid-bleed : la zone dépasse du bloc central (cf. index.css) ;
          flex + min-w-0 : centrée si elle tient en entier, sinon elle défile.
          Pas de transform ici : les bulles des cases sont en position: fixed. */}
      <div className="grid-bleed flex justify-center">
      <div className="relative min-w-0 max-w-full flex">
      {framed && (
        <div ref={overlayRef} className="absolute left-0 top-0 z-20 overflow-hidden pointer-events-none">
          <div ref={overlayInnerRef} className="grid gap-x-1 w-max" style={{ gridTemplateColumns: gridTemplate }}>
            {columns.map(col => (
              <div key={col.key} className="flex flex-col items-center justify-center">
                {col.header}
              </div>
            ))}
          </div>
        </div>
      )}
      <div
        ref={scrollerRef}
        className={`min-w-0 max-w-full overflow-x-auto pb-10 ${framed ? 'relative overflow-y-auto' : ''}`}
        style={framed ? { height } : undefined}
        onScroll={framed ? syncHeader : undefined}
      >
        <div
          className="grid gap-x-1 gap-y-1"
          style={{ gridTemplateColumns: gridTemplate }}
        >

          {topSpacer > 0 && <div style={{ gridColumn: '1 / -1', height: topSpacer }} />}

          {/* ── HEADER ── */}
          {framed ? (
            /* Placeholder invisible (l'en-tête visible est l'overlay). mb-1 : avec gap-y-1, 8 px
               sous l'en-tête pour le badge Départ/Starter (-top-2), au-dessus de la coupe. */
            <div
              ref={placeholderRef}
              aria-hidden="true"
              className="invisible grid gap-x-1 mb-1"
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