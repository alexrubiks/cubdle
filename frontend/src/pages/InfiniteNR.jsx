import EndlessQuizGame from '../components/endless/EndlessQuizGame';
import { ENDLESS_CONFIGS } from '../components/endless/configs';

/** Mode infini « NR ». */
export default function InfiniteNR() {
  return <EndlessQuizGame config={ENDLESS_CONFIGS.nr} />;
}
