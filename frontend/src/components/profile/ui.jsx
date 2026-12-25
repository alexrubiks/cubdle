/* Petites briques communes aux trois vues de la modale de profil. */

/** Trait fin entre deux parties. */
export function Separator() {
  return <div className="mx-4 h-0.5 bg-black/15 md:mx-7" />;
}

export function Section({ title, right, children, className = '' }) {
  return (
    <section className={`px-4 py-4 md:px-7 ${className}`}>
      <div className="mb-2.5 flex items-baseline justify-between gap-3">
        <h3 className="font-title text-lg font-extrabold">{title}</h3>
        {right && <span className="font-body text-sm">{right}</span>}
      </div>
      {children}
    </section>
  );
}

/** Bouton carré à icône (fermer, retour, paramètres). */
export function IconButton({ icon: Icon, label, onClick, className = '' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-[3px] border-black bg-white text-black transition-transform hover:scale-105 ${className}`}
    >
      <Icon size={21} strokeWidth={2.75} />
    </button>
  );
}

/** Choix entre plusieurs boutons : options = [{ value, label }]. */
export function Choice({ value, options, onChange }) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={`min-h-11 rounded-xl border-[3px] border-black px-2 font-body text-sm font-bold transition-colors ${value === o.value ? 'bg-cubdle-yellow' : 'bg-white hover:bg-cubdle-yellow/20'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
