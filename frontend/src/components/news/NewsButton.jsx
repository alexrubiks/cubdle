import { Link } from 'react-router-dom';
import { useSeenNews } from '../../utils/news';

/** Haut de l'accueil : page des nouveautés, avec le nombre qu'il reste à découvrir. Disparaît quand tout est coché. */
export default function NewsButton() {
  const { ready, left } = useSeenNews();
  if (!ready || left === 0) return null;
  return (
    <Link
      to="/nouveautes"
      className="-my-1.5 flex min-h-8 items-center gap-1.5 rounded-lg border-2 border-black bg-white px-2 font-title text-xs font-extrabold text-black transition-transform hover:scale-105 active:scale-95"
    >
      Nouveautés
      <span aria-label={`${left} à découvrir`} className="flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full bg-cubdle-red px-1 text-[0.6875rem] leading-none text-white">
        {left}
      </span>
    </Link>
  );
}
