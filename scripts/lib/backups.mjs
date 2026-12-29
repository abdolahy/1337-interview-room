// One copy of the database for each day, next to the database. The oldest are deleted.

import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const KEEP = 7;
const NAME = /^\d{4}-\d{2}-\d{2}\.sqlite$/;

/** Safe to call often: it copies only once a day. */
export function backUpDaily(sqlite, folder, date = new Date()) {
  mkdirSync(folder, { recursive: true });
  const path = join(folder, `${date.toISOString().slice(0, 10)}.sqlite`);
  if (!existsSync(path)) sqlite.prepare('VACUUM INTO ?').run(path);
  const old = readdirSync(folder).filter(name => NAME.test(name)).sort().slice(0, -KEEP);
  for (const name of old) rmSync(join(folder, name));
}
