import { useNavigate } from 'react-router-dom';
import { LogIn } from 'lucide-react';
import { API_URLS } from '../../utils';
import { rememberPage } from '../../utils/afterLogin';
import { BIG_BUTTON, BackButton, CARD, OnlinePage } from './OnlineUI';

/** Jeu en ligne sans être connecté. Après la connexion, on revient sur la même page (lien d'un salon…). */
export default function OnlineLogin() {
  const navigate = useNavigate();
  return (
    <OnlinePage>
      <div className={`${CARD} flex flex-col gap-4 text-center`}>
        <p className="font-body text-[15px] leading-snug">
          Joue avec tes amis, en équipe ou les uns contre les autres. Il faut être connecté, pour savoir qui est qui.
        </p>
        <button
          type="button"
          onClick={() => { rememberPage(); window.location.href = API_URLS.authWcaLogin; }}
          className={`${BIG_BUTTON} bg-cubdle-yellow`}
        >
          <LogIn size={18} strokeWidth={3} /> Se connecter avec la WCA
        </button>
      </div>
      <BackButton onClick={() => navigate('/')} />
    </OnlinePage>
  );
}
