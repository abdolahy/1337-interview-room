import { isDemo } from './config.js';

/**
 * Database helpers for one request. In demo mode every query is pointed at the
 * demo_* tables here, so no caller can touch real reservations by mistake.
 */
export function queries(env) {
  const demo = isDemo(env);
  const prepare = (sql, args) => env.DB.prepare(demo
    ? sql.replace(/\b(reservations|discord_reminders)\b/g, 'demo_$1')
    : sql).bind(...args);
  return {
    first: (sql, ...args) => prepare(sql, args).first(),
    all: async (sql, ...args) => (await prepare(sql, args).all()).results,
    run: (sql, ...args) => prepare(sql, args).run()
  };
}

/**
 * Creates a booking unless it overlaps an active one. The check and the insert
 * are a single statement, so simultaneous website and Discord requests cannot
 * both take the room. Returns whether the booking was created.
 */
export async function insertBooking(run, { id, uid, day, start, end, createdAt }) {
  const result = await run(
    `INSERT INTO reservations(id, uid, day, start, end, created_at, notified_at)
     SELECT ?, ?, ?, ?, ?, ?, ?
     WHERE NOT EXISTS (
       SELECT 1 FROM reservations
       WHERE day = ? AND cancelled_at IS NULL AND start < ? AND end > ?
     )`,
    id, uid, day, start, end, createdAt, createdAt,
    day, end, start
  );
  return Boolean(result.meta.changes);
}

/** Returns false when the key was collected or the booking cancelled meanwhile. */
export async function cancelBooking(run, { id, cancelledBy, cancelledAt }) {
  const result = await run(
    `UPDATE reservations SET cancelled_at = ?, cancelled_by = ?
     WHERE id = ? AND collected_at IS NULL AND cancelled_at IS NULL`,
    cancelledAt, cancelledBy, id
  );
  if (!result.meta.changes) return false;
  await run('DELETE FROM discord_reminders WHERE booking_id = ?', id);
  return true;
}
