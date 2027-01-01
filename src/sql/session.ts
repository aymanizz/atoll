import { useEffect, useMemo, useState } from 'react';
import type { Transaction } from '../../shared/snapshot.ts';
import { createSqlQueue, type QueryResult, type SqlRequest } from './queue.ts';

/** The engine shared by the SQL page and every widget. */
export const sqlQueue = createSqlQueue(async () => (await import('./engine.ts')).createSqlSession());

const maxKept = 60;
/** Results kept in memory for as long as the transactions they came from. */
const kept = new WeakMap<Transaction[], Map<string, QueryResult>>();
const resultKey = ({ sql, accounts, values }: SqlRequest) => JSON.stringify([sql, accounts, values]);

async function runKept(request: SqlRequest, signal: AbortSignal) {
  const results = kept.get(request.transactions) ?? new Map<string, QueryResult>();
  kept.set(request.transactions, results);
  const key = resultKey(request);
  const known = results.get(key);
  if (known) return known;
  const result = await sqlQueue.run(request, signal);
  results.set(key, result);
  if (results.size > maxKept) results.delete(results.keys().next().value!);
  return result;
}

interface Answer {
  /** What was asked, to tell an old answer from a current one. */
  key: string;
  results: QueryResult[] | null;
  error: string;
}

/**
 * The results of several queries, in order. The last ones stay while new ones load. Another attempt runs those that
 * failed again.
 */
export function useSqlResults(requests: SqlRequest[], attempt = 0) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const transactions = requests[0]?.transactions;
  const key = [attempt, ...requests.map(resultKey)].join('\n');
  // biome-ignore lint/correctness/useExhaustiveDependencies: The key says everything that the requests do.
  const stable = useMemo(() => requests, [key, transactions]);

  useEffect(() => {
    const abort = new AbortController();
    Promise.all(stable.map(request => runKept(request, abort.signal))).then(
      results => !abort.signal.aborted && setAnswer({ key, results, error: '' }),
      (failure: Error) =>
        !abort.signal.aborted && setAnswer({ key, results: null, error: failure.message || 'The query failed.' }),
    );
    return () => abort.abort();
  }, [stable, key]);

  return {
    results: answer?.results ?? null,
    error: answer?.key === key ? answer.error : '',
    loading: answer?.key !== key,
  };
}
