import { Check } from 'lucide-react';
import PlayerCube from '../profile/PlayerCube';
import { useSecondsLeft } from '../../utils/online';
import { BIG_BUTTON } from './OnlineUI';
import QuitButton from './QuitButton';

/** Qui veut rejouer : le cube de chacun, coché une fois qu'il a voté. */
function Votes({ players }) {
  return (
    <div className="flex flex-col items-center gap-2">
      <ul className="m-0 flex list-none flex-wrap justify-center gap-2.5 p-0">
        {players.map((p) => (
          <li key={p.user_id} title={p.pseudo} aria-label={`${p.pseudo} : ${p.ready ? 'veut rejouer' : 'pas encore voté'}`} className="relative">
            <span className={`block transition-opacity ${p.ready ? '' : 'opacity-30'}`}><PlayerCube cube={p.avatar} size={30} /></span>
            {p.ready && (
              <span className="endless-pop absolute -bottom-1.5 -right-1.5 flex h-[18px] w-[18px] items-center justify-center rounded-full border-2 border-black bg-cubdle-green">
                <Check size={10} strokeWidth={5} />
              </span>
            )}
          </li>
        ))}
      </ul>
      <p aria-live="polite" className="font-body text-[13px] text-black/60">
        {players.filter((p) => p.ready).length}/{players.length} pour rejouer
      </p>
    </div>
  );
}

/** Suite d'une partie : on rejoue quand tout le monde a voté pour. Le créateur peut aussi revenir au salon. */
export default function ResultActions({ room, act, onQuit, back }) {
  const seconds = useSecondsLeft(room.startsAt);
  const present = room.players.filter((p) => p.connected);
  let label = room.ready ? 'Rejouer ✓' : 'Rejouer';
  if (seconds !== null) label = `Départ dans ${seconds}…`;

  return (
    <>
      <button
        type="button"
        aria-pressed={room.ready}
        onClick={() => act('ready', { ready: !room.ready })}
        className={`${BIG_BUTTON} min-h-[54px] ${room.ready ? 'bg-cubdle-green' : 'bg-cubdle-blue'}`}
      >
        {label}
      </button>
      {present.length < room.min_players
        ? <p className="font-body text-[13px] text-black/60">Il faut être au moins {room.min_players} pour rejouer.</p>
        : <Votes players={present} />}
      {room.is_host && (
        <button type="button" onClick={() => act('lobby')} className={`${BIG_BUTTON} !text-[15px] bg-white`}>{back}</button>
      )}
      <QuitButton onQuit={onQuit}>Quitter le salon</QuitButton>
    </>
  );
}
