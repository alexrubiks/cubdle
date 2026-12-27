import { useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import BaseGuessPicker from '../components/ui/BaseGuessPicker';
import PlayerCube from '../components/profile/PlayerCube';
import CoopGame from '../components/online/CoopGame';
import PlayerList from '../components/online/PlayerList';
import RoomSettings from '../components/online/RoomSettings';
import TeamName from '../components/online/TeamName';
import VersusGame from '../components/online/VersusGame';
import { BIG_BUTTON, BackButton, CARD, OnlinePage } from '../components/online/OnlineUI';
import { MODES, leaveRoom, useRoom, useSecondsLeft } from '../utils/online';

const CODE_SIZE = 32;

/** Code du salon, rétréci si besoin pour tenir à côté du bouton. */
function RoomCode({ code }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      let size = CODE_SIZE;
      el.style.fontSize = `${size}px`;
      while (el.scrollWidth > el.clientWidth && size > 14) {
        size -= 1;
        el.style.fontSize = `${size}px`;
      }
    };
    fit();
    document.fonts?.ready.then(fit);
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [code]);
  return <h1 ref={ref} className="whitespace-nowrap font-title font-extrabold leading-9 tracking-[0.06em]">{code}</h1>;
}

function CopyLink({ code }) {
  const [state, setState] = useState(null);
  const copy = async () => {
    const link = `${window.location.origin}/online/salon/${code}`;
    try {
      await navigator.clipboard.writeText(link);
      setState('Lien copié !');
    } catch {
      setState('Copie impossible');
    }
    setTimeout(() => setState(null), 2000);
  };
  return (
    <button type="button" onClick={copy} className="min-h-[46px] shrink-0 rounded-xl border-4 border-black bg-white px-3 font-title text-[15px] font-extrabold transition-transform active:scale-95">
      {state ?? 'Copier le lien'}
    </button>
  );
}

const STARTER_KINDS = { cubeur: ['cubeur', 'Cubeur'], compet: ['competition', 'Compet'] };

/** Versus : chacun choisit ses starters (repris du profil s'il y en a). */
function Starters({ starters, act }) {
  const games = Object.keys(starters);
  if (!games.length) return null;
  return (
    <section className={`${CARD} flex flex-col gap-3`}>
      <h2 className="font-title text-lg font-extrabold">{games.length > 1 ? 'Tes starters' : 'Ton starter'}</h2>
      {games.map((game) => (
        <BaseGuessPicker
          key={game}
          kind={STARTER_KINDS[game][0]}
          label={<b>{STARTER_KINDS[game][1]}</b>}
          value={starters[game]}
          onChange={(id) => act('starter', { game, id })}
          clearLabel={`Changer le starter ${STARTER_KINDS[game][1]}`}
        />
      ))}
    </section>
  );
}

function ReadyLine({ room, missing, seconds }) {
  const present = room.players.filter((p) => p.connected);
  const waiting = present.filter((p) => !p.ready);
  if (present.length < room.min_players) return `Il faut être au moins ${room.min_players} pour jouer.`;
  if (missing.length) {
    return `Choisis ${missing.length > 1 ? 'tes starters' : `ton starter ${STARTER_KINDS[missing[0]][1]}`} pour te mettre prêt.`;
  }
  if (!room.ready) return 'La partie démarre quand tout le monde est prêt.';
  if (seconds !== null) return 'Tout le monde est prêt !';
  return (
    <>
      En attente de :
      {waiting.map((p) => (
        <span key={p.user_id} role="img" aria-label={p.pseudo} title={p.pseudo}><PlayerCube cube={p.avatar} size={21} /></span>
      ))}
    </>
  );
}

function Lobby({ room, act, changeSettings, onLeave }) {
  const missing = Object.keys(room.starters).filter((game) => !room.starters[game]);
  const seconds = useSecondsLeft(room.startsAt);
  return (
    <>
      <section className={`${CARD} flex flex-col gap-3`}>
        <div className="flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <p className="font-body text-[13px] text-black/60">Salon {MODES[room.mode].label} · {room.players.length}/{room.max_players}</p>
            <RoomCode code={room.code} />
          </div>
          <CopyLink code={room.code} />
        </div>
        <PlayerList players={room.players} canKick={room.is_host} onKick={(id) => act('kick', { user_id: id })} />
        {room.team_name !== null && <TeamName key={room.players.map((p) => p.user_id).join()} name={room.team_name} act={act} />}
      </section>

      <RoomSettings room={room} onChange={changeSettings} />
      <Starters starters={room.starters} act={act} />

      <button
        type="button"
        disabled={missing.length > 0}
        aria-pressed={room.ready}
        onClick={() => act('ready', { ready: !room.ready })}
        className={`${BIG_BUTTON} min-h-[54px] ${room.ready ? 'bg-cubdle-green' : 'bg-cubdle-blue'}`}
      >
        {seconds !== null ? `Départ dans ${seconds}…` : room.ready ? 'Prêt ✓' : 'Je suis prêt'}
      </button>
      <div aria-live="polite" className="flex min-h-7 flex-wrap items-center justify-center gap-1 text-center font-body text-[15px] text-white">
        <ReadyLine room={room} missing={missing} seconds={seconds} />
      </div>
      <BackButton onClick={onLeave}>Quitter le salon</BackButton>
    </>
  );
}

function Notice({ children }) {
  if (!children) return null;
  return (
    <p role="status" className="fixed left-1/2 top-2.5 z-[60] w-max max-w-[92vw] -translate-x-1/2 rounded-xl bg-black px-4 py-2 text-center font-body text-sm font-bold text-white">
      {children}
    </p>
  );
}

/** /online/salon/:code */
export default function OnlineRoom() {
  const code = useParams().code.toUpperCase();
  const navigate = useNavigate();
  const moved = useLocation().state?.moved;
  const { room, error, notice, act, changeSettings } = useRoom(code);
  // Partie vue sur cette page : son écran de fin reste affiché jusqu'à « Rejouer » ou « Salon »
  const [watched, setWatched] = useState(null);
  if (room?.playing && room.game && watched !== room.game.id) setWatched(room.game.id);

  const leave = () => {
    leaveRoom().catch(() => { /* la place se libère toute seule au bout d'une minute */ });
    navigate('/online');
  };

  if (error) {
    return (
      <OnlinePage>
        <section className={`${CARD} flex flex-col items-center gap-4 text-center`}>
          <p className="font-body font-bold">{error.message}</p>
          <button type="button" onClick={() => navigate('/online')} className={`${BIG_BUTTON} w-full bg-cubdle-blue`}>Jeu en ligne</button>
        </section>
      </OnlinePage>
    );
  }
  if (room?.game && (room.playing || watched === room.game.id)) {
    const Game = room.mode === 'coop' ? CoopGame : VersusGame;
    const close = () => { setWatched(null); window.scrollTo(0, 0); };
    return (
      <>
        <Notice>{notice}</Notice>
        <Game
          key={room.game.id}
          room={room}
          act={act}
          onQuit={leave}
          onReplay={() => { act('ready', { ready: true }); close(); }}
          onLobby={close}
        />
      </>
    );
  }
  return (
    <OnlinePage title={null}>
      <Notice>{notice}</Notice>
      {moved && <p className="text-center font-body text-sm font-bold text-white">{moved}</p>}
      {room
        ? <Lobby room={room} act={act} changeSettings={changeSettings} onLeave={leave} />
        : <p className="py-10 text-center font-body text-white">Chargement…</p>}
    </OnlinePage>
  );
}
