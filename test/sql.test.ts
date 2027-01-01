import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import type { Transaction } from '../shared/snapshot.ts';
import { projectTransactions, resultLimit, starterQuery } from '../src/sql/schema.ts';
import type { SqlValues } from '../src/sql/filters.ts';
import type { Env } from '../worker/env.ts';
import { serveDashboard } from '../worker/http.ts';
import { database } from './database.ts';

const noTransactions = () => assert.fail('transactions read while serving an asset');

test('projects the same typed SQL columns for imported and synced transactions', () => {
  const [row] = projectTransactions([
    {
      id: 'personal:1',
      accountId: 'personal',
      dateStr: '2026-01-02',
      amountPence: -199,
      name: "O'Brien",
      internalTransfer: true,
      originalId: 'not exposed',
    } as Partial<Transaction> as Transaction,
  ]);
  assert.equal(row.amount_pence, -199);
  assert.equal(row.date, '2026-01-02');
  assert.equal(row.name, "O'Brien");
  assert.equal(row.internal_transfer, true);
  assert.equal(row.flex_label, false);
  assert.equal(row.notes, null);
  assert.ok(!Object.hasOwn(row, 'originalId'));
});

test('runs one query as it was typed, and reads just enough rows to know that there are more', async () => {
  const run = await database();
  assert.deepEqual(run(" SELECT 'a; b' AS value; "), [{ value: 'a; b' }]);
  assert.deepEqual(run(starterQuery), []);
  assert.equal(run('SELECT * FROM range(500)').length, resultLimit);
  assert.equal(run('SELECT * FROM range(9000)').length, resultLimit + 1);
  for (const sql of ['DROP TABLE transactions', 'SELECT 1; SELECT 2', "SELECT 1'); DROP TABLE transactions; --"])
    assert.throws(() => run(sql), /Parser Error/, sql);
  assert.deepEqual(run('SELECT count(*)::INTEGER AS count FROM transactions'), [{ count: 0 }]);
});

const payments = `INSERT INTO all_transactions (id, date, account_id, category, amount_pence, internal_transfer, flex_label)
  VALUES ('1', '2026-01-05', 'personal', 'Bills', -100, false, false),
         ('2', '2026-02-05', 'personal', 'O''Brien''s', -200, false, false),
         ('3', '2026-02-06', 'personal', 'Transfers', -400, true, false),
         ('4', '2026-02-06', 'joint', 'Transfers', 400, true, false);`;

test('the transactions table follows the accounts in view, and another has them all', async () => {
  const run = await database(payments);
  const count = (accounts: string[], table = 'transactions') =>
    run(`SELECT count(*)::INTEGER AS n FROM ${table}`, accounts);
  assert.deepEqual(count(['personal', 'joint']), [{ n: 4 }]);
  assert.deepEqual(count(['joint']), [{ n: 1 }]);
  assert.deepEqual(count(["joint' OR true --"]), [{ n: 0 }]);
  assert.deepEqual(count([]), [{ n: 0 }]);
  assert.deepEqual(count(['joint'], 'all_transactions'), [{ n: 4 }]);
});

test('a transfer counts as money out while only one of its accounts is in view', async () => {
  const run = await database(payments);
  const spent =
    'SELECT sum(-amount_pence)::INTEGER AS spent FROM transactions WHERE amount_pence < 0 AND NOT internal_transfer';
  assert.deepEqual(run(spent, ['personal', 'joint']), [{ spent: 300 }]);
  assert.deepEqual(run(spent, ['personal']), [{ spent: 700 }]);
});

test('filters reach a query as values, whatever they contain', async () => {
  const run = await database(payments);
  const ids = (where: string, values: SqlValues) =>
    run(`SELECT id FROM transactions WHERE ${where} ORDER BY id`, ['personal'], values).map(
      row => (row as { id: string }).id,
    );
  const category = '($category IS NULL OR category = $category)';
  assert.deepEqual(ids(category, { category: { type: 'text', value: null } }), ['1', '2', '3']);
  // All time has no dates.
  const since = '($from IS NULL OR date >= $from)';
  assert.deepEqual(ids(since, { from: { type: 'date', value: null } }), ['1', '2', '3']);
  assert.deepEqual(ids(category, { category: { type: 'text', value: "O'Brien's" } }), ['2']);
  assert.deepEqual(ids(category, { category: { type: 'text', value: "x') OR true --" } }), []);
  const dates = 'date BETWEEN $order_from AND $order_to';
  const range: SqlValues = {
    order_from: { type: 'date', value: '2026-02-01' },
    order_to: { type: 'date', value: '2026-02-05' },
  };
  assert.deepEqual(ids(dates, range), ['2']);
  // A name can be one of SQL's own words.
  assert.deepEqual(ids('amount_pence <= $order', { order: { type: 'number', value: -1.5e2 } }), ['2', '3']);
});

test('allows WebAssembly only inside the authenticated SQL worker asset with networking confined to the SQL engine route', async () => {
  const env = { ASSETS: { fetch: async () => new Response('asset') } } as unknown as Env;
  const read = async (path: string) => {
    const response = await serveDashboard(new Request(`https://fin.example${path}`), env, noTransactions);
    return response.headers.get('Content-Security-Policy')!;
  };
  assert.match(
    await read('/assets/duckdb-browser-eh.worker-B3_a123.js'),
    /script-src 'wasm-unsafe-eval'; connect-src https:\/\/fin\.example\/sql-engine\//,
  );
  assert.doesNotMatch(await read('/'), /wasm-unsafe-eval/);
  assert.doesNotMatch(await read('/assets/app.js'), /wasm-unsafe-eval/);
});

test('serves the compressed engine as WebAssembly behind the dashboard asset handler', async () => {
  const module = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]);
  const compressed = gzipSync(module);
  const env = {
    ASSETS: {
      fetch: async (request: Request) => {
        assert.equal(new URL(request.url).pathname, '/assets/sql-duckdb.wasm-0123456789abcdef.gz');
        return new Response(request.method === 'HEAD' ? null : compressed);
      },
    },
  } as unknown as Env;
  const url = 'https://fin.example/sql-engine/0123456789abcdef.wasm';
  const response = await serveDashboard(new Request(url), env, noTransactions);
  assert.equal(response.headers.get('Content-Type'), 'application/wasm');
  assert.equal(response.headers.get('Content-Encoding'), 'gzip');
  assert.equal(response.headers.get('Cache-Control'), 'private, max-age=31536000, immutable');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), compressed);
  const head = await serveDashboard(new Request(url, { method: 'HEAD' }), env, noTransactions);
  assert.equal(head.headers.get('Content-Type'), 'application/wasm');
  assert.equal(head.body, null);
});
