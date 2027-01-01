import type { Transaction } from '../../shared/snapshot.ts';
import type { SqlValues } from './filters.ts';

export interface ResultField {
  name: string;
  numeric: boolean;
  dateOnly: boolean;
  temporal: boolean;
}

export interface QueryResult {
  columns: ResultField[];
  rows: unknown[][];
  truncated: boolean;
}

export interface SqlRequest {
  sql: string;
  /** Every account that is not excluded. */
  transactions: Transaction[];
  /** IDs of the accounts in the transactions table. */
  accounts: string[];
  values: SqlValues;
}

/** One running engine. */
export interface SqlSession {
  /** Resolves when the engine has loaded. */
  ready(): Promise<unknown>;
  run(request: SqlRequest): Promise<QueryResult>;
  /** Ends the engine, and fails what it is doing with the reason. */
  dispose(reason?: unknown): void;
  readonly closed: boolean;
}

/**
 * Runs queries one at a time in an engine that they share, which starts when it is needed. A query that takes too long
 * ends the engine, so those after it get a new one.
 */
export function createSqlQueue(
  create: () => Promise<SqlSession>,
  { limit = 30_000, idle = 60_000 }: { limit?: number; idle?: number } = {},
) {
  let session: SqlSession | null = null;
  let last: Promise<unknown> = Promise.resolve();
  let waiting = 0;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  async function perform(request: SqlRequest, signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (!session || session.closed) session = await create();
    const current = session;
    await current.ready();
    signal?.throwIfAborted();
    // Starts here, so that a slow connection can still load the engine.
    const timer = setTimeout(() => current.dispose(new Error(`Query timed out after ${limit / 1000} seconds.`)), limit);
    try {
      return await current.run(request);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    /** Aborting drops a query that is still waiting. */
    async run(request: SqlRequest, signal?: AbortSignal): Promise<QueryResult> {
      waiting++;
      clearTimeout(idleTimer);
      const result = last.then(() => perform(request, signal));
      last = result.catch(() => {});
      try {
        return await result;
      } finally {
        waiting--;
        if (waiting === 0) idleTimer = setTimeout(() => session?.dispose(), idle);
      }
    },
    /** Ends the query that is running. */
    stop() {
      session?.dispose(new Error('Query stopped.'));
    },
  };
}
