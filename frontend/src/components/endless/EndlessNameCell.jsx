/** Case du nom dans les grilles du mode infini, avec l'étiquette du départ. */
export default function EndlessNameCell({ guess, width = 'w-[10rem]' }) {
  const style = guess.isFound
    ? 'bg-cubdle-green'
    : guess.isBase || guess.isStarter
    ? 'bg-cubdle-yellow'
    : 'bg-white';
  const tag = guess.isStarter ? 'Starter' : guess.isBase ? 'Départ' : null;
  return (
    <div className={`relative h-12 ${width} ${style} border-4 border-black rounded-xl px-3 flex items-center min-w-0`}>
      {tag && (
        <span className="absolute -top-2 left-2 rounded bg-black px-1 font-title text-[0.5625rem] font-extrabold uppercase tracking-wide text-white">
          {tag}
        </span>
      )}
      <span className="font-body font-medium text-xs text-black truncate">{guess.name}</span>
    </div>
  );
}
