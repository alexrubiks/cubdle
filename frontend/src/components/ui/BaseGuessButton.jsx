/** Bouton à droite de la barre de recherche : propose le guess de base en un clic. */
export default function BaseGuessButton({ guess, onClick, disabled }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={`Proposer ton guess de base : ${guess.name}`}
      className="shrink-0 max-w-[40%] flex items-center px-3 bg-cubdle-blue border-2 border-black rounded-xl font-body text-sm font-bold text-black transition-transform hover:scale-[1.03] active:scale-95 disabled:opacity-50"
    >
      <span className="truncate">{guess.name}</span>
    </button>
  );
}
