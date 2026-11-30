import { useEffect, useState } from 'react';
import UserBadge from './UserBadge';
import { fetchEndlessLeaderboard, isLoggedIn, levelReached, plural } from '../../utils/endless';

/** Classement du mode infini : la meilleure partie de chaque joueur. */
export default function EndlessBoard({ limit = null, compact = false }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const logged = isLoggedIn();

  useEffect(() => {
    if (!logged) return;
    let cancelled = false;
    fetchEndlessLeaderboard().then(({ ok, data }) => {
      if (cancelled) return;
      if (ok) setRows(data);
      else setError(data?.error ?? 'Classement indisponible.');
    });
    return () => { cancelled = true; };
  }, [logged]);

  const message = (text) => (
    <p className="font-body text-sm text-black/50 text-center py-4">{text}</p>
  );

  if (!logged) return message('Connecte-toi avec ton compte WCA pour voir le classement du mode infini.');
  if (error) return message(error);
  if (rows === null) return message('Chargement...');
  if (rows.length === 0) return message('Personne n\'a encore trouvé de cubeur. À toi de jouer !');

  let shown = limit ? rows.slice(0, limit) : rows;
  // En version courte, on ajoute sa propre ligne si on est plus bas
  const me = rows.find((r) => r.is_me);
  if (limit && me && !shown.includes(me)) shown = [...shown, me];

  return (
    <div className="flex flex-col">
      {shown.map((row) => (
        <div
          key={row.user_id ?? row.pseudo}
          className={`
            flex items-center justify-between gap-3 rounded-lg font-body text-base
            ${compact ? "px-3 py-1.5 mb-1.5" : "px-4 py-2 mb-2 max-[425px]:px-3"}
            ${row.is_me ? "bg-cubdle-yellow/50 ring-2 ring-black" : "bg-black/5"}
          `}
        >
          <div className="flex items-center gap-3 max-[425px]:gap-2 min-w-0">
            <span className="font-title font-extrabold w-6 text-center shrink-0 max-[425px]:text-xs">{row.rank}</span>
            <div className="flex flex-col min-w-0">
              <span className="flex items-center gap-1 min-w-0 font-bold max-[425px]:text-xs">
                <UserBadge creator={row.is_creator} supporter={row.is_supporter} />
                <span className="truncate leading-none pt-[3px] max-[425px]:pt-px">{row.pseudo}</span>
              </span>
              {!compact && (
                <span className="text-xs text-black/50 max-[425px]:text-[0.625rem]">{plural(row.errors_total, 'erreur')}</span>
              )}
            </div>
          </div>
          <span className="shrink-0 font-title font-extrabold text-base max-[425px]:text-sm">
            <span className="font-body text-xs font-bold text-black/50">Niv. </span>{levelReached(row.found_count)}
          </span>
        </div>
      ))}
    </div>
  );
}
