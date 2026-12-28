import { useNavigate } from 'react-router-dom';
import Modal from '../ui/Modal';
import { useSeenNews } from '../../utils/news';
import { useUser } from '../../utils/userContext';

/** Message d'accueil de l'ouverture du jeu en ligne (1er janvier 2027), une fois par joueur. */
export default function NewYearModal() {
  const navigate = useNavigate();
  const { onlineLaunched } = useUser();
  const { ready, isSeen, mark } = useSeenNews();
  if (!onlineLaunched || !ready || isSeen('new_year')) return null;

  const close = () => mark(['new_year']);
  return (
    <Modal title="Bonne année !" onClose={close}>
      <p>
        Pour bien commencer 2027, tu peux maintenant jouer <strong>en ligne avec tes amis</strong>.
      </p>
      <p className="mt-3">
        Et comme Cubdle a beaucoup changé ces dernières semaines, tout est réuni dans une page :
        découvre les nouveautés <strong>à ton rythme</strong>, et coche celles que tu connais déjà.
      </p>
      <button
        type="button"
        onClick={() => { close(); navigate('/nouveautes'); }}
        className="mt-5 min-h-12 w-full rounded-xl border-4 border-black bg-cubdle-yellow font-title text-base font-extrabold text-black transition-transform hover:scale-105 active:scale-95"
      >
        Voir les nouveautés
      </button>
    </Modal>
  );
}
