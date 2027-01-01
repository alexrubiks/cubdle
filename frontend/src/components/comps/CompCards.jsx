import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import CompBadge from './CompBadge';
import { cardText, compPath, fetchMyComps } from '../../utils/comps';
import { isLoggedIn } from '../../utils/endless';

const REFRESH = 5 * 60 * 1000;  // ouverture et fermeture pendant que l'accueil reste affiché

/** Accueil : la compétition du moment, seulement pour ses inscrits. */
export default function CompCards() {
  const [comps, setComps] = useState([]);

  useEffect(() => {
    if (!isLoggedIn()) return undefined;
    const load = () => fetchMyComps()
      .then(({ ok, data }) => { if (ok && Array.isArray(data)) setComps(data); })
      .catch(() => { /* hors ligne : l'accueil reste comme il est */ });
    load();
    const id = setInterval(load, REFRESH);
    return () => clearInterval(id);
  }, []);

  return comps.map((comp) => (
    <Link
      key={comp.id}
      to={compPath(comp.id)}
      className="flex w-full max-w-md items-center gap-3 rounded-2xl border-4 border-black bg-[#FDFBD4] px-3 py-2 max-[425px]:border-[3px] hover:scale-[1.02]"
    >
      <CompBadge badge={{ ...comp, tier: comp.run_status === 'completed' ? 2 : 1 }} className="h-14 w-14 max-[425px]:h-12 max-[425px]:w-12" />
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-title text-lg font-extrabold leading-tight max-[425px]:text-sm">{comp.name}</span>
        <span className="font-body text-sm font-medium italic max-[425px]:text-xs">{cardText(comp)}</span>
      </span>
    </Link>
  ));
}
