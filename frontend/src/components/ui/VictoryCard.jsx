import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useGameLink, useArchiveDate } from '../../utils/archiveContext';
import { formatDateFr, getParisToday, isLaunched } from '../../utils/dates';
import { GAMES, archiveGames } from '../../utils/games';
import { loadProgress } from '../../utils/localProgress';
import { Trophy } from 'lucide-react';

function Countdown() {
  const [timeLeft, setTimeLeft] = useState('');

  useEffect(() => {
    function compute() {
      const now = new Date();
      const tomorrow = new Date();
      tomorrow.setHours(24, 0, 0, 0);
      const diff = tomorrow - now;
      const h = String(Math.floor(diff / 3600000)).padStart(2, '0');
      const m = String(Math.floor((diff % 3600000) / 60000)).padStart(2, '0');
      const s = String(Math.floor((diff % 60000) / 1000)).padStart(2, '0');
      setTimeLeft(`${h}:${m}:${s}`);
    }
    compute();
    const interval = setInterval(compute, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <span className="font-title font-extrabold text-2xl text-cubdle-background tabular-nums">
      {timeLeft}
    </span>
  );
}

export function ShareBlock({ guesses, buildShareText, shareData, archiveDate }) {
  const [copied, setCopied] = useState(false);
  let text = buildShareText(guesses, shareData);
  // En archive : on précise le jour du défi sous la première ligne
  if (archiveDate) {
    const [first, ...rest] = text.split('\n');
    text = [first, `📅 Défi du ${formatDateFr(archiveDate, { day: 'numeric', month: 'long', year: 'numeric' })} (en décalé)`, ...rest].join('\n');
  }

  const handleCopy = () => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="flex flex-col gap-3 h-full">
      <span className="font-body text-xs text-black/40 uppercase tracking-wide">
        Partager
      </span>
      <pre className="font-body text-sm text-black bg-black/5 rounded-xl p-3 whitespace-pre-wrap leading-relaxed flex-1">
        {text}
      </pre>
      <button
        onClick={handleCopy}
        className={`w-full py-2 border-2 border-black rounded-xl font-title font-bold text-sm transition-colors
          ${copied ? 'bg-cubdle-green text-black' : 'bg-white text-black hover:bg-black/5'}`}
      >
        {copied ? '✓ Copié !' : 'Copier'}
      </button>
    </div>
  );
}


export default function VictoryCard({ name, label, guesses, skipped = 0, nextTo, buildShareText, shareData, stats, link, avatarUrl, onLeaderboard }) {
  // En archive : "Jeu suivant" reste dans le même jour
  const archiveDate = useArchiveDate();
  const archiveNext = useGameLink(nextTo, 'next');
  if (archiveNext) nextTo = archiveNext.to;

  // Tous les jeux du jour terminés (celui-ci compris) : retour au menu / aux anciens défis
  const day = archiveDate ?? getParisToday();
  const dayGames = archiveDate ? archiveGames(day) : GAMES.filter((g) => !g.launchOnly || isLaunched(day));
  const progress = loadProgress(day);
  const allDone = dayGames.every((g) => progress[`${g.slug}_done`]);

  const ref = useRef(null);

  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  return (
    <div
      ref={ref}
      className="flex flex-col sm:flex-row gap-6 bg-white border-4 border-black rounded-2xl p-6 mt-4"
    >
      {/* ── GAUCHE : infos victoire ── */}
      <div className="flex flex-col items-center gap-4 flex-1">

        <p className="font-body text-sm text-black/50 text-center">
          {label ?? 'Bravo ! La réponse était :'}
        </p>

        <div className="flex flex-row items-center justify-center gap-5">
          <div className="flex flex-col items-center gap-4">
            <span className="font-title font-extrabold text-2xl text-black text-center">
              {link ? (
                <a 
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="decoration-2 hover:text-cubdle-background transition-colors"
                >
                  {name}
                </a>
              ) : (
                name
              )}
            </span>

            {stats ?? (
              <div className="flex flex-col items-center gap-1">
                <span className="font-body text-xs text-black/40 uppercase tracking-wide">
                  Trouvé en
                </span>

                <span className="font-title font-extrabold text-4xl text-cubdle-background">
                  {guesses.length + skipped} essai{guesses.length + skipped > 1 ? 's' : ''}
                </span>
                {/* Essais passés avec « Passer pour avoir un indice » (comptés comme au classement) */}
                {skipped > 0 && (
                  <span className="font-body text-xs text-black/40">
                    dont {skipped} passé{skipped > 1 ? 's' : ''}
                  </span>
                )}
              </div>
            )}
          </div>
          
          {avatarUrl && (
            <div className="w-24 h-32 md:w-28 md:h-36 rounded-xl border-4 border-black overflow-hidden bg-black/5 flex-shrink-0">
              <img
                src={avatarUrl}
                alt={name}
                className="w-full h-full object-cover"
                onError={(e) => { e.currentTarget.style.display = 'none'; }}
              />
            </div>
          )}
                    
        </div>

        <div className="w-full h-[2px] bg-black/10 rounded-full" />

        <div className="flex items-center justify-center gap-4">

          {/* Compte à rebours : seulement pour le défi du jour (pas en archive) */}
          {!archiveDate && (
            <div className="flex flex-col items-center gap-1">
              <span className="font-body text-xs text-black/40 uppercase tracking-wide">
                Prochain défi dans
              </span>

              <Countdown />

              <span className="font-body text-[0.625rem] text-black/30">
                Heure de Paris
              </span>
            </div>
          )}

          <button
            onClick={onLeaderboard}
            className="
              flex h-11 w-11 items-center justify-center
              rounded-xl border-2 border-black
              bg-cubdle-yellow
              transition-transform
              hover:scale-105
              active:scale-95
            "
            title="Classement du jour"
          >
            <Trophy size={20} />
          </button>

        </div>

        {allDone ? (
          <Link
            to={archiveDate ? '/archives' : '/'}
            className="w-full py-3 bg-cubdle-background border-4 border-black rounded-xl font-title font-extrabold text-white text-center hover:opacity-90 transition-opacity"
          >
            {archiveDate ? 'Retour aux anciens défis' : 'Retour au menu'}
          </Link>
        ) : nextTo && (
          <Link
            to={nextTo}
            className="w-full py-3 bg-cubdle-background border-4 border-black rounded-xl font-title font-extrabold text-white text-center hover:opacity-90 transition-opacity"
          >
            Jeu suivant →
          </Link>
        )}
      </div>

      {/* Divider vertical */}
      <div className="hidden sm:block w-[2px] bg-black/10 rounded-full" />

      {/* ── DROITE : partage ── */}
      <div className="flex-1">
        {buildShareText
          ? <ShareBlock guesses={guesses} buildShareText={buildShareText} shareData={shareData} archiveDate={archiveDate} />
          : null
        }
      </div>
    </div>
  );
}