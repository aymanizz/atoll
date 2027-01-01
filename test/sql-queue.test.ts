import assert from 'node:assert/strict';
import test from 'node:test';
import { createSqlQueue, type QueryResult, type SqlRequest, type SqlSession } from '../src/sql/queue.ts';

const ask = (sql: string): SqlRequest => ({ sql, transactions: [], accounts: [], values: {} });
const wait = (time: number) => new Promise(resolve => setTimeout(resolve, time));

/** An engine that answers each query with its own text, and never answers "slow". */
function engines(loading = 0) {
  const started: { ran: string[]; closed: boolean }[] = [];
  async function create(): Promise<SqlSession> {
    const state = { ran: [] as string[], closed: false };
    started.push(state);
    let end!: (reason: unknown) => void;
    const ended = new Promise<never>((_resolve, reject) => {
      end = reject;
    });
    ended.catch(() => {});
    return {
      ready: () => wait(loading),
      run({ sql }) {
        state.ran.push(sql);
        if (sql === 'slow') return ended;
        if (sql === 'wrong') return Promise.reject(new Error('Parser Error'));
        return Promise.resolve({ columns: [], rows: [[sql]], truncated: false } satisfies QueryResult);
      },
      dispose(reason) {
        state.closed = true;
        end(reason);
      },
      get closed() {
        return state.closed;
      },
    };
  }
  return { started, create };
}

const answers = (results: PromiseSettledResult<QueryResult>[]) =>
  results.map(result => (result.status === 'fulfilled' ? result.value.rows[0][0] : result.reason.message));

test('runs queries in turn, in one engine', async () => {
  const { started, create } = engines();
  const queue = createSqlQueue(create, { idle: 5 });
  const results = await Promise.allSettled(['a', 'wrong', 'b'].map(sql => queue.run(ask(sql))));
  assert.deepEqual(answers(results), ['a', 'Parser Error', 'b']);
  assert.deepEqual(started[0].ran, ['a', 'wrong', 'b']);
  assert.equal(started.length, 1);
});

test('a query that takes too long does not lose the ones after it', async () => {
  const { started, create } = engines();
  const queue = createSqlQueue(create, { limit: 20, idle: 5 });
  const results = await Promise.allSettled(['slow', 'a', 'b'].map(sql => queue.run(ask(sql))));
  assert.deepEqual(answers(results), ['Query timed out after 0.02 seconds.', 'a', 'b']);
  assert.deepEqual(
    started.map(({ ran }) => ran),
    [['slow'], ['a', 'b']],
  );
});

test('loading the engine does not count towards the time limit', async () => {
  const { create } = engines(40);
  const queue = createSqlQueue(create, { limit: 20, idle: 5 });
  assert.deepEqual((await queue.run(ask('a'))).rows, [['a']]);
});

test('stops the query that is running, and drops one that is no longer wanted', async () => {
  const { started, create } = engines();
  const queue = createSqlQueue(create, { idle: 5 });
  const abort = new AbortController();
  const results = Promise.allSettled([
    queue.run(ask('slow')),
    queue.run(ask('unwanted'), abort.signal),
    queue.run(ask('a')),
  ]);
  abort.abort(new Error('Gone'));
  await wait(5);
  queue.stop();
  assert.deepEqual(answers(await results), ['Query stopped.', 'Gone', 'a']);
  assert.deepEqual(started.at(-1)!.ran, ['a']);
});

test('closes an engine that nobody uses, and starts another when it is needed', async () => {
  const { started, create } = engines();
  const queue = createSqlQueue(create, { idle: 10 });
  await queue.run(ask('a'));
  await wait(30);
  assert.ok(started[0].closed);
  await queue.run(ask('b'));
  assert.deepEqual(started[1].ran, ['b']);
});
