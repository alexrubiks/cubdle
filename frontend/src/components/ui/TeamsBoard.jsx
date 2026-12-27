import { useEffect, useState } from 'react';
import PlayerCube from '../profile/PlayerCube';
import { fetchTeams, joinList, shortNames } from '../../utils/online';
import { useUser } from '../../utils/userContext';

/** Sans nom d'équipe : les prénoms, le sien en premier (« Toi, Noëlie et Jonathan »). */
function teamLabel(team, me) {
  if (team.name) return team.name;
  const short = shortNames(team.members);
  return joinList(team.members.map((m) => (m.user_id === me ? 'Toi' : short[m.user_id])));
}

/** Classement des équipes de Coopération : la meilleure partie de chacune. (key={game} pour changer de jeu) */
export default function TeamsBoard({ game }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null);
  const { user, openProfile } = useUser();

  useEffect(() => {
    let cancelled = false;
    fetchTeams(game)
      .then(({ ok, data }) => {
        if (cancelled) return;
        if (ok) setRows(data);
        else setError(data?.error ?? 'Classement indisponible.');
      })
      .catch(() => { if (!cancelled) setError('Impossible de joindre le serveur, réessaie.'); });
    return () => { cancelled = true; };
  }, [game]);

  const message = (text) => <p className="py-4 text-center font-body text-sm text-black/50">{text}</p>;
  if (error) return message(error);
  if (rows === null) return message('Chargement...');
  if (rows.length === 0) return message("Aucune équipe n'a encore passé le niveau 1. À vous de jouer !");

  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {rows.map((team) => {
        const expanded = open === team.team_id;
        return (
          <li key={team.team_id} className={`rounded-lg font-body ${team.is_me ? 'bg-cubdle-yellow/50 ring-2 ring-inset ring-black' : 'bg-black/5'}`}>
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setOpen(expanded ? null : team.team_id)}
              className="grid w-full grid-cols-[1.5rem_1fr_auto] items-center gap-x-2.5 px-3 py-2 text-left"
            >
              <span className="text-center font-title font-extrabold max-[425px]:text-xs">{team.rank}</span>
              <span className="min-w-0">
                <b className="block truncate leading-tight max-[425px]:text-sm">{teamLabel(team, user?.user_id)}</b>
                <span className="mt-1 flex gap-0.5">
                  {team.members.map((m) => <PlayerCube key={m.user_id} cube={m.avatar} size={18} />)}
                </span>
              </span>
              <span className="font-title font-extrabold max-[425px]:text-sm">
                <span className="font-body text-xs font-bold text-black/50">Niv. </span>{team.level}
              </span>
            </button>
            {expanded && (
              <ul className="m-0 ml-11 mr-3 flex list-none flex-col border-t border-black/10 p-0 py-1.5">
                {team.members.map((m) => (
                  <li key={m.user_id}>
                    <button type="button" onClick={() => openProfile(m.user_id)} className="flex min-h-9 w-full items-center gap-2 text-left text-sm hover:underline">
                      <PlayerCube cube={m.avatar} size={20} />
                      <span className="truncate">{m.pseudo}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
