import { useState } from 'react';

/** A choice remembered in this browser. It still works for the current visit when storage is unavailable. */
export function useStoredPreference<Option extends string>(key: string, options: readonly Option[], fallback: Option) {
  const [value, setValue] = useState(() => {
    try {
      return options.find(option => option === localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  });

  function store(next: Option) {
    setValue(next);
    try {
      localStorage.setItem(key, next);
    } catch {
      // The choice applies until the page is reloaded.
    }
  }

  return [value, store] as const;
}

/** Whether amounts are hidden, and a function that switches it. */
export function useAmountsHidden() {
  const [value, store] = useStoredPreference('atoll-hide-amounts', ['true', 'false'], 'true');
  const hidden = value === 'true';
  return [hidden, () => store(hidden ? 'false' : 'true')] as const;
}
