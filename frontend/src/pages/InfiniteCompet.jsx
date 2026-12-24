import { API_URLS } from '../utils';
import EndlessGridGame, { EndlessNameCell } from '../components/endless/EndlessGridGame';
import { competColumns } from '../components/games/competColumns';

const CONFIG = {
  game: 'compet',
  answerKey: 'competition_id',
  columns: (day) => competColumns(day).map((col) =>
    col.key === 'nom' ? { ...col, renderCell: (guess) => <EndlessNameCell guess={guess} width="w-[12.5rem]" /> } : col
  ),
  search: {
    url: (query, exclude) => `${API_URLS.competitions}search/?q=${query}&exclude_ids=${exclude}`,
    id: (c) => c.id,
    name: (c) => c.name,
    placeholder: 'Ex : Championnat de France…',
  },
  labels: {
    answer: 'Partie terminée ! La compétition à trouver était :',
    found: 'Compétitions trouvées',
    link: (a) => `https://www.worldcubeassociation.org/competitions/${a.wca_id}`,
  },
  howTo: 'infini_compet',
  login: (
    <>
      Enchaîne les compétitions à deviner sans t'arrêter : chaque compétition trouvée te sert de point de
      départ pour la suivante, et elles sont de plus en plus dures. Tu as <strong>10 vies</strong>… jusqu'où iras-tu ?
    </>
  ),
};

/** Mode infini « Compétition ». */
export default function InfiniteCompet() {
  return <EndlessGridGame config={CONFIG} />;
}
