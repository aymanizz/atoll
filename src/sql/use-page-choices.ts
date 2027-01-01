import { useMemo, useState } from 'react';
import type { SqlFilter } from '../../shared/settings.ts';
import type { FilterChoices } from './filters.ts';
import { readChoices, storeChoices, withoutDefaults } from './stored-choices.ts';

const storedAs = (page: string) => `page:${page}`;

/** What is picked in the filters at the top of a page. This browser remembers it. */
export function usePageChoices(page: string | null) {
  const [changed, setChanged] = useState<Record<string, FilterChoices>>({});
  const stored = useMemo(() => {
    if (page === null) return {};
    try {
      return readChoices(window.localStorage, storedAs(page));
    } catch {
      return {};
    }
  }, [page]);
  const choices = page !== null && Object.hasOwn(changed, page) ? changed[page] : stored;
  function choose(filters: SqlFilter[], name: string, value: SqlFilter['value']) {
    if (page === null) return;
    const next = withoutDefaults(filters, { ...choices, [name]: value });
    setChanged({ ...changed, [page]: next });
    try {
      storeChoices(window.localStorage, storedAs(page), next);
    } catch {
      // The choice applies until the page is reloaded.
    }
  }
  return [choices, choose] as const;
}
