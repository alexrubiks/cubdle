import { useId } from 'react';

/*
 * Badge d'une compétition : un tampon d'une seule encre, deux cercles avec la ville et l'année par-dessus.
 * Bleu clair quand on a joué, doré quand on a trouvé tous les inscrits. Dessiné tout seul pour chaque compétition.
 */
const INKS = { 1: '#17A3DD', 2: '#CC9212' };
const MAX_FONT = 30;
const CHAR = 0.6;                        // largeur moyenne d'une lettre, en gras
const WIDTH = { 1: 100, 2: 98, 3: 88 };  // place selon le nombre de lignes : le texte dépasse des cercles
const HEIGHT = 50;
const YEAR = 16;
const GAP = 2.5;                         // entre la ville et l'année

/** Coupe les mots en `count` lignes, la plus longue étant la plus courte possible. */
function split(words, count) {
  if (count === 1) return [words.join('')];
  let best = null;
  for (let i = 1; i <= words.length - count + 1; i += 1) {
    const lines = [words.slice(0, i).join(''), ...split(words.slice(i), count - 1)];
    if (!best || longest(lines) < longest(best)) best = lines;
  }
  return best;
}
const longest = (lines) => Math.max(...lines.map((line) => line.trim().length));

/** Nom de la ville sur 1 à 3 lignes, aussi grand que possible. */
function layout(city) {
  const words = city.match(/[^\s-]+[\s-]*/g) ?? [city];
  return [1, 2, 3].filter((count) => count <= words.length).map((count) => {
    const lines = split(words, count).map((line) => line.trim());
    return { lines, size: Math.min(MAX_FONT, WIDTH[count] / (longest(lines) * CHAR), HEIGHT / count) };
  }).reduce((best, option) => (option.size > best.size + 0.5 ? option : best));
}

export default function CompBadge({ badge, className = '' }) {
  const id = useId();
  const { lines, size } = layout(badge.city);
  const top = 50 + (size * 0.72 - (lines.length - 1) * size - YEAR - GAP) / 2;
  const text = (
    <>
      {lines.map((line, i) => <text key={line} x="50" y={top + i * size} fontSize={size}>{line}</text>)}
      <text x="50" y={top + (lines.length - 1) * size + YEAR + GAP} fontSize={YEAR}>{badge.year}</text>
    </>
  );
  return (
    <svg viewBox="0 0 100 100" className={`shrink-0 overflow-visible font-title font-extrabold ${className}`} aria-hidden="true">
      {/* Les cercles s'effacent autour du texte, quel que soit le fond */}
      <mask id={id} maskUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140">
        <rect x="-20" y="-20" width="140" height="140" fill="#fff" />
        <g textAnchor="middle" stroke="#000" strokeWidth="6.5" strokeLinejoin="round">{text}</g>
      </mask>
      <g transform="rotate(-10 50 50)">
        <g mask={`url(#${id})`} fill="none" stroke={INKS[badge.tier] ?? INKS[1]}>
          <circle cx="50" cy="50" r="37" strokeWidth="4.5" />
          <circle cx="50" cy="50" r="29" strokeWidth="2.5" />
        </g>
        <g textAnchor="middle" fill={INKS[badge.tier] ?? INKS[1]}>{text}</g>
      </g>
    </svg>
  );
}
