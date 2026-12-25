import Modal from '../ui/Modal';
import LaurelBadge from './LaurelBadge';
import PlayerCube from './PlayerCube';
import { useProfileAnnouncement } from '../../utils/announcements';
import { useUser } from '../../utils/userContext';

/** Annonce du profil et des nouveaux badges, sur l'accueil : une fois par joueur connecté. */
export default function ProfileNews() {
  const { user, openProfile } = useUser();
  const { visible, close } = useProfileAnnouncement();
  if (!visible || !user?.avatar) return null;

  return (
    <Modal title="Ton profil est là !" onClose={close}>
      <div className="flex items-center gap-4">
        <PlayerCube cube={user.avatar} size="4.5rem" />
        <p className="min-w-0 flex-1">
          Peins <strong>ton cube</strong>, choisis ta bannière et retrouve tes stats, tes victoires et tes badges.
        </p>
      </div>
      <p className="mt-4">
        Touche un joueur dans les <strong>classements</strong> pour voir son profil.
      </p>
      <div className="mt-4 rounded-xl border-[3px] border-black bg-white px-3 py-3">
        <div className="flex justify-center gap-4" aria-hidden="true">
          {['bronze', 'silver', 'gold'].map((tier) => <LaurelBadge key={tier} game="cubeur" tier={tier} className="h-14 w-14" />)}
        </div>
        <p className="mt-2.5 text-center">
          Les badges du <strong>mode infini</strong> changent de look, et se gagnent dès que tu <strong>atteins</strong> le niveau.
          Affiche tes deux préférés devant ton pseudo.
        </p>
      </div>
      <button
        type="button"
        onClick={() => { close(); openProfile(user.user_id); }}
        className="mt-4 min-h-12 w-full rounded-xl border-4 border-black bg-cubdle-yellow font-title text-base font-extrabold text-black transition-transform hover:scale-105 active:scale-95"
      >
        Voir mon profil
      </button>
    </Modal>
  );
}
