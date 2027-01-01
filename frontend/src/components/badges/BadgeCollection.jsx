import { useState } from 'react';
import { BadgeIcon } from '../profile/PlayerBadges';
import { BADGE_404, BADGE_GROUPS, badgeExplanation, badgeImage, badgeName, isOver } from '../../utils/badges';
import { compBadgeText, compPath } from '../../utils/comps';
import { labelOf } from '../../utils/profile';

/** Une rubrique : ses badges, et l'explication de celui qu'on touche juste dessous. */
function Group({ title, items, openKey, onToggle }) {
  const open = items.find((item) => item.key === openKey);
  return (
    <div className="mb-4 last:mb-0">
      <h4 className="mb-1 font-title text-[0.9375rem] font-extrabold">{title}</h4>
      <div className="grid grid-cols-5 gap-1 md:grid-cols-12">
        {items.map(({ key, name, icon }) => (
          <button
            key={key}
            type="button"
            aria-label={name}
            aria-expanded={key === openKey}
            onClick={() => onToggle(key)}
            className={`flex justify-center rounded-xl py-2 transition-colors ${key === openKey ? 'bg-black/10' : 'hover:bg-black/5'}`}
          >
            {icon}
          </button>
        ))}
      </div>
      <p role="status" className={open ? 'mt-1.5 text-center font-body text-sm leading-snug' : ''}>
        {open && <>{open.explanation[0] && <b>{open.explanation[0]} : </b>}{open.explanation[1]}{open.link}</>}
      </p>
    </div>
  );
}

const ICON = 'h-[3.25rem] w-[3.25rem]';

/**
 * Tous les badges d'un joueur, par rubrique. Dans son propre profil, ceux qui manquent sont en pointillés ;
 * chez les autres, on ne montre que les badges gagnés.
 */
export default function BadgeCollection({ profile }) {
  const [openKey, setOpenKey] = useState(null);
  const tiers = Object.fromEntries(profile.owned_badges.filter((b) => b.type === 'collection').map((b) => [b.key, b.tier]));

  const groups = BADGE_GROUPS.map((group, i) => {
    const collection = group.keys
      .filter((key) => tiers[key] || (profile.is_me && !isOver(group)))
      .map((key) => ({
        key,
        name: key === BADGE_404 && !tiers[key] ? 'Badge mystère' : `${badgeName(key)}${tiers[key] ? '' : ', pas encore gagné'}`,
        icon: <img src={badgeImage(key, tiers[key])} alt="" className={ICON} />,
        explanation: badgeExplanation(key, tiers[key], profile),
      }));
    // Créateur, soutien et modes infinis : dans la première rubrique
    const others = i > 0 ? [] : profile.owned_badges.filter((b) => !['collection', 'comp'].includes(b.type)).map((b) => ({
      key: b.key, name: labelOf(b), icon: <BadgeIcon badge={b} className={ICON} />, explanation: [null, labelOf(b)],
    }));
    return { title: group.title, items: [...others, ...collection] };
  });
  // Compétitions : seulement celles qu'on a (les autres ne sont proposées qu'à leurs inscrits)
  groups.push({
    title: 'Compétitions',
    items: profile.owned_badges.filter((b) => b.type === 'comp').map((b) => ({
      key: b.key, name: labelOf(b), icon: <BadgeIcon badge={b} className={ICON} />, explanation: [b.name, compBadgeText(b)],
      link: profile.is_me && <><br /><a href={compPath(b.key.slice('comp:'.length))} className="font-bold underline underline-offset-2">Voir le classement</a></>,
    })),
  });

  const shown = groups.filter((group) => group.items.length > 0);
  if (shown.length === 0) return <p className="font-body text-sm text-black/60">Pas encore de badge.</p>;
  return (
    <>
      <p className="mb-3 font-body text-sm text-black/60">Touche un badge pour savoir {profile.is_me ? 'comment l\'obtenir' : 'd\'où il vient'}.</p>
      {shown.map((group) => (
        <Group key={group.title} {...group} openKey={openKey} onToggle={(key) => setOpenKey(key === openKey ? null : key)} />
      ))}
    </>
  );
}
