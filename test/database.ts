import { createRequire } from 'node:module';
import { prepareStatements, resultQuery, transactionDefinition } from '../src/sql/schema.ts';
import type { SqlValues } from '../src/sql/filters.ts';

/** The same DuckDB as in the browser, with the transactions table. */
export async function database(setup = '') {
  const require = createRequire(import.meta.url);
  const duckdb = require('@duckdb/duckdb-wasm/dist/duckdb-node-blocking.cjs');
  const engine = { mainModule: require.resolve('@duckdb/duckdb-wasm/dist/duckdb-eh.wasm'), mainWorker: '' };
  const db = await duckdb.createDuckDB({ mvp: engine, eh: engine }, new duckdb.VoidLogger(), duckdb.NODE_RUNTIME);
  await db.instantiate(() => {});
  const connection = db.connect();
  connection.query(`
    SET enable_external_access = false;
    SET lock_configuration = true;
    CREATE TABLE all_transactions (${transactionDefinition});
    ${setup}
  `);
  const run = (sql: string, accounts = ['personal'], values: SqlValues = {}): object[] => {
    for (const statement of prepareStatements(accounts, values)) connection.query(statement);
    return connection
      .query(resultQuery(sql))
      .toArray()
      .map((row: { toJSON(): object }) => row.toJSON());
  }; /** Adds transactions, each written as a list of SQL values. */
  const insert = (rows: string[], columns: string[]) =>
    connection.query(`INSERT INTO all_transactions (${columns.join()}) VALUES ${rows.join()}`);
  return Object.assign(run, { insert });
}
