import { API_URLS } from '../utils';
import EndlessQuizGame from '../components/endless/EndlessQuizGame';
import { NRTable, RecordInfos, RecordLine } from '../components/games/NRRecord';

function Board({ run, finished }) {
  const right = finished?.answer ?? run.answer;  // niveau réussi, ou partie perdue
  const guesses = [...(right ? [{ ...right, correct: true }] : []), ...[...run.guesses].reverse()];
  return <NRTable guesses={guesses} hint={run.hint} />;
}

const CONFIG = {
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
  Board,
  PastLevel: ({ level }) => (
    <RecordLine nr={level.question} name={level.answer.name} attempts={level.attempts} />
  ),
};

/** Mode infini « NR ». */
export default function InfiniteNR() {
  return <EndlessQuizGame config={CONFIG} />;
}
