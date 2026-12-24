import { API_URLS } from '../utils';
import EndlessGridGame, { EndlessNameCell } from '../components/endless/EndlessGridGame';
import { cubeurColumns } from '../components/games/cubeurColumns';

const CONFIG = {
  game: 'cubeur',
  answerKey: 'cubeur_id',
  columns: (day) => cubeurColumns(day).map((col) =>
    col.key === 'nom' ? { ...col, renderCell: (guess) => <EndlessNameCell guess={guess} /> } : col
  ),
  search: {
    url: (query, exclude) => `${API_URLS.cubeurs}search/?q=${query}&exclude_ids=${exclude}`,
    id: (c) => c.id,
    name: (c) => `${c.first_name} ${c.last_name}`,
    placeholder: 'Ex : Jonathan Dammann…',
  },
  labels: {
    answer: 'Partie terminée ! Le cubeur à trouver était :',
    found: 'Cubeurs trouvés',
    link: (a) => `https://www.worldcubeassociation.org/persons/${a.wca_id}`,
  },
  howTo: 'infini',
  login: (
    <>
      Enchaîne les cubeurs à deviner sans t'arrêter : chaque cubeur trouvé te sert de point de départ
      pour le suivant, et ils sont de plus en plus durs. Tu as <strong>10 vies</strong>… jusqu'où iras-tu ?
    </>
  ),
};

/** Mode infini « Cubeur ». */
export default function InfiniteCubeur() {
  return <EndlessGridGame config={CONFIG} />;
}
