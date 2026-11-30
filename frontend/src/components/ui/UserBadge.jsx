import CreatorBadge from './CreatorBadge';
import SupporterBadge from './SupporterBadge';

/** Badge à côté d'un pseudo : mini cube pour le créateur, sinon cœur pour les soutiens. */
export default function UserBadge({ creator, supporter, size }) {
  if (creator) return <CreatorBadge size={size} />;
  if (supporter) return <SupporterBadge size={size} />;
  return null;
}
