import { useSyncExternalStore } from 'react';

const subscribe = (query: string) => (cb: () => void) => {
  const m = window.matchMedia(query);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
};

export const useMedia = (query: string) =>
  useSyncExternalStore(subscribe(query), () => window.matchMedia(query).matches, () => false);

export const useIsDesktop = () => useMedia('(min-width: 1024px)');
