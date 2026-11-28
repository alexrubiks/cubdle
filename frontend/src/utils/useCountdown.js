import { useEffect, useRef, useState } from 'react';

/** Chrono mm:ss jusqu'à `target` (date ISO) ; `onDone` est appelé une fois à l'échéance. */
export function useCountdown(target, onDone) {
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(null);

  useEffect(() => {
    if (!target) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [target]);

  const ms = target ? new Date(target).getTime() - now : null;
  const reached = ms !== null && ms <= 0;

  // une seule fois par échéance : le parent recharge l'état (nouveau jeton)
  useEffect(() => {
    if (reached && fired.current !== target) {
      fired.current = target;
      onDone?.();
    }
  }, [reached, target, onDone]);

  if (ms === null) return null;
  const left = Math.max(0, ms);
  const m = String(Math.floor(left / 60000)).padStart(2, '0');
  const sec = String(Math.floor((left % 60000) / 1000)).padStart(2, '0');
  return `${m}:${sec}`;
}

