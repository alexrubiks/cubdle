import CreatorBadge from './CreatorBadge';
import SupporterBadge from './SupporterBadge';
import EndlessBadge from './EndlessBadge';

/**
 * Badges à côté d'un pseudo : mini cube pour le créateur, sinon cœur pour les soutiens,
 * suivi du ∞ de son meilleur palier en mode infini (`endless` : {jeu: palier}).
 */
export default function UserBadge({ creator, supporter, endless, size }) {
  return (
    <>
      {creator ? <CreatorBadge size={size} /> : supporter ? <SupporterBadge size={size} /> : null}
      <EndlessBadge badges={endless} size={size} />
    </>
  );
}
