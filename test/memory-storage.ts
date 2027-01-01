import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { TestContext } from 'node:test';

/** Durable Object storage backed by an in-memory SQLite database. */
export function memoryStorage(t: TestContext) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  let alarm: number | null = null;
  const storage = {
    sql: {
      exec(sql: string, ...bindings: SQLInputValue[]) {
        const rows = db.prepare(sql).all(...bindings);
        return { toArray: () => rows };
      },
    },
    async setAlarm(value: number) {
      alarm = value;
    },
    async deleteAlarm() {
      alarm = null;
    },
    transactionSync(fn: () => void) {
      db.exec('BEGIN');
      try {
        fn();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  } as unknown as DurableObjectStorage;
  return { storage, alarm: () => alarm };
}
