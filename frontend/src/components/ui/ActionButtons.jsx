import { Link } from 'react-router-dom';
import { Trophy, CalendarDays, Infinity as InfinityIcon } from 'lucide-react';
import { useNewGamesAnnouncement } from '../../utils/announcements';
import { useUser } from '../../utils/userContext';
import { canPlayOnline } from '../../utils/online';
import HubButtons from '../online/HubButtons';

const BUTTON = "flex-1 py-2.5 border-4 border-black rounded-xl font-title font-extrabold text-sm max-[425px]:text-xs hover:scale-105 active:scale-95 transition-transform flex items-center justify-center gap-1.5";
const ICON = "w-[1.0625rem] h-[1.0625rem] max-[425px]:w-[0.8125rem] max-[425px]:h-[0.8125rem]";

/**
 * Boutons du bas de page. `withExtras` (accueil uniquement, à partir du lancement) :
 * une rangée en plus au-dessus avec « Anciens défis » et « Mode infini »
 * (avec un « ! » tant que l'annonce des nouveaux jeux n'a pas été vue).
 */
function ActionButtons({ onLeaderboard, onHowToPlay, withExtras = false }) {
  const { visible: hasNews } = useNewGamesAnnouncement();
  const { user } = useUser();

  if (withExtras && canPlayOnline(user)) {
    return <HubButtons onLeaderboard={onLeaderboard} onHowToPlay={onHowToPlay} hasNews={hasNews} />;
  }
  return (
    <div className="flex flex-col gap-2.5 w-full mt-6 max-w-sm px-8 mx-auto">
      {withExtras && (
        <div className="flex gap-2.5">
          <Link to="/archives" className={`${BUTTON} bg-cubdle-blue`}>
            <CalendarDays className={ICON} strokeWidth={2.5} />
            <span>Anciens défis</span>
          </Link>
          <Link to="/infini" className={`${BUTTON} relative bg-cubdle-red`}>
            {hasNews && (
              <span
                aria-label="Nouveau"
                className="endless-pop absolute -right-3 -top-3 flex h-6 w-6 items-center justify-center rounded-full border-[3px] border-black bg-cubdle-yellow font-title text-sm font-extrabold leading-none"
              >
                !
              </span>
            )}
            <InfinityIcon className={ICON} strokeWidth={3} />
            <span>Mode infini</span>
          </Link>
        </div>
      )}

      <div className="flex gap-2.5">
        <button onClick={onLeaderboard} className={`${BUTTON} bg-cubdle-yellow`}>
          <Trophy className={ICON} />
          <span>Classements</span>
        </button>

        <button onClick={onHowToPlay} className={`${BUTTON} bg-white`}>
          Comment jouer
        </button>
      </div>
    </div>
  );
}

export default ActionButtons;
