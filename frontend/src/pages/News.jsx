import { useNavigate } from 'react-router-dom';
import NewsCard from '../components/news/NewsCard';
import { BackButton, OnlinePage } from '../components/online/OnlineUI';
import { NEWS, useSeenNews } from '../utils/news';

/** /nouveautes : tout ce qui a été ajouté récemment, à découvrir dans l'ordre qu'on veut. */
export default function News() {
  const navigate = useNavigate();
  const { ready, isSeen, mark, left } = useSeenNews();
  if (!ready) return null;

  return (
    <OnlinePage title="Nouveautés">
      <p className="text-center font-body text-sm text-white">
        {left > 0
          ? 'Touche une carte pour la découvrir, ou coche ce que tu connais déjà.'
          : 'Tu as tout vu ! La liste reste ici si tu veux y revenir.'}
      </p>
      <ul className="flex flex-col gap-3">
        {NEWS.map((n) => (
          <NewsCard key={n.key} news={n} seen={isSeen(n.key)} onMark={(value) => mark([n.key], value)} />
        ))}
      </ul>
      <BackButton onClick={() => navigate('/')} />
    </OnlinePage>
  );
}
