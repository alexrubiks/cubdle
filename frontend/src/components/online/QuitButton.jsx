import { useEffect, useState } from 'react';
import { BackButton } from './OnlineUI';

/** « Quitter la partie », confirmé par un deuxième appui. */
export default function QuitButton({ onQuit }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return undefined;
    const timer = setTimeout(() => setAsking(false), 3000);
    return () => clearTimeout(timer);
  }, [asking]);
  return <BackButton onClick={asking ? onQuit : () => setAsking(true)}>{asking ? 'Vraiment quitter ?' : 'Quitter la partie'}</BackButton>;
}
