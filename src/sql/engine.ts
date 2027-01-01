import { AsyncDuckDB, VoidLogger, type AsyncDuckDBConnection } from '@duckdb/duckdb-wasm';
import workerURL from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';
import { Bool, DateDay, Int64, Table, Type, Utf8, makeBuilder } from 'apache-arrow';
import wasmURL from 'virtual:sql-duckdb-wasm';
import type { Transaction } from '../../shared/snapshot.ts';
import type { QueryResult, SqlRequest, SqlSession } from './queue.ts';
import {
  columns,
  prepareStatements,
  projectTransactions,
  resultLimit,
  resultQuery,
  transactionDefinition,
  transactionTableName,
} from './schema.ts';

const numericTypes = new Set([Type.Int, Type.Float, Type.Decimal]);
const arrowTypes = { BOOLEAN: Bool, DATE: DateDay, BIGINT: Int64, VARCHAR: Utf8 };

function transactionTable(transactions: Transaction[]) {
  const rows = projectTransactions(transactions);
  return new Table(
    Object.fromEntries(
      columns.map(([name, type]) => {
        const builder = makeBuilder({ type: new arrowTypes[type]() });
        const convert = (type === 'DATE' ? Date.parse : type === 'BIGINT' ? BigInt : (value: unknown) => value) as (
          value: unknown,
        ) => unknown;
        rows.forEach((row, index) => {
          const value = row[name];
          // Mark nulls directly so Arrow does not compile a JavaScript predicate.
          if (builder.setValid(index, value != null)) builder.setValue(index, convert(value) as never);
        });
        return [name, builder.finish().toVector()];
      }),
    ),
  );
}

/** Unpacks an engine that is served compressed. A Worker, where there is one, does this instead. */
async function unpackEngine(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('The SQL engine is missing');
  const module = response.body!.pipeThrough(new DecompressionStream('gzip'));
  const bytes = await new Response(module).arrayBuffer();
  return URL.createObjectURL(new Blob([bytes], { type: 'application/wasm' }));
}

export function createSqlSession(): SqlSession {
  const worker = new Worker(workerURL);
  const database = new AsyncDuckDB(new VoidLogger(), worker);
  const abort = new AbortController();
  let connection: Promise<AsyncDuckDBConnection> | undefined;
  let loadedTransactions: Transaction[] | undefined;

  function dispose(reason: unknown = new Error('Query stopped.')) {
    abort.abort(reason);
    worker.terminate();
  }

  worker.addEventListener('error', () => {
    dispose(new Error('The SQL worker could not start. Reload the dashboard and try again.'));
  });

  async function connect() {
    try {
      const packed = wasmURL.endsWith('.gz');
      const url = packed ? await unpackEngine(wasmURL) : wasmURL;
      await database.instantiate(url);
      if (packed) URL.revokeObjectURL(url);
    } catch (error) {
      throw new Error('DuckDB could not load. Reload the dashboard and try again.', { cause: error });
    }
    await database.open({ query: { castDecimalToDouble: true } });
    const conn = await database.connect();
    await conn.query(`
      SET memory_limit = '128MB';
      SET enable_external_access = false;
      SET lock_configuration = true;
      CREATE TABLE ${transactionTableName} (${transactionDefinition});
    `);
    return conn;
  }

  /** Rejects once the engine has ended, whatever it was doing. */
  async function untilClosed<Result>(work: () => Promise<Result>) {
    abort.signal.throwIfAborted();
    let onAbort!: () => void;
    const stopped = new Promise<never>((_resolve, reject) => {
      onAbort = () => reject(abort.signal.reason);
      abort.signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      return await Promise.race([work(), stopped]);
    } finally {
      abort.signal.removeEventListener('abort', onAbort);
    }
  }

  function open() {
    connection ??= connect().catch(error => {
      dispose(error);
      throw error;
    });
    return connection;
  }

  async function execute({ sql, transactions, accounts, values }: SqlRequest): Promise<QueryResult> {
    const connection = await open();
    if (transactions !== loadedTransactions) {
      await connection.query(`DELETE FROM ${transactionTableName}`);
      if (transactions.length) {
        await connection.insertArrowTable(transactionTable(transactions), {
          name: transactionTableName,
          create: false,
        });
      }
      loadedTransactions = transactions;
    }
    for (const statement of prepareStatements(accounts, values)) await connection.query(statement);

    const result = await connection.query(resultQuery(sql));
    const fields = result.schema.fields;
    const vectors = fields.map((_field, index) => result.getChildAt(index));
    return {
      columns: fields.map(({ name, type }) => ({
        name,
        numeric: numericTypes.has(type.typeId),
        dateOnly: type.typeId === Type.Date,
        temporal: type.typeId === Type.Date || type.typeId === Type.Timestamp,
      })),
      rows: Array.from({ length: Math.min(result.numRows, resultLimit) }, (_, row) =>
        vectors.map(vector => vector!.get(row)),
      ),
      truncated: result.numRows > resultLimit,
    };
  }

  return {
    ready: () => untilClosed(open),
    run: request => untilClosed(() => execute(request)),
    dispose,
    get closed() {
      return abort.signal.aborted;
    },
  };
}
