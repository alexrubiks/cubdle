import { Check, ChevronLeft, ChevronRight, Flag, Heart, Lock, Timer, X } from 'lucide-react';
import { ENDLESS_GAMES } from '../../utils/endless';
import { BOT_LABELS, CHOICES, DIFFICULTY_LABELS, TYPE_LABELS, joinList } from '../../utils/online';
import { CARD } from './OnlineUI';

const gameLabel = (slug) => ENDLESS_GAMES.find((g) => g.slug === slug).label;

const life = (text) => <>{text}<Heart size={14} strokeWidth={3} className="fill-cubdle-red" /></>;

/** Règles du Versus : [couleur de la case, ce qu'il y a dedans, explication]. */
const RULES = {
  race: [
    ['bg-cubdle-green', <Flag key="i" size={20} strokeWidth={3} />, 'Le premier à trouver gagne la manche'],
    ['bg-white', <Lock key="i" size={19} strokeWidth={3} />, 'Une erreur te bloque, de plus en plus longtemps'],
  ],
  battle: [
    ['bg-cubdle-yellow', <Timer key="i" size={21} strokeWidth={3} />, 'Le premier à trouver lance le chrono, plus court à chaque manche'],
    ['bg-cubdle-green', life('+1'), 'Pour un Perfect (trouvé sans erreur), sauf en duel'],
    ['bg-cubdle-orange', life('-2'), 'Si tu ne trouves pas à temps (-1 en duel)'],
    ['bg-white', <Lock key="i" size={19} strokeWidth={3} />, 'Une erreur te bloque, de plus en plus longtemps'],
  ],
};

const FINISH_RULE = (finishers) => [
  'bg-cubdle-yellow', finishers, `La course s'arrête à ${finishers} joueurs arrivés, ou quand il n'en reste qu'un en piste`,
];

