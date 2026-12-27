import { useState } from 'react';
import { Pencil } from 'lucide-react';

const MAX = 24;

/** Nom de l'équipe formée par les joueurs du salon (Coopération). Tout le monde peut le changer. */
export default function TeamName({ name, act }) {
  const [draft, setDraft] = useState(null); // null : pas en train de modifier

  const save = async (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (text === name || await act('team', { name: text }) === true) setDraft(null);
  };

  return (
    <div className="border-t border-black/10 pt-2">
      {draft === null ? (
        <button type="button" onClick={() => setDraft(name)} className="flex min-h-10 w-full items-center justify-between gap-2 text-left font-body text-[15px]">
          {name ? <b className="truncate">{name}</b> : <span className="text-black/60">Donner un nom à cette équipe</span>}
          <Pencil size={17} strokeWidth={2.5} className="shrink-0" />
        </button>
      ) : (
        <form onSubmit={save} className="flex gap-2">
          <input
            autoFocus
            value={draft}
            maxLength={MAX}
            onChange={(e) => setDraft(e.target.value)}
            aria-label="Nom de l'équipe"
            placeholder="Nom de l'équipe"
            className="min-h-11 min-w-0 flex-1 rounded-xl border-2 border-black bg-white px-3 font-body text-base outline-none focus:border-cubdle-yellow"
          />
          <button type="submit" className="rounded-xl border-2 border-black bg-white px-4 font-body text-sm font-bold active:scale-95">OK</button>
        </form>
      )}
    </div>
  );
}
