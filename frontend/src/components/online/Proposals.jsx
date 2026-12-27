import { Check, X } from 'lucide-react';
import PlayerCube from '../profile/PlayerCube';

/** Une case par joueur : vert oui, rouge non, blanc pas encore voté. Les votes sont anonymes. */
function Votes({ yes, no, total }) {
  const size = total > 5 ? 'h-3 w-3 rounded-[3px] border-[1.5px] max-[380px]:h-2.5 max-[380px]:w-2.5' : 'h-3.5 w-3.5 rounded border-2';
  return (
    <span className={`flex shrink-0 ${total > 5 ? 'gap-0.5' : 'gap-1'}`} role="img" aria-label={`${yes} oui, ${no} non sur ${total} joueurs`}>
      {Array.from({ length: total }, (_, i) => (
        <i key={i} className={`shrink-0 border-black ${size} ${i < yes ? 'bg-cubdle-green' : i >= total - no ? 'bg-cubdle-red' : 'bg-white'}`} />
      ))}
    </span>
  );
}

function VoteButton({ icon: Icon, label, pressed, color, onClick, disabled }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      // after : zone de toucher plus grande que le bouton
      className={`relative flex h-9 w-9 items-center justify-center rounded-[9px] border-[3px] border-black transition-transform active:scale-90 after:absolute after:-inset-x-1.5 after:-inset-y-2 after:content-[''] ${pressed ? color : 'bg-white'}`}
    >
      <Icon size={22} strokeWidth={4} />
    </button>
  );
}

/**
 * Propositions en cours de vote. `verdict` : { id, kind, by, name } proposition qui vient d'être
 * envoyée ou refusée, montrée un instant.
 */
export default function Proposals({ proposals, verdict, voters, authorOf, blocked, onVote }) {
  const settled = verdict && proposals.find((p) => p.by === verdict.by && p.name === verdict.name);
  const rows = [
    ...proposals.map((p) => (p === settled ? { ...p, verdict: verdict.kind } : p)),
    // Tranchée avant même d'avoir été affichée ici
    ...(verdict && !settled ? [{ id: `v${verdict.id}`, by: verdict.by, name: verdict.name, verdict: verdict.kind }] : []),
  ];
  return (
    <ul className="m-0 flex w-full max-w-md list-none flex-col gap-[7px] p-0" aria-live="polite">
      {rows.map((p) => {
        const author = authorOf(p.by);
        const color = p.verdict === 'sent' ? 'bg-cubdle-green' : p.verdict ? 'bg-cubdle-red' : 'bg-white';
        return (
          <li key={p.id} className={`flex min-h-[58px] items-center gap-2 rounded-xl border-[3px] border-black px-2 py-1.5 font-body transition-colors ${color}`}>
            <PlayerCube cube={author.avatar} size={26} />
            <div className="min-w-0 flex-1">
              <b className="block text-[15px] leading-tight">{p.name}</b>
              <div className="mt-0.5 flex items-center gap-[7px]">
                <span className="truncate text-[13px] text-black/60">{author.name}</span>
                {!p.verdict && <Votes yes={p.yes} no={p.no} total={voters} />}
              </div>
            </div>
            {p.verdict ? <b className="shrink-0 text-sm">{p.verdict === 'sent' ? 'Envoyé !' : 'Refusé'}</b> : (
              <span className="flex shrink-0 gap-1.5">
                <VoteButton icon={Check} label={`Valider ${p.name}`} pressed={p.mine === true} color="bg-cubdle-green" disabled={blocked} onClick={() => onVote(p.id, true)} />
                <VoteButton icon={X} label={`Refuser ${p.name}`} pressed={p.mine === false} color="bg-cubdle-red" disabled={blocked} onClick={() => onVote(p.id, false)} />
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
