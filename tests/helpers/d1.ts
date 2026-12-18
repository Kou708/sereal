/**
 * 単体テスト用: D1 の代わりに node:sqlite（メモリ上）を使う。migrations/ を順に適用する。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { DB, Stmt } from '../../src/worker/accounts';

const MIGRATIONS = join(__dirname, '..', '..', 'migrations');

export function memoryDb(): DB & { raw: DatabaseSync } {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const f of readdirSync(MIGRATIONS).filter((x) => x.endsWith('.sql')).sort()) db.exec(readFileSync(join(MIGRATIONS, f), 'utf8'));
  const make = (sql: string, values: unknown[] = []): Stmt & { exec(): { changes: number } } => {
    const args = () => values.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v)) as never[];
    const st = {
      bind: (...v: unknown[]) => make(sql, v),
      async first<T>() {
        return (db.prepare(sql).get(...args()) as T | undefined) ?? null;
      },
      async all<T>() {
        return { results: db.prepare(sql).all(...args()) as T[] };
      },
      async run() {
        return { meta: { changes: Number(st.exec().changes) } };
      },
      exec() {
        return { changes: Number(db.prepare(sql).run(...args()).changes) };
      },
    };
    return st;
  };
  return {
    raw: db,
    prepare: (sql: string) => make(sql),
    async batch(stmts: Stmt[]) {
      db.exec('BEGIN');
      try {
        const out = stmts.map((s) => (s as ReturnType<typeof make>).exec());
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}
