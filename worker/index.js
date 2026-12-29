import { now, local, shift, validDay, validRange, json, fail, demo, configured } from './core.js';
import { oauth, demoLogin, identity } from './auth.js';
import { queries, insertBooking } from './bookings.js';
import { discordInteractions, discordReminderJob, staffDiscordNotice } from './discord.js';
import { HTML } from './page.generated.js';

const cols='id,uid,day,start,end,created_at,notified_at,collected_at,cancelled_at,cancelled_by';

export default {async fetch(req,env){
 const url=new URL(req.url), path=url.pathname;
 if(path==='/'||path==='/staff')return new Response(HTML.replace('__DEMO_MODE__',demo(env)?'true':'false'),{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'same-origin','content-security-policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'self' https://chatgpt.com"}});
 if(path==='/discord/interactions')return discordInteractions(req,env);
 if(path==='/discord/reminders')return discordReminderJob(req,env);
 if(path==='/api/demo-login')return demoLogin(req,env,url);
 if(path==='/api/demo-logout'){if(!demo(env))return fail('Test accounts disabled',404);return oauth(req,env,new URL('/auth/42/logout',url));}
 if(path.startsWith('/auth/42/'))return oauth(req,env,url);
 if(!path.startsWith('/api/'))return new Response('Not found',{status:404});
 try{
 const identityUser=await identity(req,env);
 if(!identityUser)return fail('Sign in to continue.',401);
 const {uid,email,provider}=identityUser;
 const { first, all, run } = queries(env);
 let me=await first('SELECT *,COALESCE(intra_login,login) AS display_login FROM profiles WHERE uid=?',uid);
 if(me)me.login=me.display_login;
 const staff=me?.role==='staff'&&me.approved===1;
 if(req.method==='GET'){
 if(path==='/api/session'){const count=await first("SELECT COUNT(*) AS n FROM profiles WHERE role='staff' AND uid NOT LIKE 'demo:%'");return json({me,email,provider,bootstrap:count.n===0&&(!env.INITIAL_STAFF_EMAIL||email===env.INITIAL_STAFF_EMAIL.toLowerCase()),today:local().day,minute:local().minute});}
 if(configured(env)&&provider==='chatgpt'&&!staff)return fail('Staff access required.',403);
 if(path==='/api/calendar'){
 const from=url.searchParams.get('from');if(!validDay(from))return fail('Invalid week');
 const until=shift(from,6);
 const today=local().day,slots=[];for(let i=0;i<7;i++){const day=shift(from,i);if(day>today)for(let minute=0;minute<1440;minute+=15)slots.push({day,minute});}
 // Only return public times; other students never receive identity, booking IDs, or key records.
 const rows=await all('SELECT day,start,end,CASE WHEN uid=? THEN id ELSE NULL END AS own_id FROM reservations WHERE day BETWEEN ? AND ? AND cancelled_at IS NULL ORDER BY day,start',uid,from,until);
 return json({slots,rows});
 }
 if(path==='/api/mine'){return json({rows:await all('SELECT '+cols+' FROM reservations WHERE uid=? ORDER BY day DESC,start DESC',uid)});}
 if(path==='/api/staff'){if(!staff)return fail('Staff access required.',403);
 return json({rows:await all("SELECT r.id,r.uid,r.day,r.start,r.end,r.created_at,r.notified_at,r.collected_at,r.collected_by,r.cancelled_at,r.cancelled_by,CASE WHEN p.uid LIKE 'discord:%' OR p.uid LIKE 'demo:discord:%' THEN COALESCE(p.intra_login,p.login)||' (Discord, unverified)' ELSE COALESCE(p.intra_login,p.login) END AS login,p.email,COALESCE(c.intra_login,c.login) AS collector_login,COALESCE(x.intra_login,x.login) AS canceller_login FROM reservations r JOIN profiles p ON p.uid=r.uid LEFT JOIN profiles c ON c.uid=r.collected_by LEFT JOIN profiles x ON x.uid=r.cancelled_by ORDER BY r.day DESC,r.start DESC")});
 }
 return fail('Not found',404);
 }
 if(req.method!=='POST')return fail('Method not allowed',405);
 if(req.headers.get('origin')!==url.origin)return fail('Invalid request origin.',403);
 if(!req.headers.get('content-type')?.includes('application/json'))return fail('JSON required.');
 const b=await req.json(), t=local(), ts=now();
 if(path==='/api/register'){
 if(demo(env))return fail('Use the dedicated test account sign-in.',403);
 if(me)return fail('You already have a profile.');
 if(configured(env)&&(provider!=='chatgpt'||b.staff!==true))return fail('Students must sign in through 42 Intra.',403);
 const login=String(b.login||'').trim().toLowerCase();if(!/^[a-z][a-z0-9_-]{1,19}$/.test(login))return fail('Enter a valid Intra login.');
 if(!email)return fail('Your account must have an email address.');
 const invited=await first('SELECT email FROM staff_invites WHERE email=?',email);
 try{
 if(b.staff===true){
 if(invited){await run("INSERT INTO profiles(uid,email,login,role,approved,created_at) VALUES(?,?,?,'staff',1,?)",uid,email,login,ts);}
 else {
 if(env.INITIAL_STAFF_EMAIL&&email!==env.INITIAL_STAFF_EMAIL.toLowerCase())return fail('Your email is not authorized as staff.',403);
 // First staff registration is enabled only in owner-private setup, and claimed atomically.
 const result=await run("INSERT INTO profiles(uid,email,login,role,approved,created_at) SELECT ?,?,?, 'staff',1,? WHERE NOT EXISTS(SELECT 1 FROM profiles WHERE role='staff')",uid,email,login,ts);
 if(!result.meta.changes)return fail('Your email is not invited as staff.',403);
 }
 }else{await run("INSERT INTO profiles(uid,email,login,role,approved,created_at) VALUES(?,?,?,'student',0,?)",uid,email,login,ts);}
 }catch(e){if(String(e).includes('UNIQUE'))return fail('That Intra login already exists.',409);throw e;}
 return json({ok:true});
 }
 if(!me?.approved)return fail('Staff must approve your account first.',403);
 if(configured(env)&&provider==='chatgpt'&&!staff)return fail('Students must sign in through 42 Intra.',403);
 if(path==='/api/book'){
 if(!me||me.role!=='student')return fail('Sign in as a student to book.',403);
 if(configured(env)&&provider!=='42')return fail('Sign in with 42 Intra to reserve the room.',403);
 const {day,start,end}=b;if(!validRange(day,start,end))return fail('Choose a valid 15-minute time range.');
 if(day<shift(t.day,1))return fail('Book at least one calendar day before the interview.');
 if(b.agree!==true)return fail('Accept the room rules before booking.');
 const id=crypto.randomUUID();
 const result=await insertBooking(run,id,uid,day,start,end,ts);
 if(!result.meta.changes)return fail('This range is no longer available. Please select another time.',409);
 await staffDiscordNotice(env,{day,start,end});
 return json({ok:true,id});
 }
 if(path==='/api/notify'||path==='/api/cancel'){
 const r=await first('SELECT * FROM reservations WHERE id=?',String(b.id||''));
 if(!r||(!(r.uid===uid)&&!staff))return fail('Reservation not found.',404);
 if(r.cancelled_at)return fail('Reservation is cancelled.');
 if(path==='/api/notify')return r.uid===uid?json({ok:true,automatic:true}):fail('Only the booking owner can notify Bocal.',403);
 if(r.collected_at||r.day<t.day||(r.day===t.day&&r.start<=t.minute))return fail('Only unstarted reservations without a collected key may be cancelled.');
 await run('UPDATE reservations SET cancelled_at=?,cancelled_by=? WHERE id=? AND collected_at IS NULL AND cancelled_at IS NULL',ts,uid,r.id);await env.DB.prepare('DELETE FROM '+(demo(env)?'demo_discord_reminders':'discord_reminders')+' WHERE booking_id=?').bind(r.id).run();return json({ok:true});
 }
 if(!staff)return fail('Staff access required.',403);
 if(path==='/api/approve'){
 if(demo(env))return fail('Test accounts are already approved.',403);
 const result=await run("UPDATE profiles SET approved=1 WHERE uid=? AND role='student'",String(b.uid||''));return result.meta.changes?json({ok:true}):fail('Student not found',404);
 }
 if(path==='/api/invite'){
 if(demo(env))return fail('Inviting real staff is disabled in test mode.',403);
 const address=String(b.email||'').trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)||address.length>254)return fail('Enter a valid email.');
 const existing=await first('SELECT uid FROM profiles WHERE email=?',address);
 if(existing)return fail('This email already has a profile. Use a separate staff account.');
 await run('INSERT OR IGNORE INTO staff_invites(email,created_at) VALUES(?,?)',address,ts);return json({ok:true});
 }
 if(path==='/api/collect'){
 const r=await first('SELECT * FROM reservations WHERE id=?',String(b.id||''));if(!r||r.cancelled_at)return fail('Reservation not found.',404);
 if(r.collected_at||!r.notified_at||r.day!==t.day||t.minute<Math.max(0,r.start-30)||t.minute>=r.end)return fail('Record collection on the interview day, from 30 minutes before the start until the end.');
 const result=await run('UPDATE reservations SET collected_at=?,collected_by=? WHERE id=? AND collected_at IS NULL AND cancelled_at IS NULL',ts,uid,r.id);
 if(!result.meta.changes)return fail('Collection was already recorded.',409);
 return json({ok:true});
 }
 return fail('Not found',404);
 }catch(e){console.error('Room request failed',e.message);return fail('Something went wrong. Please try again.',500);}
}};
