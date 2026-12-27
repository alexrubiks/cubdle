import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import PlayerCube from '../components/profile/PlayerCube';
import { BIG_BUTTON, BackButton, CARD, OnlinePage } from '../components/online/OnlineUI';
import { CODE_MIN, MODES, cleanCode, joinRoom } from '../utils/online';
import { useUser } from '../utils/userContext';

const checker = (light, dark) => Array.from({ length: 9 }, (_, i) => (i % 2 ? light : dark));
const FRIENDS = [checker('vert', 'vert-fonce'), checker('bleu-clair', 'bleu'), checker('violet', 'violet-fonce')];
const RIVAL = checker('rouge', 'bordeaux');

function ModeButton({ mode, children, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[clamp(170px,27vh,240px)] w-full flex-col items-center justify-center gap-2 rounded-2xl border-4 border-black bg-[#FDFBD4] px-4 py-5 transition-transform hover:scale-[1.02] active:scale-95"
    >
      <span className="flex items-center gap-2 font-title text-[22px] font-extrabold" aria-hidden="true">{children}</span>
      <span className="font-title text-[32px] font-extrabold leading-tight">{MODES[mode].label}</span>
      <span className="max-w-[30ch] font-body text-sm font-medium leading-snug">{MODES[mode].text}</span>
    </button>
  );
}

function Menu() {
  const { user } = useUser();
  const navigate = useNavigate();
  const mine = <PlayerCube cube={user?.avatar ?? checker('jaune', 'orange')} size={44} />;
  return (
    <OnlinePage>
      <ModeButton mode="coop" onClick={() => navigate('/online/coop')}>
        {mine}
        {FRIENDS.map((cube) => <PlayerCube key={cube[0]} cube={cube} size={44} />)}
      </ModeButton>
      <ModeButton mode="versus" onClick={() => navigate('/online/versus')}>
        {mine}
        VS
        <PlayerCube cube={RIVAL} size={44} />
      </ModeButton>
      <BackButton onClick={() => navigate('/')} />
    </OnlinePage>
  );
}

function CodeForm({ mode }) {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (code.length < CODE_MIN || sending) return;
    setSending(true);
    setError(null);
    try {
      const { ok, data } = await joinRoom(code, mode);
      if (ok) {
        // Le salon existait déjà dans l'autre mode : on y va quand même, en le disant
        const moved = data.mode !== mode ? `Ce salon est en ${MODES[data.mode].label}` : null;
        navigate(`/online/salon/${data.code}`, { state: { moved } });
        return;
      }
      setError(data?.reason === 'full'
        ? `${data.error} Réessaie quand une place se libère, ou prenez un autre code.`
        : data?.error ?? 'Salon indisponible, réessaie.');
    } catch {
      setError('Pas de connexion. Réessaie dans un instant.');
    }
    setSending(false);
  };

  return (
    <OnlinePage>
      <form onSubmit={submit} className={`${CARD} flex flex-col gap-3 text-center`}>
        <h2 className="font-title text-3xl font-extrabold">{MODES[mode].label}</h2>
        <label htmlFor="room-code" className="font-body font-bold">Code du salon</label>
        <input
          id="room-code"
          value={code}
          onChange={(e) => { setCode(cleanCode(e.target.value)); setError(null); }}
          placeholder="____"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="w-full rounded-xl border-[3px] border-black bg-white px-3 py-2 text-center font-title text-3xl font-extrabold tracking-[0.18em] outline-none placeholder:text-black/30 focus:border-cubdle-background"
        />
        <p className="font-body text-sm">
          Au moins 4 lettres ou chiffres. Donne le même code à tes amis&nbsp;: vous arriverez dans le même salon.
        </p>
        <button type="submit" disabled={code.length < CODE_MIN || sending} className={`${BIG_BUTTON} bg-cubdle-blue`}>
          {sending ? 'Un instant…' : 'Entrer'}
        </button>
        {error && <p role="alert" className="font-body text-sm font-bold text-red-700">{error}</p>}
      </form>
      <BackButton onClick={() => navigate('/online')} />
    </OnlinePage>
  );
}

/** /online : choix du mode. /online/coop et /online/versus : code du salon. */
export default function Online() {
  const { mode } = useParams();
  if (!mode) return <Menu />;
  return MODES[mode] ? <CodeForm mode={mode} /> : <Navigate to="/online" replace />;
}
