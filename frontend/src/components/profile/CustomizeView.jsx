import { useState } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import Banner from './Banner';
import PlayerBadges, { BadgeIcon } from './PlayerBadges';
import PlayerCube from './PlayerCube';
import RoyalDecree from './RoyalDecree';
import { Choice, IconButton, Section, Separator } from './ui';
import { COLORS, MAX_DISPLAYED_BADGES, PATTERNS, isRoyal, labelOf, shortLabelOf, saveProfile } from '../../utils/profile';

const TABS = [{ value: 'cube', label: 'Cube' }, { value: 'banner', label: 'Bannière' }];

/** Personnalisation : cube, bannière et badges affichés. Rien n'est enregistré avant « Enregistrer ». */
export default function CustomizeView({ profile, isCreator, onBack, onSaved }) {
  const [cube, setCube] = useState(profile.avatar);
  const [banner, setBanner] = useState(profile.banner);
  const [picked, setPicked] = useState((profile.shown_badges ?? profile.badges).map((b) => b.key));
  const [tab, setTab] = useState('cube');
  const [brush, setBrush] = useState('rouge');
  const [decree, setDecree] = useState(false);
  const [full, setFull] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const paint = (i) => {
    setTab('cube');
    const next = cube.map((c, j) => (j === i ? brush : c));
    if (!isCreator && isRoyal(next)) setDecree(true);
    else setCube(next);
  };

  const toggleBadge = (key) => {
    if (picked.includes(key)) setPicked(picked.filter((k) => k !== key));
    else if (picked.length < MAX_DISPLAYED_BADGES) setPicked([...picked, key]);
    setFull(!picked.includes(key) && picked.length >= MAX_DISPLAYED_BADGES);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      onSaved(await saveProfile({
        avatar: cube, banner_color: banner.color, banner_pattern: banner.pattern, shown_badges: picked,
      }));
    } catch (e) {
      setError(e instanceof TypeError ? 'Impossible de contacter le serveur.' : e.message);
      setSaving(false);
    }
  };

  const onCube = tab === 'cube';
  const current = onCube ? brush : banner.color;
  const badges = picked.map((key) => profile.owned_badges.find((b) => b.key === key)).filter(Boolean);

  return (
    <>
      <Banner banner={banner} className="h-32">
        <IconButton icon={ArrowLeft} label="Retour au profil" onClick={onBack} className="absolute left-2.5 top-2.5 z-10" />
      </Banner>
      <div className="relative -mt-[6.75rem] flex flex-col items-center px-4 pb-4">
        <PlayerCube cube={cube} size="11.75rem" onPaint={paint} />
        <span className="mt-3 max-w-full break-words text-center font-title text-2xl font-extrabold leading-tight">{profile.pseudo}</span>
        <div className="mt-1.5 flex min-h-10 items-center">
          <PlayerBadges badges={badges} className="h-10 w-10" interactive={false} />
        </div>
      </div>

      <Separator />
      <section className="flex flex-col gap-3 px-4 py-4">
        <Choice value={tab} options={TABS} onChange={setTab} />
        <p className="font-body text-[0.8125rem]">
          {onCube ? 'Choisis une couleur, puis touche les cases du cube.' : 'Choisis la couleur et le motif de ta bannière.'}
        </p>
        <div className="grid grid-cols-6 gap-2">
          {COLORS.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => (onCube ? setBrush(c.key) : setBanner({ ...banner, color: c.key }))}
              aria-label={c.name}
              title={c.name}
              aria-pressed={current === c.key}
              className="flex h-11 items-center justify-center rounded-xl border-[3px] border-black"
              style={{ background: c.hex }}
            >
              {current === c.key && <Check size={24} strokeWidth={4} className={c.dark ? 'text-white' : 'text-black'} />}
            </button>
          ))}
        </div>
        {onCube ? (
          <div className="grid grid-cols-2 gap-2">
            {[['Tout remplir', () => Array(9).fill(brush)], ['Cube de départ', () => profile.default_avatar]].map(([label, next]) => (
              <button
                key={label}
                type="button"
                onClick={() => setCube(next())}
                className="min-h-11 rounded-xl border-[3px] border-black bg-white font-body text-sm font-bold hover:bg-cubdle-yellow/20"
              >
                {label}
              </button>
            ))}
          </div>
        ) : (
          <Choice
            value={banner.pattern}
            options={PATTERNS.map((p) => ({ value: p.key, label: p.name }))}
            onChange={(pattern) => setBanner({ ...banner, pattern })}
          />
        )}
      </section>

      <Separator />
      <Section title="Badges affichés" right={<b>{picked.length}/{MAX_DISPLAYED_BADGES}</b>}>
        {profile.owned_badges.length > 0 ? (
          <>
            <div className="grid grid-cols-4 gap-2">
              {profile.owned_badges.map((b) => {
                const rank = picked.indexOf(b.key) + 1;
                return (
                  <button
                    key={b.key}
                    type="button"
                    onClick={() => toggleBadge(b.key)}
                    aria-pressed={rank > 0}
                    title={labelOf(b)}
                    className={`relative flex h-24 flex-col items-center justify-center gap-1.5 rounded-xl border-[3px] border-black ${rank ? 'bg-cubdle-yellow' : 'bg-white'}`}
                  >
                    {rank > 0 && (
                      <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black font-title text-xs font-extrabold text-white">{rank}</span>
                    )}
                    <BadgeIcon badge={b} className="h-11 w-11" />
                    <span className="line-clamp-2 px-0.5 text-center font-body text-xs font-bold leading-tight">{shortLabelOf(b)}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-3 font-body text-[0.8125rem] leading-snug" aria-live="polite">
              {full
                ? <b>Trois badges au maximum : retire-en un pour en choisir un autre.</b>
                : 'Trois badges au maximum, dans l\'ordre où tu les choisis.'}
              {' '}Le badge 1 est aussi affiché devant ton pseudo dans les classements ; si tu portes la couronne de la semaine, elle prend sa place.
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 font-body text-[0.8125rem]">
              Dans les classements :
              <PlayerBadges badges={badges.slice(0, 1)} crowned={profile.crowned} className="h-6 w-6" interactive={false} />
              <b className="text-[0.9375rem]">{profile.pseudo}</b>
            </div>
          </>
        ) : (
          <p className="font-body text-sm text-black/60">Pas encore de badge : touche ceux de ton profil pour savoir comment les gagner.</p>
        )}
      </Section>

      <div className="px-4 pb-4">
        {error && <p className="mb-2 font-body text-sm font-bold text-red-600">{error}</p>}
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="min-h-[3.25rem] w-full rounded-2xl border-4 border-black bg-cubdle-yellow font-title text-lg font-extrabold hover:opacity-90 disabled:opacity-50"
        >
          {saving ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </div>

      {decree && <RoyalDecree onClose={() => setDecree(false)} />}
    </>
  );
}