/** Comment la partie va se passer, sous les réglages. */
function Rules({ mode, type, finishers }) {
  if (mode === 'coop') {
    return (
      <p className="font-body text-sm leading-snug">
        Comme le mode infini solo, avec des vies communes. Une réponse part quand plus de la moitié du groupe l'a validée.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2 border-t border-black/10 pt-4">
      {[...RULES[type], ...(type === 'race' && finishers > 1 ? [FINISH_RULE(finishers)] : [])].map(([color, content, text]) => (
        <div key={text} className="flex items-center gap-3">
          <span className={`flex h-10 w-[52px] shrink-0 items-center justify-center gap-0.5 rounded-[10px] border-[3px] border-black font-title text-base font-extrabold ${color}`}>
            {content}
          </span>
          <span className="font-body text-sm leading-tight">{text}</span>
        </div>
      ))}
    </div>
  );
}

/** Un réglage : son nom, et sa valeur entre deux flèches. */
function Stepper({ label, name, settings, shown, onChange }) {
  const choices = CHOICES[name];
  const index = choices.indexOf(settings[name]);
  const arrow = (Icon, target, text) => (
    <button
      type="button"
      disabled={choices[target] === undefined}
      onClick={() => onChange({ [name]: choices[target] })}
      aria-label={`${label} : ${text}`}
      className="flex h-11 w-10 items-center justify-center transition-transform active:scale-90 disabled:opacity-20"
    >
      <Icon size={24} strokeWidth={3.5} />
    </button>
  );
  return (
    <div className="grid min-h-12 grid-cols-[1fr_2.5rem_minmax(6.5rem,auto)_2.5rem] items-center border-b border-black/10 font-body text-[15px] last:border-b-0">
      <span className="py-1 leading-tight">{label}</span>
      {arrow(ChevronLeft, index - 1, 'précédent')}
      <b className="text-center" aria-live="polite">{shown}</b>
      {arrow(ChevronRight, index + 1, 'suivant')}
    </div>
  );
}

function CoopSettings({ settings, onChange }) {
  return (
    <div className="flex flex-col gap-2">
      <h2 className="font-body text-[15px] font-bold">Jeu</h2>
      <div className="grid grid-cols-2 gap-2.5">
        {ENDLESS_GAMES.map((g) => (
          <button
            key={g.slug}
            type="button"
            aria-pressed={settings.game === g.slug}
            onClick={() => settings.game !== g.slug && onChange({ game: g.slug })}
            className={`min-h-[46px] rounded-xl border-4 border-black font-title text-[15px] font-extrabold transition-transform active:scale-95 ${settings.game === g.slug ? 'bg-cubdle-green' : 'bg-white'}`}
          >
            {g.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function VersusSettings({ settings, onChange }) {
  const battle = settings.type === 'battle';
  const row = (name, label, shown) => (
    <Stepper key={name} name={name} label={label} shown={shown} settings={settings} onChange={onChange} />
  );
  const toggle = (slug) => {
    const games = settings.games.includes(slug) ? settings.games.filter((g) => g !== slug) : [...settings.games, slug];
    if (games.length) onChange({ games }); // toujours au moins un jeu
  };
  return (
    <>
      <div className="flex flex-col">
        {row('type', 'Partie', TYPE_LABELS[settings.type])}
        {row('difficulty', 'Difficulté', DIFFICULTY_LABELS[settings.difficulty])}
        {battle && row('lives', 'Vies', settings.lives)}
        {battle && row('chrono', 'Chrono après une bonne réponse', `${settings.chrono} s`)}
        {!battle && row('target', 'Manches à gagner', settings.target)}
        {!battle && row('finishers', 'Joueurs à l\'arrivée', settings.finishers)}
        {row('hints', 'Indices', settings.hints ? 'Oui' : 'Non')}
      </div>
      <div className="flex flex-col gap-2">
        <h2 className="font-body text-[15px] font-bold">Jeux qui peuvent tomber</h2>
        <div className="grid grid-cols-2 gap-2">
          {ENDLESS_GAMES.map((g) => {
            const on = settings.games.includes(g.slug);
            const Icon = on ? Check : X;
            return (
              <button
                key={g.slug}
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => toggle(g.slug)}
                className={`flex min-h-[46px] items-center justify-center gap-2 rounded-xl border-4 border-black font-title text-[15px] font-extrabold transition-transform active:scale-95 ${on ? 'bg-cubdle-green' : 'bg-cubdle-red'}`}
              >
                <Icon size={18} strokeWidth={4} />
                {g.label}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

/** Les choix du créateur, en texte, pour les autres joueurs. */
function SettingsSummary({ mode, settings, hostName }) {
  const battle = settings.type === 'battle';
  const lines = mode === 'coop' ? [['Jeu', gameLabel(settings.game)]] : [
    ['Partie', battle ? 'Battle Royale, le dernier en vie gagne' : `Course, le premier à ${settings.target} manches gagne`],
    [settings.games.length > 1 ? 'Jeux' : 'Jeu', joinList(settings.games.map(gameLabel))],
    ['Difficulté', DIFFICULTY_LABELS[settings.difficulty]],
    ...(battle ? [['Vies', settings.lives], ['Chrono', `${settings.chrono} s après une bonne réponse`]] : []),
    ...(!battle && settings.finishers > 1 ? [['Arrivée', `Jusqu'à ${settings.finishers} joueurs arrivés`]] : []),
    ['Indices', settings.hints ? 'Oui' : 'Non'],
  ];
  return (
    <>
      <h2 className="font-title text-lg font-extrabold leading-tight">Réglages choisis par {hostName}</h2>
      <dl className="flex flex-col gap-2 font-body text-[15px]">
        {lines.map(([name, value]) => (
          <div key={name} className="grid grid-cols-[84px_1fr] gap-2.5">
            <dt className="text-black/60">{name}</dt>
            <dd className="m-0 font-bold">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export default function RoomSettings({ room, onChange }) {
  const { mode } = room;
  const settings = { finishers: 1, ...room.settings }; // salon créé avant ce réglage
  const Editor = mode === 'coop' ? CoopSettings : VersusSettings;
  const bots = settings.bots ?? 'normal';
  return (
    <section className={`${CARD} flex flex-col gap-4`}>
      {room.test && room.is_host && (
        <Stepper name="bots" label="Joueurs simulés" shown={BOT_LABELS[bots]} settings={{ bots }} onChange={onChange} />
      )}
      {room.is_host
        ? <Editor settings={settings} onChange={onChange} />
        : <SettingsSummary mode={mode} settings={settings} hostName={room.players.find((p) => p.is_host)?.pseudo ?? '…'} />}
      <Rules mode={mode} type={settings.type} finishers={settings.finishers} />
    </section>
  );
}
