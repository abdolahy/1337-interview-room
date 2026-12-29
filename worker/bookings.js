import { demo } from './core.js';

// The insert is atomic: website and Discord requests compete for the same room.
export function queries(env) {
  const table = demo(env);
  const q = (sql, ...args) => env.DB.prepare(table
    ? sql.replace(/\breservations\b/g, 'demo_reservations').replace(/\bdiscord_reminders\b/g, 'demo_discord_reminders')
    : sql).bind(...args);
  return {
    first: (sql, ...args) => q(sql, ...args).first(),
    all: async (sql, ...args) => (await q(sql, ...args).all()).results,
    run: (sql, ...args) => q(sql, ...args).run()
  };
}

export async function insertBooking(run,id,uid,day,start,end,ts){
 return run(`INSERT INTO reservations(id,uid,day,start,end,created_at,notified_at) SELECT ?,?,?,?,?,?,?
 WHERE NOT EXISTS(SELECT 1 FROM reservations WHERE day=? AND cancelled_at IS NULL AND start<? AND end>?)`,id,uid,day,start,end,ts,ts,day,end,start);
}
