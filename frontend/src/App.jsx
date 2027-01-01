import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useState, useEffect, useMemo } from 'react';
import { UserContext } from './utils/userContext';
import { useVersionCheck } from './utils/useVersionCheck';
import { decodeJWT } from './components/auth/jwt';
import Home from './pages/Home';
import GuessCubeur from './pages/GuessCubeur';
import GuessPodium from './pages/GuessPodium';
import GuessRanking from './pages/GuessRanking';
import GuessLocation from './pages/GuessLocation';
import GuessCompet from './pages/GuessCompet';
import SideBlocks from './components/ui/SideBlocks';
import Privacy from './pages/Privacy';
import Legal from './pages/Legal';
import Footer from './components/ui/Footer';
import AboutModal from './components/ui/AboutModal';
import NewBadges from './components/badges/NewBadges';
import ProfileModal from './components/profile/ProfileModal';
import AuthCallback from './components/auth/AuthCallback';
import AuthStatus from './components/ui/AuthStatus';
import StreakBadge from './components/ui/StreakBadge';
import { API_URLS } from './utils';
import { disableNotifications } from './utils/notifications';
import { resetProgress, syncProgress } from "./utils/localProgress";
import { getParisToday, useParisToday } from './utils/dates';
import Admin from './pages/Admin';
import InfiniteCubeur from './pages/InfiniteCubeur';
import InfiniteCompet from './pages/InfiniteCompet';
import InfinitePodium from './pages/InfinitePodium';
import InfiniteNR from './pages/InfiniteNR';
import Online from './pages/Online';
import OnlineRoom from './pages/OnlineRoom';
import Comp from './pages/Comp';
import News from './pages/News';
import NewsButton from './components/news/NewsButton';
import OnlineLogin from './components/online/OnlineLogin';
import GameRoute from './components/GameRoute';
import GuessNR from './pages/GuessNR';
import Archives from './pages/Archives';
import ArchiveGame from './components/ArchiveGame';
import NotFound from './pages/NotFound';
import { isLaunched } from './utils/dates';
import { useOnlineLaunched } from './utils/online';


