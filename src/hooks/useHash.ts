import { useEffect, useState } from 'react';

export const useHash = () => {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const f = () => setHash(window.location.hash);
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return hash.replace(/^#\/?/, '');
};

export const nav = (path: string) => {
  window.location.hash = path.startsWith('/') ? path : `/${path}`;
};
