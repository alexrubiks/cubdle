import { useMemo, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import EndlessGridGame from '../components/endless/EndlessGridGame';
import Flag from '../components/comps/Flag';
import { CompLobby, CompOver } from '../components/comps/CompScreens';
import { ENDLESS_CONFIGS } from '../components/endless/configs';
import { announceNewBadges } from '../utils/badges';
import { fetchComp, findPlayers, guessComp } from '../utils/comps';
import { isLoggedIn } from '../utils/endless';

/** Mode infini d'une compétition, avec la grille du mode infini Cubeur. */
export default function Comp() {
  const { id } = useParams();
  const [name, setName] = useState('');
  const [players, setPlayers] = useState([]);

  const comp = useMemo(() => ({
    api: {
      load: async () => {
        const result = await fetchComp(id);
        if (result.ok) {
          setName(result.data.name);
          setPlayers(result.data.players);
        }
        return result;
      },
      // Rien à demander au serveur : la partie est créée à la première proposition
      start: async (state) => ({ ok: true, status: 200, data: { run: state.run } }),
      guess: (player) => guessComp(id, player.wca_id),
    },
    onGuess: (data) => announceNewBadges(data.new_badges),
    Lobby: CompLobby,
    Over: CompOver,
  }), [id]);

  const config = useMemo(() => ({
    ...ENDLESS_CONFIGS.cubeur,
    search: {
      find: (query, exclude) => findPlayers(players, query, exclude),
      id: (p) => p.wca_id,
      name: (p) => p.name,
      extra: (p) => p.country !== 'FR' && <Flag country={p.country} />,
      placeholder: 'Nom d\'un inscrit…',
    },
  }), [players]);

  if (!isLoggedIn()) return <Navigate to="/" replace />;
  return <EndlessGridGame config={config} comp={comp} title={name} />;
}
