import { useState } from 'react';
import LaurelBadge from '../profile/LaurelBadge';
import Celebration from '../ui/Celebration';
import { badgeTitle, endlessGame, isCelebrated, markCelebrated } from '../../utils/endless';

/** Badge gagné : il reste affiché jusqu'à « Continuer », puis la partie reprend. `run` : la partie, au niveau atteint. */
export default function BadgeCelebration({ game, tier, run, onClose }) {
  return (
    <Celebration
      tier={tier}
      title={badgeTitle(tier)}
      text={`Mode infini ${game === 'compet' ? 'Compétition' : endlessGame(game).label} · ${run.status === 'completed' ? 'tout trouvé' : `niveau ${run.level} atteint`}`}
      onClose={() => { markCelebrated(game, tier); onClose(); }}
    >
      <LaurelBadge game={game} tier={tier} className="h-full w-full" />
    </Celebration>
  );
}

/**
 * À l'ouverture du mode infini : badges dont le joueur n'a pas encore vu l'animation, l'un après l'autre.
 * `badges` : state.badges_to_celebrate (un par jeu, au meilleur palier).
 */
export function BadgeCatchUp({ badges = [] }) {
  const [, setClosed] = useState(0);  // redessine après chaque « Continuer »
  const next = badges.find((badge) => !isCelebrated(badge));
  if (!next) return null;
  // key : l'animation repart de zéro pour chaque badge
  return <BadgeCelebration key={next.game} game={next.game} tier={next.tier} run={next} onClose={() => setClosed((n) => n + 1)} />;
}
