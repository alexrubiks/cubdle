import EndlessGridGame from '../components/endless/EndlessGridGame';
import { ENDLESS_CONFIGS } from '../components/endless/configs';

/** Mode infini « Cubeur ». */
export default function InfiniteCubeur() {
  return <EndlessGridGame config={ENDLESS_CONFIGS.cubeur} />;
}
