import { demo, now, local, shift, validDay, validRange, json, fail } from './core.js';
import { queries, insertBooking } from './bookings.js';

// Discord receives only explicit slash command interactions. No gateway, roster or history access.
const hexBytes=s=>typeof s==='string'&&/^(?:[a-f0-9]{2})+$/i.test(s)?Uint8Array.from(s.match(/../g),x=>parseInt(x,16)):null;
const asHex=a=>Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,'0')).join('');
const enc=new TextEncoder(), dec=new TextDecoder();
const discReply=(content)=>json({type:4,data:{content,flags:64,allowed_mentions:{parse:[]}}});
const discReady=e=>e.DISCORD_ENABLED==='1'&&Boolean(e.DISCORD_PUBLIC_KEY&&e.DISCORD_GUILD_ID&&e.DISCORD_CHANNEL_ID&&e.DISCORD_STUDENT_ROLE_ID&&hexBytes(e.DISCORD_DATA_KEY)?.length===32);
async function discKey(e,alg,usages){return crypto.subtle.importKey('raw',hexBytes(e.DISCORD_DATA_KEY),alg,false,usages)}
async function discOwner(e,uid){const key=await discKey(e,{name:'HMAC',hash:'SHA-256'},['sign']);return (demo(e)?'demo:discord:':'discord:')+asHex(await crypto.subtle.sign('HMAC',key,enc.encode('owner:'+uid)))}
async function protectRecipient(e,uid){const iv=crypto.getRandomValues(new Uint8Array(12));const key=await discKey(e,'AES-GCM',['encrypt']);return asHex(iv)+':'+asHex(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(uid)))}
async function unprotectRecipient(e,value){const [iv,body]=value.split(':');const key=await discKey(e,'AES-GCM',['decrypt']);return dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:hexBytes(iv)},key,hexBytes(body)))}
function discordTime(value){
 const m=value.trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
 if(!m)return null;let h=Number(m[1]),n=Number(m[2]||'0');
 if(n>59||m[3]&&(h<1||h>12)||!m[3]&&(h>24||h===24&&n!==0))return null;
 if(m[3])h=h%12+(m[3]==='pm'?12:0);return h*60+n;
}
function discordDate(value,today){
 if(validDay(value))return value;
 const m=value.toLowerCase().match(/^(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?$/);if(!m)return null;
 const month=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(m[2].slice(0,3))+1;
 if(!month)return null;const day=(m[3]||today.slice(0,4))+'-'+String(month).padStart(2,'0')+'-'+m[1].padStart(2,'0');return validDay(day)?day:null;
}
function parseDiscordRequest(raw,today){
 let lines=raw.trim().split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 if(/^hello(?:\s+<@!?\d+>)?$/i.test(lines[0]||''))lines.shift();
 if(lines.length!==4)return {error:'Use four lines: Intra login, time range, duration, date. Example:\nstudentlogin\n4:00pm -> 5:00pm\n1hr\n30 dec 2026'};
 const [login,range,duration,date]=lines;const parts=range.split(/\s*(?:->|→|–|—|\s-\s)\s*/);
 const start=parts.length===2?discordTime(parts[0]):null,end=parts.length===2?discordTime(parts[1]):null,day=discordDate(date,today);
 if(!/^[a-z][a-z0-9_-]{1,19}$/.test(login))return {error:'Enter your own valid Intra login.'};
 if(!day)return {error:'Enter a valid date, e.g. 30 dec 2026 or 2026-12-30.'};
 if(day<=today)return {error:'Book at least one calendar day before the interview. Include the year for dates in the next year.'};
 if(start===null||end===null||!validRange(day,start,end))return {error:'Choose a valid range in 15-minute increments, with the end after the start.'};
 const d=duration.toLowerCase().match(/^(?:(\d+)\s*(?:hours?|hrs?|h)\s*)?(?:(\d+)\s*(?:minutes?|mins?|m))?$/);
 if(!d||Number(d[1]||0)*60+Number(d[2]||0)!==end-start)return {error:'The stated duration must match the time range.'};
 return {login,day,start,end};
}
const fmtDisc=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
async function staffDiscordNotice(env,r){
 if(!env.DISCORD_STAFF_WEBHOOK||demo(env))return false;
 try{const url=new URL(env.DISCORD_STAFF_WEBHOOK);if(url.origin!=='https://discord.com'||!/^\/api\/webhooks\/\d+\/[\w-]+$/.test(url.pathname))return false;
 const res=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({content:'Interview room: new reservation for '+r.day+' '+fmtDisc(r.start)+'–'+fmtDisc(r.end)+'. See staff records for handover.',allowed_mentions:{parse:[]}}),signal:AbortSignal.timeout(1200)});return res.ok;}catch{return false}
}
async function discordInteractions(req,env){
 if(!discReady(env)||req.method!=='POST')return fail('Discord integration unavailable.',404);
 const sig=hexBytes(req.headers.get('x-signature-ed25519')),stamp=req.headers.get('x-signature-timestamp');
 if(!sig||sig.length!==64||!/^\d{10}$/.test(stamp||'')||Math.abs(Date.now()/1000-Number(stamp))>300)return fail('Invalid signature',401);
 const raw=await req.text();if(raw.length>32000)return fail('Request too large',413);
 try{const key=await crypto.subtle.importKey('raw',hexBytes(env.DISCORD_PUBLIC_KEY),'Ed25519',false,['verify']);if(!await crypto.subtle.verify('Ed25519',key,sig,enc.encode(stamp+raw)))return fail('Invalid signature',401)}catch{return fail('Invalid signature',401)}
 try{
 const i=JSON.parse(raw);if(i.type===1)return json({type:1});
 if(i.guild_id!==env.DISCORD_GUILD_ID||i.channel_id!==env.DISCORD_CHANNEL_ID||!i.member?.roles?.includes(env.DISCORD_STUDENT_ROLE_ID)||!/^\d{16,22}$/.test(i.member?.user?.id||''))return discReply('Use the designated reservation channel with the approved student role.');
 if(i.type===2&&i.data?.name==='reserve')return json({type:9,data:{custom_id:'room-reservation-v1',title:'Reserve room · private DM reminder',components:[{type:1,components:[{type:4,custom_id:'request',label:'Login / time range / duration / date',style:2,required:true,max_length:300,placeholder:'studentlogin\n4:00pm -> 5:00pm\n1hr\n30 dec 2026'}]}]}});
 const {first,run}=queries(env),uid=await discOwner(env,i.member.user.id),t=local(),ts=now();
 if(i.type===5&&i.data?.custom_id==='room-reservation-v1'){
 const value=i.data.components?.flatMap(c=>c.components||[]).find(c=>c.custom_id==='request')?.value;
 if(typeof value!=='string'||value.length>300)return discReply('Please submit the required four-line reservation format.');
 const r=parseDiscordRequest(value,t.day);if(r.error)return discReply(r.error);
 const old=await first('SELECT intra_login FROM profiles WHERE uid=?',uid);
 if(old&&old.intra_login!==r.login)return discReply('This account already uses a different login. Ask Bocal to correct it.');
 await run("INSERT OR IGNORE INTO profiles(uid,email,login,intra_login,role,approved,created_at) VALUES(?, '', ?, ?, 'student',0,?)",uid,uid,r.login,ts);
 const owner=await first('SELECT intra_login FROM profiles WHERE uid=?',uid);if(owner?.intra_login!==r.login)return discReply('Ask Bocal to correct your login.');
 const id='discord-'+i.id;if(!/^discord-\d{16,22}$/.test(id))return discReply('Invalid request.');
 const prior=await first('SELECT id FROM reservations WHERE id=? AND uid=?',id,uid);
 if(!prior){const result=await insertBooking(run,id,uid,r.day,r.start,r.end,ts);if(!result.meta.changes)return discReply('That time is unavailable or already reserved. Choose another time.');}
 const reminders=Boolean(env.DISCORD_BOT_TOKEN&&env.DISCORD_REMINDER_JOB_SECRET);
 if(reminders&&!prior)await run('INSERT OR IGNORE INTO discord_reminders(booking_id,recipient,day,start) VALUES(?,?,?,?)',id,await protectRecipient(env,i.member.user.id),r.day,r.start);
 if(!prior)await staffDiscordNotice(env,r);
 return discReply('Reserved: '+r.day+' '+fmtDisc(r.start)+'–'+fmtDisc(r.end)+'. Reference: '+id+'\n'+'Bocal notice is recorded automatically.'+'\nCollect the key 30 minutes before and return it immediately afterward. '+(reminders?'A private DM reminder is scheduled one hour before your interview. Your encrypted delivery ID is removed afterward.':'Private reminders are not enabled yet.'));
 }
 if(i.type===2&&['room-notify','room-cancel','room-reminder'].includes(i.data?.name)){
 const id=i.data.options?.find(x=>x.name==='reference')?.value;if(typeof id!=='string'||!/^discord-\d{16,22}$/.test(id))return discReply('Enter your reservation reference.');
 const r=await first('SELECT id,day,start,end,notified_at,collected_at,cancelled_at FROM reservations WHERE id=? AND uid=?',id,uid);
 if(!r||r.cancelled_at)return discReply('No active reservation with that reference.');
 if(i.data.name==='room-cancel'){
 if(r.collected_at||r.day<t.day||r.day===t.day&&r.start<=t.minute)return discReply('Only unstarted reservations without a collected key may be cancelled.');
 const result=await run('UPDATE reservations SET cancelled_at=?,cancelled_by=? WHERE id=? AND uid=? AND collected_at IS NULL AND cancelled_at IS NULL',ts,uid,id,uid);if(!result.meta.changes)return discReply('Reservation cannot be cancelled.');
 await run('DELETE FROM discord_reminders WHERE booking_id=?',id);return discReply('Reservation cancelled.');
 }
 if(i.data.name==='room-reminder'){
 if(r.day<t.day||r.day===t.day&&r.start<=t.minute)return discReply('Your interview has already started.');
 if(!env.DISCORD_BOT_TOKEN||!env.DISCORD_REMINDER_JOB_SECRET)return discReply('Private reminders are not enabled yet.');
 await run('INSERT INTO discord_reminders(booking_id,recipient,day,start) VALUES(?,?,?,?) ON CONFLICT(booking_id) DO UPDATE SET recipient=excluded.recipient',id,await protectRecipient(env,i.member.user.id),r.day,r.start);
 return discReply('Reminder enabled. Your encrypted Discord delivery ID is kept only until the reminder is sent, missed, or cancelled. You will receive a DM approximately one hour before the interview.');
 }
 return discReply('Bocal is notified automatically when the reservation is made.');
 }
 return discReply('Unknown reservation command.');
 }catch{return discReply('The reservation service could not complete your request. Please try again or contact Bocal.')}
}
async function discordReminderJob(req,env){
 if(!discReady(env)||req.method!=='POST'||!env.DISCORD_REMINDER_JOB_SECRET||req.headers.get('authorization')!=='Bearer '+env.DISCORD_REMINDER_JOB_SECRET||!env.DISCORD_BOT_TOKEN)return fail('Not found',404);
 if(demo(env))return json({ok:true,test:true});
 const {run,all}=queries(env),t=local();
 const rows=await all('SELECT d.* FROM discord_reminders d JOIN reservations r ON r.id=d.booking_id WHERE r.cancelled_at IS NULL AND d.day<=? AND d.next_attempt<=? LIMIT 50',shift(t.day,1),Date.now());
 for(const r of rows){
  const dueDay=r.start<60?shift(r.day,-1):r.day,dueMinute=(r.start+1380)%1440;
  if(r.day<t.day||r.day===t.day&&r.start<=t.minute){await run('DELETE FROM discord_reminders WHERE booking_id=?',r.booking_id);continue}
  if(t.day<dueDay||t.day===dueDay&&t.minute<dueMinute)continue;
  if(r.attempts>=3){await run('DELETE FROM discord_reminders WHERE booking_id=?',r.booking_id);continue}
  const claimed=await run('UPDATE discord_reminders SET attempts=attempts+1,next_attempt=? WHERE booking_id=? AND next_attempt<=?',Date.now()+5*60000,r.booking_id,Date.now());if(!claimed.meta.changes)continue;
  try{const recipient=await unprotectRecipient(env,r.recipient),headers={authorization:'Bot '+env.DISCORD_BOT_TOKEN,'content-type':'application/json'};
   const channel=await fetch('https://discord.com/api/v10/users/@me/channels',{method:'POST',headers,body:JSON.stringify({recipient_id:recipient}),signal:AbortSignal.timeout(5000)});
   if(!channel.ok)continue;const {id}=await channel.json();if(!/^\d{16,22}$/.test(id))continue;
   const message=await fetch('https://discord.com/api/v10/channels/'+id+'/messages',{method:'POST',headers,body:JSON.stringify({content:'Interview room reminder: '+r.day+' '+fmtDisc(r.start)+'–'+fmtDisc(r.end)+'. Collect the key 30 minutes before your interview at Bocal and return it once finished.',allowed_mentions:{parse:[]}}),signal:AbortSignal.timeout(5000)});
   if(message.ok)await run('DELETE FROM discord_reminders WHERE booking_id=?',r.booking_id);
  }catch{/* No student data in logs. Retry on next run. */}
 }
 await run('DELETE FROM discord_reminders WHERE NOT EXISTS(SELECT 1 FROM reservations r WHERE r.id=discord_reminders.booking_id AND r.cancelled_at IS NULL)');
 return json({ok:true});
}


export { discordInteractions, discordReminderJob, staffDiscordNotice };
