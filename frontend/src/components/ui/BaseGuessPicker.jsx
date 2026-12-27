import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { API_URLS } from '../../utils';

const SEARCH = {
  cubeur: {
    url: (q) => `${API_URLS.cubeurs}search/?q=${encodeURIComponent(q)}&exclude_ids=`,
    label: (r) => `${r.first_name} ${r.last_name}`,
    placeholder: 'Ex : Jonathan Dammann…',
  },
  competition: {
    url: (q) => `${API_URLS.competitions}search/?q=${encodeURIComponent(q)}&exclude_ids=`,
    label: (r) => r.name,
    placeholder: 'Ex : Championnat de France…',
  },
};

/**
 * Choix d'un guess de base (Préférences) : recherche avec autocomplétion,
 * ou le choix actuel avec une croix pour l'enlever.
 * value : { id, name } | null — onChange(id | null) renvoie une promesse.
 */
export default function BaseGuessPicker({ kind, label, value, onChange, clearLabel = 'Enlever le guess de base' }) {
  const cfg = SEARCH[kind];
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const boxRef = useRef(null);

  useEffect(() => {
    if (query.trim().length < 2) return undefined;
    const controller = new AbortController();
    fetch(cfg.url(query.trim()), { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => setResults(Array.isArray(data) ? data.slice(0, 6) : []))
      .catch((err) => { if (err.name !== 'AbortError') setResults([]); });
    return () => controller.abort();
  }, [query, cfg]);

  // Clic à l'extérieur : on referme la liste
  useEffect(() => {
    const close = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setResults([]); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const pick = async (id) => {
    setSaving(true);
    setError(null);
    try {
      await onChange(id);
      setQuery('');
      setResults([]);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const shown = query.trim().length >= 2 ? results : [];

  return (
    <div className="flex flex-col gap-1.5">
      <span className="font-body text-sm">{label}</span>
      {value ? (
        <div className="flex items-center gap-2 py-2 px-3 bg-white border-2 border-black rounded-xl">
          <span className="flex-1 min-w-0 truncate font-body text-sm font-bold">{value.name}</span>
          <button
            type="button"
            onClick={() => pick(null)}
            disabled={saving}
            aria-label={clearLabel}
            className="shrink-0 hover:opacity-70 disabled:opacity-40"
          >
            <X size={16} strokeWidth={3} />
          </button>
        </div>
      ) : (
        <div className="relative" ref={boxRef}>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={cfg.placeholder}
            autoComplete="off"
            spellCheck={false}
            disabled={saving}
            className="w-full px-3 py-2 bg-white border-2 border-black rounded-xl font-body text-sm text-black placeholder:text-black/30 outline-none focus:border-cubdle-yellow disabled:opacity-50"
          />
          {shown.length > 0 && (
            <ul className="absolute top-[calc(100%+4px)] left-0 right-0 z-50 m-0 p-0 list-none overflow-hidden bg-white border-2 border-black rounded-xl shadow-lg">
              {shown.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onMouseDown={(e) => { e.preventDefault(); pick(r.id); }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-left border-b border-black/10 last:border-b-0 hover:bg-cubdle-yellow/30"
                  >
                    <span className="flex-1 min-w-0 truncate font-body text-sm text-black">{cfg.label(r)}</span>
                    {r.wca_id && kind === 'cubeur' && <span className="shrink-0 font-body text-xs text-black/40">{r.wca_id}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {error && <p className="font-body text-xs text-red-600">{error}</p>}
    </div>
  );
}
