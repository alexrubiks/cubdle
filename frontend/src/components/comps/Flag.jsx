// En images : Windows n'affiche pas les drapeaux en emoji. Seuls ceux affichés sont téléchargés.
const FLAGS = import.meta.glob('/node_modules/country-flag-icons/3x2/*.svg', { eager: true, query: '?no-inline', import: 'default' });
const countryName = new Intl.DisplayNames('fr', { type: 'region' });

/** Drapeau d'un pays (code ISO à deux lettres). Rien s'il est inconnu (équipes « multi-pays » de la WCA). */
export default function Flag({ country }) {
  const src = FLAGS[`/node_modules/country-flag-icons/3x2/${country}.svg`];
  if (!src) return null;
  const name = countryName.of(country);
  return <img src={src} alt={name} title={name} className="h-4 w-6 shrink-0 rounded-[2px] border border-black/20" />;
}
