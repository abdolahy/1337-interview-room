import { campusNow } from '../shared/time.js';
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

// Generous limits that only stop someone from filling the calendar or the database.
const MAX_UPCOMING = 20;
const MAX_PER_HOUR = 30; // also counts cancelled bookings
const HOUR_MS = 60 * 60 * 1000;

export const LIMIT_MESSAGE =
  'You have reached the booking limit. Cancel a booking you do not need, or try again later.';

/**
 * Creates a booking unless it overlaps an active one or its owner has reached a
 * limit. The checks and the insert are a single statement, so simultaneous website
 * and Discord requests cannot both take the room. Returns null when the booking was
 * created, otherwise 'overlap' or 'limit'.
 */
export async function insertBooking({ first, run }, { id, uid, day, start, end, createdAt }) {
  const created = new Date(createdAt);
  const today = campusNow(created).day;
  const hourAgo = new Date(created - HOUR_MS).toISOString();
  const overlap = `SELECT 1 FROM reservations
    WHERE day = ? AND cancelled_at IS NULL AND start < ? AND end > ?`;
  const result = await run(
    `INSERT INTO reservations(id, uid, day, start, end, created_at)
     SELECT ?, ?, ?, ?, ?, ?
     WHERE NOT EXISTS (${overlap})
       AND (SELECT COUNT(*) FROM reservations WHERE uid = ? AND cancelled_at IS NULL AND day >= ?) < ${MAX_UPCOMING}
       AND (SELECT COUNT(*) FROM reservations WHERE uid = ? AND created_at > ?) < ${MAX_PER_HOUR}`,
    id, uid, day, start, end, createdAt,
    day, end, start,
    uid, today,
    uid, hourAgo
  );
  if (result.meta.changes) return null;
  return await first(overlap, day, end, start) ? 'overlap' : 'limit';
}

/** Returns false when the booking was cancelled meanwhile. */
export async function cancelBooking(run, { id, cancelledBy, cancelledAt }) {
  const result = await run(
    'UPDATE reservations SET cancelled_at = ?, cancelled_by = ? WHERE id = ? AND cancelled_at IS NULL',
    cancelledAt, cancelledBy, id
  );
  if (!result.meta.changes) return false;
  await run('DELETE FROM discord_reminders WHERE booking_id = ?', id);
  return true;
}
