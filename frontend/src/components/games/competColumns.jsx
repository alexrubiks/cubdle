import { ListCell, PeriodCell, RubikCell, NameCell } from '../ui/RubikCell';
import { getDirection, eventsShown, EVENT_LABEL } from '../../utils';
import { getSkips } from '../../utils/localProgress';
import { interleaveSkips, skippedTotal } from '../../utils/skips';
import { HeaderCell } from '../ui/HeaderCell';
import { EventHeaderCell } from '../ui/EventHeaderCell';

const STATUS_COLOR = {
  'correct': 'tile-correct',
  'near':    'tile-near',
  'partial': 'tile-partial',
  'wrong':   'tile-wrong',
};

const TILE_EMOJI = {
  'correct': '🟩',
  'near':    '🟨',
  'partial': '🟧',
  'wrong':   '🟥',
};

const separator = (key) => ({
  key,
  width: '2px',
  header: null,
  renderCell: () => null,
});

const eventColumns = (day) => eventsShown('compet', day).map(slug => ({
  key: `event-${slug}`,
  width: '3rem',
  header: <EventHeaderCell slug={slug} label={EVENT_LABEL[slug]} />,
  renderCell: (guess) => {
    const { value, status } = guess.comparison.events[slug] ?? {};

    if (value === undefined || !value) return <RubikCell color="tile-none" />;
    if (status) return <RubikCell color="tile-correct" />;
    return <RubikCell color="tile-wrong" />;
  },
}));

export function buildShareTextCompet(guesses) {
  const allLines = [...guesses].reverse().map(guess => {
    const c = guess.comparison;

    const cells = [
      c.month.status,
      c.year.status,
      c.participant_count.status,
      c.organizers.status,
      c.delegates.status,
    ].map(status => TILE_EMOJI[status] ?? '⬜').join('');

    return `${cells}`;
  });

  // « Passer à l'indice » : une ligne de ⬛ à l'endroit de chaque passage
  const skips = getSkips('compet');
  const skipped = skippedTotal(skips);
  const withSkips = interleaveSkips(allLines, skips, () => '⬛'.repeat(5));
  const total = guesses.length + skipped;

  const MAX = 5;
  const lines = withSkips.length <= MAX + 1
    ? withSkips
    : [...withSkips.slice(0, MAX), '...', withSkips[withSkips.length - 1]];

  return [
    '🎯 Cubdle — Devine la Compétition 🏆',
    `Trouvé en ${total} essai${total > 1 ? 's' : ''}${skipped ? ` (dont ${skipped} passé${skipped > 1 ? 's' : ''})` : ''} !`,
    '',
    ...lines,
    '',
    'https://cubdle.fr',
  ].join('\n');
}

/** Colonnes de « Devine la compétition » pour le défi du jour `day` (YYYY-MM-DD). */
export const competColumns = (day) => [
  {
    key: 'nom',
    width: '12.5rem',
    header: <HeaderCell icon="🏆" label="Compétition" />,
    renderCell: (guess) => <NameCell width='12.5rem'>{guess.name}</NameCell>,
  },
  separator('sep-nom'),
  {
    key: 'mois',
    width: '5rem',
    header: <HeaderCell icon="📅" label="Mois" />,
    renderCell: (guess) => {
      const { display_value, direction, status } = guess.comparison.month;
      return (
        <PeriodCell
          color={STATUS_COLOR[status] ?? 'tile-wrong'}
          direction={direction}
          width={'5rem'}
        >
          {display_value}
        </PeriodCell>
      );
    },
  },
  {
    key: 'annee',
    width: '3rem',
    header: <HeaderCell icon="📅" label="Année" />,
    renderCell: (guess) => {
      const { value, direction, status } = guess.comparison.year;
      return (
        <PeriodCell
          color={STATUS_COLOR[status] ?? 'tile-wrong'}
          direction={direction}
        >
          {value}
        </PeriodCell>
      );
    },
  },
  
  separator('sep-participants'),
  {
    key: 'participants',
    width: '3rem',
    header: <HeaderCell icon="#" label="Competiteurs" />,
    renderCell: (guess) => {
      const { value, target, status} = guess.comparison.participant_count;
      const known = value > 0;  // pas encore connu : null (ou -1 dans une ancienne partie)
      return (
        <RubikCell
          color={STATUS_COLOR[status] ?? 'tile-wrong'}
          direction={known ? getDirection(value, target) : null}
        >
          {known ? value : '?'}
        </RubikCell>
      );
    },
  },
  separator('sep-events'),
  ...eventColumns(day),
  separator('sep-orga'),
  {
    key: 'organisateurs',
    width: '3rem',
    header: <HeaderCell icon="🎙️" label="Orgas" />,
    renderCell: (guess, id, openedCell, setOpenedCell) => {
      const { status, value } = guess.comparison.organizers;

      return (
        <ListCell
          id={id}
          color={STATUS_COLOR[status] ?? 'tile-wrong'}
          value={value}
          open={openedCell === id}
          onOpen={() => setOpenedCell(id)}
          onClose={() => setOpenedCell(null)}
        >
          {value?.length ?? 0}
        </ListCell>
      );
    },
  },
  {
    key: 'delegues',
    width: '3rem',
    header: <HeaderCell icon="🏅" label="Délégués" />,
    renderCell: (guess, id, openedCell, setOpenedCell) => {
      const { status, value } = guess.comparison.delegates;
      return (
        <ListCell
          id={id}
          color={STATUS_COLOR[status] ?? 'tile-wrong'}
          value={value}
          open={openedCell === id}
          onOpen={() => setOpenedCell(id)}
          onClose={() => setOpenedCell(null)}
        >
          {value?.length ?? 0}
        </ListCell>
      );
    },
  },
];
