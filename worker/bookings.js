import { NO_SHOW_GRACE_MINUTES } from '../shared/rules.js';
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

// Today's no-shows, as in releaseNoShows(). Parameters: today, current minute.
const RELEASED_TODAY = `day = ? AND start + ${NO_SHOW_GRACE_MINUTES} <= ?
  AND collected_at IS NULL AND cancelled_at IS NULL AND attendance IS NOT 'attended'`;

/**
 * Creates a booking unless it overlaps an active one. The check and the insert
 * are a single statement, so simultaneous website and Discord requests cannot
 * both take the room. Returns whether the booking was created.
 *
 * Today's bookings must fit inside the time released by one no-show.
 */
export async function insertBooking(run, { id, uid, day, start, end, createdAt }, now = campusNow()) {
  const result = await run(
    `INSERT INTO reservations(id, uid, day, start, end, created_at, notified_at)
     SELECT ?, ?, ?, ?, ?, ?, ?
     WHERE NOT EXISTS (
       SELECT 1 FROM reservations
       WHERE day = ? AND cancelled_at IS NULL AND start < ? AND end > ?
         AND NOT (${RELEASED_TODAY})
     ) AND (? > ? OR EXISTS (
       SELECT 1 FROM reservations WHERE ${RELEASED_TODAY} AND start <= ? AND end >= ? AND ? >= ?
     ))`,
    id, uid, day, start, end, createdAt, createdAt,
    day, end, start, now.day, now.minute,
    day, now.day, now.day, now.minute, start, end, start, now.minute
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
