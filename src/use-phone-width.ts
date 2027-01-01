import { useSyncExternalStore } from 'react';

// The same width as Tailwind's max-md.
const query = window.matchMedia('(width < 48rem)');

function subscribe(onChange: () => void) {
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/** Whether the window is as narrow as a phone. */
export const usePhoneWidth = () => useSyncExternalStore(subscribe, () => query.matches);
