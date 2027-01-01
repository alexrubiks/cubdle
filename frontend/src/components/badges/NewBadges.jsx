import { useEffect, useState } from 'react';
import { BadgeIcon } from '../profile/PlayerBadges';
import { compBadgeText } from '../../utils/comps';
import Celebration from '../ui/Celebration';
import { BADGE_404, badgeImage, badgeName, badgeText, claim404, forget404, markBadgeSeen, onNewBadges } from '../../utils/badges';

const TIER_STYLES = ['bronze', 'silver', 'gold', 'rainbow'];
const REVEAL_DELAY = 2200; // le temps de voir la réponse du jeu qu'on vient de finir

const id = ({ key, tier }) => `${key}:${tier}`;

/**
 * Animation des badges de collection, l'un après l'autre, sur toutes les pages :
 * ceux gagnés à l'instant, et ceux dont le joueur n'a pas encore vu l'animation (`user.new_badges`).
 */
export default function NewBadges({ user }) {
  const [won, setWon] = useState([]);
  const [closed, setClosed] = useState([]);
  const hasBadges = user?.badges;

  useEffect(() => {
    const timers = [];
    const stop = onNewBadges((badges) => {
      timers.push(setTimeout(() => setWon((w) => [...w, ...badges]), REVEAL_DELAY));
    });
    return () => { stop(); timers.forEach(clearTimeout); };
  }, []);

  // Page 404 réussie avant d'être connecté, ou avant que le badge existe
  useEffect(() => {
    if (!hasBadges) return;
    if (hasBadges[BADGE_404]) forget404(); // déjà gagné : ne pas le donner au prochain compte
    else claim404();
  }, [hasBadges]);

  const next = [...(user?.new_badges ?? []), ...won].find((badge) => !closed.includes(id(badge)));
  if (!next) return null;

  const close = () => { markBadgeSeen(next); setClosed((c) => [...c, id(next)]); };
  const content = (name, text) => (
    <><b className="font-title text-lg font-extrabold">{name}</b><br /><span className="inline-block first-letter:uppercase">{text}</span></>
  );
  if (next.type === 'comp') {
    return (
      <Celebration key={id(next)} tier={next.tier === 2 ? 'gold' : 'silver'} title="Badge gagné !" text={content(next.name, compBadgeText(next))} onClose={close}>
        <BadgeIcon badge={next} className="h-full w-full" />
      </Celebration>
    );
  }

  const tiered = next.key === 'streak' || next.key === 'perfects';
  return (
    <Celebration
      key={id(next)}
      tier={tiered ? TIER_STYLES[next.tier - 1] : 'gold'}
      title="Badge gagné !"
      text={content(badgeName(next.key), badgeText(next.key, next.tier))}
      onClose={close}
    >
      <img src={badgeImage(next.key, next.tier)} alt="" className="h-full w-full" />
    </Celebration>
  );
}
