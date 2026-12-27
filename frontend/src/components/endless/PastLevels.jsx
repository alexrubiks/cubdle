/** Niveaux passés, le plus récent en haut. */
export default function PastLevels({ history, PastLevel }) {
  if (history.length === 0) return null;
  return (
    <ol className="flex w-full max-w-md flex-col divide-y divide-white/20">
      {[...history].reverse().map((level) => <li key={level.level} className="py-2"><PastLevel level={level} /></li>)}
    </ol>
  );
}
