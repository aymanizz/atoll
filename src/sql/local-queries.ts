import { isQueryRule, maxQueries, type Settings } from '../../shared/settings.ts';

type Queries = Settings['queries'];

/** Where queries were saved before they joined the other settings. */
const storageKey = 'atoll-sql-queries';
/** Letters to send at once. The Worker refuses a request over 500,000. */
const batchSize = 200_000;

/** The queries still saved only in this browser, by ID. */
export function readLocalQueries(storage: Pick<Storage, 'getItem'>): Queries {
  try {
    const saved: unknown = JSON.parse(storage.getItem(storageKey) ?? '[]');
    if (!Array.isArray(saved)) return {};
    const queries = saved.flatMap(query => {
      const rule = { name: query?.name, sql: query?.sql };
      return typeof query?.id === 'string' && isQueryRule(rule) ? [[query.id, rule] as const] : [];
    });
    return Object.fromEntries(queries);
  } catch {
    return {};
  }
}

/** Forgets the local copy of queries that the Worker has. */
export function dropLocalQueries(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, saved: Queries) {
  try {
    const local: unknown = JSON.parse(storage.getItem(storageKey) ?? '[]');
    if (!Array.isArray(local)) return;
    const left = local.filter(query => !(typeof query?.id === 'string' && Object.hasOwn(saved, query.id)));
    if (left.length === 0) storage.removeItem(storageKey);
    else if (left.length < local.length) storage.setItem(storageKey, JSON.stringify(left));
  } catch {
    // The copy does no harm, because its ID is the same.
  }
}

/** Adds as many local queries as fit in one request and in the settings. Null when there is nothing to add. */
export function withLocalQueries(queries: Queries, local: Queries, fits: (next: Queries) => boolean): Queries | null {
  let next = queries;
  let size = 0;
  for (const [id, rule] of Object.entries(local)) {
    if (Object.hasOwn(queries, id)) continue;
    size += JSON.stringify(rule).length;
    const more = { ...next, [id]: rule };
    if (size > batchSize || Object.keys(more).length > maxQueries || !fits(more)) break;
    next = more;
  }
  return next === queries ? null : next;
}
