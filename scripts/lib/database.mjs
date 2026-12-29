// Runs the Worker's database code on local SQLite, for the review server and the tests.

import { mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

export const REVIEW_DATABASE = fileURLToPath(new URL('../../.data/review.sqlite', import.meta.url));

const MIGRATIONS = new URL('../../drizzle/', import.meta.url);

/**
 * Opens a database file, or ':memory:', and applies any new migrations.
 * `DB` has the subset of the Cloudflare D1 interface that the Worker uses.
 */
export function openDatabase(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const sqlite = new DatabaseSync(path);
  sqlite.exec('PRAGMA foreign_keys = ON');
  // Wait instead of failing when a second copy of the app uses the same file.
  sqlite.exec('PRAGMA busy_timeout = 5000');
  applyMigrations(sqlite);
  return { sqlite, DB: createD1Adapter(sqlite) };
}

/** Deletes a database and SQLite's side files. Returns whether there was one. */
export function deleteDatabase(path) {
  let deleted = false;
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    try {
      rmSync(path + suffix);
      deleted = true;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return deleted;
}

function applyMigrations(sqlite) {
  sqlite.exec('CREATE TABLE IF NOT EXISTS _local_migrations (name TEXT PRIMARY KEY)');
  const isApplied = sqlite.prepare('SELECT 1 FROM _local_migrations WHERE name = ?');
  const markApplied = sqlite.prepare('INSERT INTO _local_migrations(name) VALUES (?)');
  const names = readdirSync(MIGRATIONS).filter(name => name.endsWith('.sql')).sort();
  for (const name of names) {
    if (isApplied.get(name)) continue;
    inTransaction(sqlite, () => {
      sqlite.exec(readFileSync(new URL(name, MIGRATIONS), 'utf8'));
      markApplied.run(name);
    });
  }
}

/** `work` must be synchronous, so that no other request can run inside the transaction. */
function inTransaction(sqlite, work) {
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    sqlite.exec('COMMIT');
    return result;
  } catch (error) {
    sqlite.exec('ROLLBACK');
    throw error;
  }
}

function createD1Adapter(sqlite) {
  const bind = (sql, args) => {
    const statement = sqlite.prepare(sql);
    const runNow = () => ({ meta: { changes: Number(statement.run(...args).changes) } });
    return {
      first: async () => statement.get(...args) ?? null,
      all: async () => ({ results: statement.all(...args) }),
      run: async () => runNow(),
      runNow
    };
  };
  return {
    prepare: sql => ({ bind: (...args) => bind(sql, args) }),
    batch: async statements =>
      inTransaction(sqlite, () => statements.map(statement => statement.runNow()))
  };
}