export default function App() {
  const [showAbout, setShowAbout] = useState(false);
  // Modale de profil ouverte : { userId (null : pas connecté), view }
  const [profile, setProfile] = useState(null);
  const [profileVersion, setProfileVersion] = useState(0);

  const [user, setUser] = useState(null);

  // Fusion : la réponse de update-pseudo ne contient pas tout (/auth/me : admin, guess de base...)
  const handleUpdatePseudo = (updatedUser) => {
    setUser((u) => ({ ...u, ...updatedUser }));
  };

  const today = useParisToday();
  // Jeu en ligne : ouvert à tous à la date prévue, aux admins et bêta-testeurs avant
  const onlineLaunched = useOnlineLaunched(today);
  const online = onlineLaunched || Boolean(user?.is_admin || user?.early_access);

  const userContext = useMemo(() => ({
    user,
    openSettings: () => setProfile({ userId: user?.user_id ?? null, view: 'settings' }),
    openProfile: (userId) => userId && setProfile({ userId, view: 'profile' }),
    profileVersion,
    online,
    onlineLaunched,
    setSeenNews: (seen) => setUser((u) => (u ? { ...u, seen_announcements: seen } : u)),
    setBaseGuesses: (baseGuesses) => setUser((u) => (u ? { ...u, base_guesses: baseGuesses } : u)),
  }), [user, profileVersion, online, onlineLaunched]);
  const openMyProfile = () => setProfile({ userId: user?.user_id ?? null, view: 'profile' });

  useVersionCheck();
  const location = useLocation();

  // Titre de l'onglet selon la page (l'accueil garde celui d'index.html, utilisé par Google)
  useEffect(() => {
    const path = location.pathname;
    const TITLES = {
      '/': 'Cubdle — Le jeu quotidien du speedcubing français',
      '/cubeur': 'Devine le cubeur · Cubdle',
      '/competition': 'Devine la compétition · Cubdle',
      '/ranking': 'Devine le classement · Cubdle',
      '/podium': 'Devine le podium · Cubdle',
      '/nr': 'Devine le NR · Cubdle',
      '/location': 'Devine la localisation · Cubdle',
      '/archives': 'Anciens défis · Cubdle',
      '/infini': 'Mode infini · Cubdle',
      '/infini/competition': 'Mode infini Compétition · Cubdle',
      '/infini/podium': 'Mode infini Podium · Cubdle',
      '/infini/nr': 'Mode infini NR · Cubdle',
      '/online': 'Jeu en ligne · Cubdle',
      '/nouveautes': 'Nouveautés · Cubdle',
      '/privacy': 'Politique de confidentialité · Cubdle',
      '/legal': 'Mentions légales · Cubdle',
    };
    document.title = TITLES[path] ?? (path.startsWith('/archives/') ? 'Anciens défis · Cubdle' : path.startsWith('/compet/') ? 'Ta compétition · Cubdle' : path.startsWith('/online/') ? 'Jeu en ligne · Cubdle' : 'Cubdle');
  }, [location.pathname]);

  useEffect(() => {
    // Mock dev : simule un utilisateur connecté sans passer par le flow OAuth
    if (import.meta.env.VITE_MOCK_USER === "true") {
      setUser({
        wca_id: "2022TREM02",
        pseudo: "Alexis Tremellat",
      });
      return;
    }

    const token = localStorage.getItem("access_token");
    if (!token) return;

    const decoded = decodeJWT(token);
    if (decoded) {
      setUser({ user_id: decoded.user_id, wca_id: decoded.wca_id, pseudo: decoded.pseudo });
    }

    fetch(API_URLS.authMe, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        // 401 : token expiré, invalide ou compte supprimé → déconnexion
        if (res.status === 401) {
          localStorage.removeItem("access_token");
          setUser(null);
          return;
        }
        if (!res.ok) throw new Error(`/auth/me : ${res.status}`);
        setUser(await res.json());
        await syncProgress(getParisToday());
      })
      .catch((err) => {
        // Réseau coupé ou serveur indisponible (redéploiement…) : le joueur reste
        // connecté, avec les infos lues dans le token
        console.warn("Compte non chargé, on garde la connexion", err);
      });
  }, []);

  const loginWCA = () => {
    window.location.href = API_URLS.authWcaLogin;
  };

  const logoutWCA = async () => {
    // Avant d'effacer le token : cet appareil ne doit plus recevoir les notifications du compte
    // (3 s au plus, pour que la déconnexion marche même sans réseau)
    await Promise.race([
      disableNotifications().catch(() => {}),
      new Promise((resolve) => { setTimeout(resolve, 3000); }),
    ]);
    localStorage.removeItem("access_token");
    resetProgress();
    setUser(null);
    window.location.reload();
  };

  useEffect(() => {
    const modalOpen = showAbout || profile !== null;

    document.body.style.overflow = modalOpen ? "hidden" : "";

    return () => {
      document.body.style.overflow = "";
    };
  }, [showAbout, profile]);

  // Mode infini : ouvert à tous au lancement, aux admins avant (accès anticipé).
  // Avant le lancement, on attend /auth/me (qui dit si on est admin) avant de rediriger.
  const meLoaded = Boolean(user && 'is_supporter' in user);
  const waitingForMe = Boolean(localStorage.getItem('access_token')) && !meLoaded;
  const infiniteRoute = (page) => (isLaunched(today) || user?.is_admin || user?.early_access
    ? page
    : waitingForMe ? null : <Navigate to="/" replace />);

  // Jeu en ligne : réservé aux joueurs connectés (le serveur refuse aussi les autres)
  const onlineRoute = (page) => {
    if (online) return localStorage.getItem('access_token') ? page : <OnlineLogin />;
    return waitingForMe ? null : <Navigate to="/" replace />;
  };

  return (
    <UserContext.Provider value={userContext}>
    <div className="relative flex flex-col min-h-screen bg-cubdle-background">

      <SideBlocks position="left" />
      <SideBlocks position="right" />

      <div className="flex-1 relative z-30">
        <div className="account-row w-full flex items-center justify-between gap-3 px-4 pt-4 z-50">
          {/* 🔥 Série : en haut à gauche de l'accueil (maj de décembre) */}
          <div className="flex shrink-0 items-center gap-3">
            {location.pathname === '/' && isLaunched(today) && <StreakBadge key={today} />}
            {location.pathname === '/' && online && <NewsButton />}
          </div>
          <AuthStatus user={user} onAccount={openMyProfile} />
        </div>
        <Routes>
          <Route path="/" element={<Home />} />

          {/* key={today} : au passage de minuit, la page est remontée sur le nouveau défi */}
          <Route path="/cubeur" element={<GameRoute key={today} date={today}><GuessCubeur /></GameRoute>} />
          <Route path="/competition" element={<GameRoute key={today} date={today}><GuessCompet /></GameRoute>} />
          <Route path="/ranking" element={<GameRoute key={today} date={today}><GuessRanking /></GameRoute>} />
          <Route path="/podium" element={<GameRoute key={today} date={today}><GuessPodium /></GameRoute>} />
          <Route path="/location" element={<GameRoute key={today} date={today}><GuessLocation /></GameRoute>} />
          <Route path="/archives" element={isLaunched(today) ? <Archives /> : <Navigate to="/" replace />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/infini" element={infiniteRoute(<InfiniteCubeur />)} />
          <Route path="/infini/competition" element={infiniteRoute(<InfiniteCompet />)} />
          <Route path="/infini/podium" element={infiniteRoute(<InfinitePodium />)} />
          <Route path="/infini/nr" element={infiniteRoute(<InfiniteNR />)} />
          <Route path="/nouveautes" element={online ? <News /> : waitingForMe ? null : <Navigate to="/" replace />} />
          <Route path="/online" element={onlineRoute(<Online />)} />
          <Route path="/online/:mode" element={onlineRoute(<Online />)} />
          <Route path="/online/salon/:code" element={onlineRoute(<OnlineRoom key={location.pathname} />)} />
          <Route path="/compet/:id" element={<Comp key={location.pathname} />} />
          <Route path="/archives/:date/:game" element={<ArchiveGame />} />
          <Route
            path="/nr"
            element={isLaunched(today) ? <GameRoute key={today} date={today}><GuessNR /></GameRoute> : <Navigate to="/" replace />}
          />

          <Route path="/privacy" element={<Privacy />} />
          <Route path="/legal" element={<Legal />} />

          <Route path="/auth/callback" element={<AuthCallback />} />

          <Route path="*" element={<NotFound />} />
        </Routes>
      </div>

      <Footer
        avatar={user?.avatar}
        onAbout={() => setShowAbout(true)}
        onAccount={openMyProfile}
      />

      {showAbout && (
        <AboutModal
          onClose={() => setShowAbout(false)}
        />
      )}

      <NewBadges user={user} />

      {profile && (
        <ProfileModal
          key={profile.userId}
          userId={profile.userId}
          initialView={profile.view}
          onClose={() => setProfile(null)}
          onProfileSaved={({ avatar }) => {
            setUser((u) => ({ ...u, avatar }));
            setProfileVersion((v) => v + 1);
          }}
          user={user}
          onLogin={loginWCA}
          onLogout={logoutWCA}
          onUpdatePseudo={handleUpdatePseudo}
        />
      )}
    </div>
    </UserContext.Provider>
  );
}