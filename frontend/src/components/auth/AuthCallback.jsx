import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { syncProgress } from "../../utils/localProgress";
import { getParisToday } from "../../utils/dates";
import { takeRememberedPage } from "../../utils/afterLogin";

export default function AuthCallback() {
  const navigate = useNavigate();

  useEffect(() => {
    async function handleCallback() {
      const params = new URLSearchParams(window.location.search);
      const token = params.get("token");

      if (token) {
        localStorage.setItem("access_token", token);
        // Envoie la partie jouée avant connexion + les scores en attente
        await syncProgress(getParisToday());
      }

      navigate(token ? takeRememberedPage() : "/", { replace: true });
    }

    handleCallback();
  }, [navigate]);

  return (
    <div className="min-h-screen flex items-center justify-center">
      <p className="text-white">
        Connexion à la WCA...
      </p>
    </div>
  );
}