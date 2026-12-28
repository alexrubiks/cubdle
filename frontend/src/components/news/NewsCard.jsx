import { Bell, CalendarDays, Check, Infinity as InfinityIcon, Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Globe } from '../online/HubButtons';
import PlayerCube from '../profile/PlayerCube';
import { badgeImage } from '../../utils/badges';
import { useUser } from '../../utils/userContext';

const CUBE = Array.from({ length: 9 }, (_, i) => (i % 2 ? 'jaune' : 'orange'));
const icon = (Icon, color) => <Icon size={28} strokeWidth={2.75} className={color} />;

const DRAWINGS = {
  news_online: () => <Globe size={34} />,
  news_infinite: () => icon(InfinityIcon, 'text-cubdle-red'),
  news_badges: () => <img src={badgeImage('streak', 3)} alt="" className="h-10 w-10" />,
  news_profile: (user) => <PlayerCube cube={user?.avatar ?? CUBE} size={34} />,
  news_notifications: () => icon(Bell, 'text-cubdle-orange'),
  news_archives: () => icon(CalendarDays, 'text-cubdle-background'),
  news_base_guess: () => icon(Search, 'text-black'),
};

/** Une nouveauté : toucher la carte l'ouvre (et la coche), la case à droite la coche ou la décoche. */
export default function NewsCard({ news, seen, onMark }) {
  const navigate = useNavigate();
  const { user, openProfile, openSettings } = useUser();

  const open = () => {
    onMark(true);
    if (news.to) navigate(news.to);
    else if (news.panel === 'profile' && user) openProfile(user.user_id);
    else openSettings(); // sans compte : propose de se connecter
  };

  return (
    <li className={`flex items-stretch overflow-hidden rounded-2xl border-4 border-black ${seen ? 'bg-[#dfe6d3]' : 'bg-[#FDFBD4]'}`}>
      <button type="button" onClick={open} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-3 text-left active:bg-black/5">
        <span aria-hidden="true" className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border-[3px] border-black bg-white ${seen ? 'opacity-60' : ''}`}>
          {DRAWINGS[news.key](user)}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-title text-base font-extrabold leading-tight">{news.title}</span>
          <span className="font-body text-[0.8125rem] leading-snug text-black/80">{news.text}</span>
        </span>
      </button>
      <button
        type="button"
        role="checkbox"
        aria-checked={seen}
        aria-label={`${news.title} : déjà vu`}
        onClick={() => onMark(!seen)}
        className="flex w-14 shrink-0 items-center justify-center"
      >
        <span className={`flex h-7 w-7 items-center justify-center rounded-lg border-[3px] border-black ${seen ? 'bg-cubdle-green' : 'bg-white'}`}>
          {seen && <Check size={18} strokeWidth={4} />}
        </span>
      </button>
    </li>
  );
}
