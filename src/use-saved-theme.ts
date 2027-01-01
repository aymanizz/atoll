import { useEffect, useRef } from 'react';
import type { ThemeSettings } from '../shared/settings.ts';
import { changeTheme } from './theme.ts';

/** Long enough that dragging through colours is saved once. */
const pause = 400;

/** Applies the theme saved for every device. Returns a function that applies a change at once and saves it. */
export function useSavedTheme(saved: ThemeSettings, save: (theme: ThemeSettings) => void) {
  const unsent = useRef<ThemeSettings | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef({ saved, save });
  useEffect(() => {
    latest.current = { saved, save };
  });

  const content = JSON.stringify(saved);
  useEffect(() => {
    // A choice still being made here is newer.
    if (!unsent.current) changeTheme(JSON.parse(content));
  }, [content]);

  function send() {
    clearTimeout(timer.current);
    const changes = unsent.current;
    unsent.current = null;
    latest.current.save({ ...latest.current.saved, ...changes });
  }

  return (changes: ThemeSettings, wait = false) => {
    changeTheme(changes);
    unsent.current = { ...unsent.current, ...changes };
    clearTimeout(timer.current);
    if (wait) timer.current = setTimeout(send, pause);
    else send();
  };
}
