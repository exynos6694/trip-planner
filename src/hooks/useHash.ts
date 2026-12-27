import { useEffect, useState } from 'react';
import { goHash } from '../lib/backstack';

export const useHash = () => {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const f = () => setHash(window.location.hash);
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return hash.replace(/^#\/?/, '');
};

export const nav = (path: string) => goHash(`#${path.startsWith('/') ? path : `/${path}`}`);
