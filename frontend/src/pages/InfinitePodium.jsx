import { API_URLS } from '../utils';
import EndlessQuizGame from '../components/endless/EndlessQuizGame';
import { PodiumInfos, PodiumLine, PodiumNames, PodiumTable } from '../components/games/PodiumTable';

function Board({ run, finished }) {
  const { question, rows } = finished
    ? { question: finished.question, rows: finished.rows }
    : { question: run.question, rows: run.guesses };
  const slots = question.positions.map((_, i) => rows.find((r) => r.slot === i) ?? null);
  return (
    <PodiumTable
      slots={slots}
      positions={question.positions}
      guesses={rows}
      eventSlug={question.event_id}
      hints={finished ? [] : run.hint ?? []}
      rankedBy={question.ranked_by}
    />
  );
}

const CONFIG = {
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
  Board,
  PastLevel: ({ level }) => <PodiumLine level={level} />,
};

/** Mode infini « Podium ». */
export default function InfinitePodium() {
  return <EndlessQuizGame config={CONFIG} />;
}
