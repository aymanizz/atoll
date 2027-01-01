import { useEffect, useRef, useState } from 'react';
import { productName } from '../shared/brand.ts';
import { initialNavigation, navigationUrl, readNavigation, type NavigationState } from './navigation.ts';

/** Names the browser tab. Null leaves it to another part of the page. */
export function usePageTitle(title: string | null) {
  useEffect(() => {
    if (title) document.title = `${title} - ${productName}`;
  }, [title]);
}

/** Keeps the page and its filters in the address, so Back, Forward, reloading and bookmarks restore them. */
export function useNavigation(latest: string) {
  const [state, setState] = useState(() => readNavigation(initialNavigation, window.location, latest));
  const current = useRef(state);

  useEffect(() => {
    const restore = () => {
      current.current = readNavigation(current.current, window.location, latest);
      setState(current.current);
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [latest]);

  /** Adds a history entry when the address changes, or updates the current one. */
  function navigate(change: (previous: NavigationState) => NavigationState, replace = false) {
    const next = change(current.current);
    const url = navigationUrl(next);
    if (url !== navigationUrl(current.current)) {
      if (replace) window.history.replaceState(null, '', url);
      else window.history.pushState(null, '', url);
    }
    current.current = next;
    setState(next);
  }

  return [state, navigate] as const;
}
