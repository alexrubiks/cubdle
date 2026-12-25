import Modal from '../ui/Modal';
import { badgeImage } from '../../utils/badges';
import { useBadgesAnnouncement } from '../../utils/announcements';
import { useUser } from '../../utils/userContext';

const PREVIEW = [['streak', 3], ['perfects', 4], ['ninja', 1], ['2027-01', 1]];

/** Annonce des badges de collection, sur l'accueil : une fois par joueur connecté. */
export default function BadgesNews() {
  const { user, openProfile } = useUser();
  const { visible, close } = useBadgesAnnouncement();
  if (!visible || !user?.badges) return null;

  const count = Object.keys(user.badges).length;
  return (
    <Modal title="Des badges à collectionner !" onClose={close}>
      <div className="flex justify-center gap-4 rounded-xl border-[3px] border-black bg-white px-3 py-3" aria-hidden="true">
        {PREVIEW.map(([key, tier]) => <img key={key} src={badgeImage(key, tier)} alt="" className="h-14 w-14" />)}
      </div>
      <p className="mt-4">
        Streak, perfects, exploits… et pour 2027, <strong>un badge par mois</strong> si tu finis tous les jeux chaque jour,
        plus des badges à gagner <strong>certains jours</strong> de l'année.
      </p>
      <p className="mt-3">
        {count > 0 && <>Tu en as <strong>déjà {count}</strong> grâce à tes parties passées ! </>}
        Touche un badge dans ton profil pour savoir comment l'obtenir. Un seul reste secret…
      </p>
      <button
        type="button"
        onClick={() => { close(); openProfile(user.user_id); }}
        className="mt-4 min-h-12 w-full rounded-xl border-4 border-black bg-cubdle-yellow font-title text-base font-extrabold text-black transition-transform hover:scale-105 active:scale-95"
      >
        Voir mes badges
      </button>
    </Modal>
  );
}
