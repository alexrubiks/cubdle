import EndlessQuizGame from '../components/endless/EndlessQuizGame';
import { ENDLESS_CONFIGS } from '../components/endless/configs';

/** Mode infini « Podium ». */
export default function InfinitePodium() {
  return <EndlessQuizGame config={ENDLESS_CONFIGS.podium} />;
}
