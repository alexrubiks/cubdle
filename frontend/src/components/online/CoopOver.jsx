import { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import PlayerCube from '../profile/PlayerCube';
import LeaderboardModal from '../ui/LeaderboardModal';
import { plural } from '../../utils/endless';
import { BIG_BUTTON, CARD, OnlineHeader } from './OnlineUI';

const actions = (p) => p.props + p.yes + p.no;

/** Rôles de fin de partie (attribués par core/online_coop.py, give_roles). */
const ROLES = {
  brain: ['🧠', 'Cerveau', (p) => plural(p.good, 'bonne réponse proposée', 'bonnes réponses proposées')],
  ball: ['🪨', 'Boulet', (p) => plural(p.bad, 'mauvaise réponse proposée ou validée', 'mauvaises réponses proposées ou validées')],
  sheep: ['🐑', 'Mouton', (p) => `${p.yes} oui sur ${plural(p.yes + p.no, 'vote')}, ${p.props ? plural(p.props, 'proposition') : 'aucune proposition'}`],
  misfit: ['🤷', 'Incompris', (p) => plural(p.rejected, 'proposition refusée', 'propositions refusées')],
  killjoy: ['🙅', 'Rabat-joie', (p) => `${p.no} non aux autres`],
  ghost: ['👻', 'Fantôme', () => "Le moins d'actions de la partie"],
  mate: ['🤝', 'Équipier', (p) => (actions(p) ? `${plural(p.props, 'proposition')}, ${plural(p.yes + p.no, 'vote')}` : 'Aucune action')],
};

function RoleRow({ player }) {
  const [emoji, name, detail] = ROLES[player.role] ?? ROLES.mate;
  return (
    <li className="flex items-center gap-2.5 rounded-xl border-[3px] border-black bg-white px-2.5 py-2 text-left leading-tight">
      <PlayerCube cube={player.avatar} size={32} />
      <div className="min-w-0 flex-1 font-body">
        <b className="block text-[15px]">{player.pseudo}</b>
        <span className="text-[12.5px] text-black/60">{detail(player)}</span>
      </div>
      <span className="flex w-[78px] shrink-0 flex-col items-center gap-0.5 font-title text-[15px] font-extrabold">
        <span className="text-[22px] leading-none" aria-hidden="true">{emoji}</span>
        {name}
      </span>
    </li>
  );
}

/** Fin d'une partie de Coopération : la réponse, le niveau, le rôle de chacun. `children` : la partie. */
export default function CoopOver({ run, config, onReplay, onLobby, children }) {
  const [showBoard, setShowBoard] = useState(false);
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const completed = run.status === 'completed';
  const { answer } = run;

  return (
    <div className="flex flex-col items-center gap-5 px-5 pb-10">
      <OnlineHeader title={null} />
      <section className={`${CARD} endless-pop flex max-w-md flex-col gap-3 text-center`}>
        <p className="font-body text-[13px] text-black/60">{completed ? 'Incroyable, vous avez tout trouvé !' : config.labels.answer}</p>
        {!completed && answer && (
          <h1 className="font-title text-[26px] font-extrabold leading-tight">
            <a href={config.labels.link(answer)} target="_blank" rel="noopener noreferrer" className="hover:text-cubdle-background">{answer.name}</a>
          </h1>
        )}
        {!completed && answer && config.labels.details && <div className="self-center">{config.labels.details(answer)}</div>}
        <div>
          <p className="font-body text-[13px] text-black/60">{completed ? 'Niveaux réussis' : 'Niveau atteint'}</p>
          <p className="font-title text-[44px] font-extrabold leading-tight text-cubdle-background">{run.level}</p>
        </div>
        <ul className="m-0 flex list-none flex-col gap-[7px] p-0">
          {run.roles.map((p) => <RoleRow key={p.user_id} player={p} />)}
        </ul>
        {run.ranked && (
          <p className="font-body text-[13px] text-black/60">
            Enregistré dans le classement des équipes{run.team && <> : <b className="text-black">{run.team}</b></>}
          </p>
        )}
        <button type="button" onClick={onReplay} className={`${BIG_BUTTON} min-h-[54px] bg-cubdle-blue`}>Rejouer</button>
        <div className="grid grid-cols-2 gap-2.5">
          <button type="button" onClick={() => setShowBoard(true)} className={`${BIG_BUTTON} !px-2 !text-[15px] bg-cubdle-yellow`}>
            <Trophy size={18} strokeWidth={2.5} /> Classement
          </button>
          <button type="button" onClick={onLobby} className={`${BIG_BUTTON} !px-2 !text-[15px] bg-white`}>Salon</button>
        </div>
      </section>
      <div className="w-full max-w-sm md:w-3/4 md:max-w-[90.625rem]">{children}</div>
      {showBoard && <LeaderboardModal initialGame="infini" initialEndless={run.game} initialTeams onClose={() => setShowBoard(false)} />}
    </div>
  );
}
