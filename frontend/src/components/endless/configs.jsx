import { API_URLS } from '../../utils';
import EndlessNameCell from './EndlessNameCell';
import { cubeurColumns } from '../games/cubeurColumns';
import { competColumns } from '../games/competColumns';
import { RecordInfos, RecordLine } from '../games/NRRecord';
import { NRBoard, PodiumBoard } from './QuizBoards';
import { PodiumInfos, PodiumLine, PodiumNames } from '../games/PodiumTable';

/*
 * Ce qui change d'un jeu à l'autre dans le mode infini, seul (pages/Infinite*.jsx) ou en ligne.
 * Jeux à grille : cf. EndlessGridGame ; jeux « question » : cf. EndlessQuizGame.
 */

const CUBEUR = {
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

const COMPET = {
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

const PODIUM = {
  game: 'podium',
  answer: (c) => ({ cubeur_id: c.id }),
  search: {
    url: (query, exclude) => `${API_URLS.cubeurs}search/?q=${query}&exclude_ids=${exclude}&active_only=false`,
    id: (c) => c.id,
    name: (c) => `${c.first_name} ${c.last_name}`,
    placeholder: 'Qui était sur le podium ?',
  },
  labels: {
    answer: 'Partie terminée ! Le podium à trouver était :',
    found: 'Podiums trouvés',
    details: (a) => <PodiumNames podium={a.podium} />,
    attempts: (n) => `${n} erreur${n > 1 ? 's' : ''}`,
    link: (a) => `https://www.worldcubeassociation.org/competitions/${a.wca_id}/results/all?event=${a.event_id}`,
  },
  howTo: 'infini_podium',
  login: (
    <>
      Enchaîne les podiums de championnats de France, des plus récents aux plus anciens. Tu as{' '}
      <strong>10 vies</strong>… jusqu'où iras-tu ?
    </>
  ),
  Question: ({ question }) => (
    <PodiumInfos eventSlug={question.event_id} eventName={question.event_name} competitionName={question.competition_name} />
  ),
  Board: PodiumBoard,
  PastLevel: ({ level }) => <PodiumLine level={level} />,
};

const NR = {
  game: 'nr',
  answer: (p) => ({ wca_id: p.wca_id }),
  search: {
    url: (query, exclude) => `${API_URLS.nrSearch}?q=${query}&exclude_ids=${exclude}`,
    id: (p) => p.wca_id,
    name: (p) => p.name,
    placeholder: 'Qui a établi ce record ?',
  },
  labels: {
    answer: 'Partie terminée ! Ce record était celui de :',
    found: 'Records trouvés',
    link: (a) => `https://www.worldcubeassociation.org/persons/${a.wca_id}`,
  },
  howTo: 'infini_nr',
  login: (
    <>
      Enchaîne les records de France à deviner, des plus récents aux plus anciens. Tu as <strong>5 vies</strong>…
      jusqu'où iras-tu ?
    </>
  ),
  Question: ({ question }) => <RecordInfos nr={question} />,
  Board: NRBoard,
  PastLevel: ({ level }) => (
    <RecordLine nr={level.question} name={level.answer.name} attempts={level.attempts} />
  ),
};

export const ENDLESS_CONFIGS = { cubeur: CUBEUR, compet: COMPET, podium: PODIUM, nr: NR };

/** Corps de la requête pour proposer `item`. */
export const answerOf = (config, item) => (config.answerKey ? { [config.answerKey]: item.id } : config.answer(item));
