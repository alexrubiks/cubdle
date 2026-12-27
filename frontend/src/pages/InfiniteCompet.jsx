import EndlessGridGame from '../components/endless/EndlessGridGame';
import { ENDLESS_CONFIGS } from '../components/endless/configs';

/** Mode infini « Compétition ». */
export default function InfiniteCompet() {
  return <EndlessGridGame config={ENDLESS_CONFIGS.compet} />;
}
