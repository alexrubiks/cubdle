import { useEffect } from 'react';
import PlayerCube from '../profile/PlayerCube';
import { plural } from '../../utils/endless';
import { TYPE_LABELS } from '../../utils/online';
import { BIG_BUTTON, CARD, OnlineHeader } from './OnlineUI';

function detail(player, battle) {
  if (player.left) return 'parti';
  if (!battle) return plural(player.wins, 'manche');
  return player.out === null ? 'en vie' : `manche ${player.out}`;
}

/** Fin d'une partie de Versus : le vainqueur et le classement. */
export default function VersusOver({ game, me, onReplay, onLobby }) {
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const byId = Object.fromEntries(game.players.map((p) => [p.user_id, p]));
  const winner = byId[game.winner];
  const { type } = game.settings;

  let title = 'Partie terminée';
  if (winner) title = game.winner === me ? 'Tu as gagné\u00a0!' : `${winner.pseudo} gagne\u00a0!`;

  return (
    <div className="flex flex-col items-center gap-5 px-5 pb-10">
      <OnlineHeader title={null} />
      <section className={`${CARD} endless-pop flex max-w-md flex-col gap-3 text-center`}>
        {winner && <PlayerCube cube={winner.avatar} size={96} className="self-center" />}
        <h1 className="font-title text-[30px] font-extrabold leading-tight">{title}</h1>
        <p className="font-body">{TYPE_LABELS[type]} en {plural(game.round, 'manche')}</p>
        <ol className="m-0 flex list-none flex-col gap-[7px] p-0">
          {game.ranking.map((id, i) => (
            <li key={id} className={`flex items-center gap-2.5 rounded-xl border-[3px] border-black px-3 py-2 text-left font-body font-bold ${i === 0 && winner ? 'bg-cubdle-yellow' : 'bg-white'}`}>
              <span className="w-5 shrink-0 text-center">{i + 1}</span>
              <PlayerCube cube={byId[id].avatar} size={26} />
              <span className="truncate">{byId[id].pseudo}</span>
              <span className="ml-auto shrink-0 text-[13px] font-medium text-black/60">{detail(byId[id], type === 'battle')}</span>
            </li>
          ))}
        </ol>
        <button type="button" onClick={onReplay} className={`${BIG_BUTTON} min-h-[54px] bg-cubdle-blue`}>Revanche</button>
        <button type="button" onClick={onLobby} className={`${BIG_BUTTON} !text-[15px] bg-white`}>Changer les réglages</button>
      </section>
    </div>
  );
}
