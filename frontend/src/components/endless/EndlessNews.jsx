import { Link } from 'react-router-dom';
import Modal from '../ui/Modal';
import { usePreference } from '../../utils/preferences';
import { ENDLESS_GAMES } from '../../utils/endless';

// Jeux annoncés, avec leur phrase d'accroche
const NEW_GAMES = {
  compet: 'De la plus connue à la plus obscure',
  podium: 'Tous les podiums des championnats de France',
  nr: 'Les records de France, actuels et anciens',
};

/** Annonce des nouveaux jeux du mode infini, à la première visite (une fois par appareil). */
export default function EndlessNews() {
  const [seen, setSeen] = usePreference('infiniteNewGamesSeen');
  if (seen) return null;
  const close = () => setSeen(true);

  return (
    <Modal title="Nouveaux jeux !" onClose={close}>
      <p>
        Le mode infini ne se joue plus seulement avec les cubeurs. <strong>Trois nouveaux jeux</strong> arrivent,
        chacun avec ses jetons et son classement :
      </p>
      <div className="mt-4 flex flex-col gap-2.5">
        {ENDLESS_GAMES.filter((g) => g.slug in NEW_GAMES).map((g) => (
          <Link
            key={g.slug}
            to={g.path}
            onClick={close}
            className={`flex items-center gap-3 rounded-xl border-4 border-black px-3 py-2.5 text-black transition-transform hover:scale-105 active:scale-95 ${g.color}`}
          >
            <img src={g.icon} alt="" className="h-8 w-8 shrink-0" />
            <span className="flex flex-col leading-tight">
              <span className="font-title text-base font-extrabold">{g.label}</span>
              <span className="text-xs">{NEW_GAMES[g.slug]}</span>
            </span>
          </Link>
        ))}
      </div>
    </Modal>
  );
}
