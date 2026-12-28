import { useSecondsLeft } from '../../utils/online';
import { BIG_BUTTON, BackButton } from './OnlineUI';

/** Suite d'une partie : le créateur choisit pour tout le monde, les autres attendent. */
export default function ResultActions({ room, act, onQuit, again, back }) {
  const seconds = useSecondsLeft(room.startsAt);
  const starting = seconds !== null && `Départ dans ${seconds}…`;

  if (room.is_host) {
    return (
      <>
        <button type="button" disabled={Boolean(starting)} onClick={() => act('rematch')} className={`${BIG_BUTTON} min-h-[54px] bg-cubdle-blue disabled:opacity-100`}>
          {starting || again}
        </button>
        <button type="button" disabled={Boolean(starting)} onClick={() => act('lobby')} className={`${BIG_BUTTON} !text-[15px] bg-white`}>{back}</button>
      </>
    );
  }
  const host = room.players.find((p) => p.is_host);
  return (
    <>
      <p aria-live="polite" className="flex min-h-[54px] items-center justify-center rounded-xl bg-black/5 px-3 font-body text-[15px]">
        {starting ? <b>{starting}</b> : <span>👑 <b>{host?.pseudo ?? 'Le créateur'}</b> choisit la suite…</span>}
      </p>
      <BackButton onClick={onQuit}>Quitter le salon</BackButton>
    </>
  );
}
