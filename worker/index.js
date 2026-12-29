const zone='Africa/Casablanca';
const now=()=>new Date().toISOString();
const local=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return {day:p.year+'-'+p.month+'-'+p.day,minute:Number(p.hour)*60+Number(p.minute)}};
function shift(day,n){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
const validDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d+'T12:00Z'))&&new Date(d+'T12:00Z').toISOString().slice(0,10)===d;
const validRange=(d,s,e)=>validDay(d)&&Number.isInteger(s)&&Number.isInteger(e)&&s>=0&&e<=1440&&e>s&&s%15===0&&e%15===0;
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
const fail=(message,status=400)=>json({error:message},status);
const cols='id,uid,day,start,end,created_at,notified_at,collected_at,returned_at,cancelled_at,cancelled_by';
const SESSION_COOKIE='__Host-reservation42', STATE_COOKIE='__Host-reservation-state', PORTAL_COOKIE='__Host-reservation-portal';
const cookie=(req,name)=>(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)||'';
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const sha=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),x=>x.toString(16).padStart(2,'0')).join('');
const setCookie=(name,value,age)=>name+'='+value+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Lax';
const demo=env=>env.DEMO_MODE==='1';
const configured=env=>!demo(env)&&Boolean(env.INTRA42_CLIENT_ID&&env.INTRA42_CLIENT_SECRET&&env.INTRA42_REDIRECT_URI);
function redirect(to,cookies=[]){const h=new Headers({Location:to,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});for(const c of cookies)h.append('Set-Cookie',c);return new Response(null,{status:303,headers:h})}
function authError(code){return redirect('/?auth_error='+encodeURIComponent(code),[setCookie(STATE_COOKIE,'',0),setCookie(PORTAL_COOKIE,'',0)])}
function eligible42(user){
 if(!Number.isInteger(user.id)||!user.login||typeof user.login!=='string'||user['active?']===false)return false;
 if(user['staff?']!==true&&user.kind&&user.kind!=='student')return false;
 return Array.isArray(user.campus)&&user.campus.some(c=>typeof c.name==='string'&&(/1337|khouribga|benguerir|ben guerir|rabat|tetouan|tétouan/i.test(c.name))&&(c.country===undefined||c.country==='Morocco'||c.country==='Maroc'));
}
async function oauth(req,env,url){
 if(url.pathname==='/auth/42/logout'){
 if(req.method!=='POST'||req.headers.get('origin')!==url.origin)return fail('Invalid sign-out request',403);
 const raw=cookie(req,SESSION_COOKIE);if(/^[a-f0-9]{64}$/.test(raw))await env.DB.prepare('DELETE FROM intra_sessions WHERE token_hash=?').bind(await sha(raw)).run();
 return new Response(null,{status:204,headers:{'Set-Cookie':setCookie(SESSION_COOKIE,'',0),'Cache-Control':'no-store'}});
 }
 if(!configured(env))return authError('not_configured');
 if(req.method!=='GET')return fail('Method not allowed',405);
 if(url.pathname==='/auth/42/start'){
 const state=token(), auth=new URL('https://api.intra.42.fr/oauth/authorize');
 auth.search=new URLSearchParams({client_id:env.INTRA42_CLIENT_ID,redirect_uri:env.INTRA42_REDIRECT_URI,response_type:'code',scope:'public',state}).toString();
 return redirect(auth.toString(),[setCookie(STATE_COOKIE,state,600),setCookie(PORTAL_COOKIE,url.searchParams.get('role')==='staff'?'staff':'student',600)]);
 }
 if(url.pathname!=='/auth/42/callback')return fail('Not found',404);
 const code=url.searchParams.get('code'), state=url.searchParams.get('state');
 if(!code||!state||!(/^[a-f0-9]{64}$/.test(state))||state!==cookie(req,STATE_COOKIE))return authError('invalid_state');
 try{
 const response=await fetch('https://api.intra.42.fr/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded','accept':'application/json'},body:new URLSearchParams({grant_type:'authorization_code',client_id:env.INTRA42_CLIENT_ID,client_secret:env.INTRA42_CLIENT_SECRET,code,redirect_uri:env.INTRA42_REDIRECT_URI}),redirect:'error'});
 if(!response.ok)return authError('token_failed');
 const auth=await response.json();if(typeof auth.access_token!=='string')return authError('token_failed');
 const identity=await fetch('https://api.intra.42.fr/v2/me',{headers:{authorization:'Bearer '+auth.access_token,accept:'application/json'},redirect:'error'});
 if(!identity.ok)return authError('identity_failed');
 const user=await identity.json();if(!eligible42(user))return authError('campus_required');
 const role=user['staff?']===true?'staff':'student';if(cookie(req,PORTAL_COOKIE)==='staff'&&role!=='staff')return authError('staff_required');
 const id='intra42:'+user.id, login=String(user.login).toLowerCase(), email=typeof user.email==='string'?user.email.toLowerCase():'';
 const raw=token(), hash=await sha(raw), expiry=Date.now()+12*60*60*1000;
 await env.DB.batch([
 env.DB.prepare("INSERT INTO profiles(uid,email,login,intra_login,role,approved,created_at) VALUES(?,?,?,?,?,1,?) ON CONFLICT(uid) DO UPDATE SET email=excluded.email,intra_login=excluded.intra_login,role=excluded.role,approved=1").bind(id,email,id,login,role,now()),
 env.DB.prepare('DELETE FROM intra_sessions WHERE expires_at<=?').bind(Date.now()),
 env.DB.prepare('INSERT INTO intra_sessions(token_hash,uid,expires_at) VALUES(?,?,?)').bind(hash,id,expiry)
 ]);
 return redirect(role==='staff'?'/staff':'/',[setCookie(STATE_COOKIE,'',0),setCookie(PORTAL_COOKIE,'',0),setCookie(SESSION_COOKIE,raw,12*60*60)]);
 }catch(e){console.error('42 OAuth callback failed',e?.name||'unknown');return authError('login_failed')}
}
async function demoLogin(req,env,url){
 if(!demo(env))return fail('Test accounts are disabled.',404);
 if(req.method!=='POST'||req.headers.get('origin')!==url.origin)return fail('Invalid sign-in request.',403);
 const owner=(req.headers.get('oai-authenticated-user-email')||'').toLowerCase();
 if(!env.INITIAL_STAFF_EMAIL||owner!==env.INITIAL_STAFF_EMAIL.toLowerCase()||!req.headers.get('oai-authenticated-user-id'))return fail('Test accounts are available only to the site owner.',403);
 const b=await req.json(),role=b.role;
 if(role!=='staff'&&role!=='student')return fail('Invalid test account.');
 const uid='demo:'+role, login=role==='staff'?'teststaff':'teststudent',raw=token(),hash=await sha(raw);
 await env.DB.batch([
 env.DB.prepare("INSERT OR IGNORE INTO profiles(uid,email,login,intra_login,role,approved,created_at) VALUES(?,?,?,?,?,1,?)").bind(uid,login+'@example.invalid',uid,login,role,now()),
 env.DB.prepare('INSERT INTO intra_sessions(token_hash,uid,expires_at) VALUES(?,?,?)').bind(hash,uid,Date.now()+12*60*60*1000)
 ]);
 return new Response(JSON.stringify({ok:true}),{headers:{'content-type':'application/json','cache-control':'no-store','Set-Cookie':setCookie(SESSION_COOKIE,raw,12*60*60)}});
}
async function identity(req,env){
 if(demo(env)){
 const owner=(req.headers.get('oai-authenticated-user-email')||'').toLowerCase();
 if(!env.INITIAL_STAFF_EMAIL||owner!==env.INITIAL_STAFF_EMAIL.toLowerCase()||!req.headers.get('oai-authenticated-user-id'))return null;
 const raw=cookie(req,SESSION_COOKIE),role=req.headers.get('x-room-portal')==='staff'?'staff':'student';
 if(!/^[a-f0-9]{64}$/.test(raw))return null;
 const user=await env.DB.prepare("SELECT p.uid,p.email FROM intra_sessions s JOIN profiles p ON p.uid=s.uid WHERE s.token_hash=? AND s.expires_at>? AND p.uid=? AND p.role=?").bind(await sha(raw),Date.now(),'demo:'+role,role).first();
 return user?{uid:user.uid,email:user.email,provider:'demo'}:null;
 }
 if(configured(env)){
 const raw=cookie(req,SESSION_COOKIE),role=req.headers.get('x-room-portal')==='staff'?'staff':'student';
 if(/^[a-f0-9]{64}$/.test(raw)){
 const user=await env.DB.prepare("SELECT p.uid,p.email FROM intra_sessions s JOIN profiles p ON p.uid=s.uid WHERE s.token_hash=? AND s.expires_at>? AND p.role=? AND p.intra_login IS NOT NULL AND p.uid LIKE 'intra42:%'").bind(await sha(raw),Date.now(),role).first();
 if(user)return {uid:user.uid,email:user.email,provider:'42'};
 }
 if(role!=='staff')return null;
 }
 const uid=req.headers.get('oai-authenticated-user-id'),email=(req.headers.get('oai-authenticated-user-email')||'').toLowerCase();
 return uid?{uid,email,provider:'chatgpt'}:null;
}

async function insertBooking(run,id,uid,day,start,end,ts,recipient=null){
 return run(`INSERT INTO reservations(id,uid,day,start,end,created_at) SELECT ?,?,?,?,?,?
 WHERE (SELECT COUNT(*) FROM availability WHERE day=? AND minute>=? AND minute<?)=?
 AND NOT EXISTS(SELECT 1 FROM reservations WHERE day=? AND cancelled_at IS NULL AND start<? AND end>?)`,id,uid,day,start,end,ts,day,start,end,(end-start)/15,day,end,start);
}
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
function discordQueries(env){const q=(sql,...args)=>env.DB.prepare(demo(env)?sql.replace(/\bavailability\b/g,'demo_availability').replace(/\breservations\b/g,'demo_reservations').replace(/\bdiscord_reminders\b/g,'demo_discord_reminders'):sql).bind(...args);return {q,first:(s,...a)=>q(s,...a).first(),run:(s,...a)=>q(s,...a).run(),all:async(s,...a)=>(await q(s,...a).all()).results}}
const fmtDisc=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
async function staffDiscordNotice(env,r){
 if(!env.DISCORD_STAFF_WEBHOOK||demo(env))return false;
 try{const url=new URL(env.DISCORD_STAFF_WEBHOOK);if(url.origin!=='https://discord.com'||!/^\/api\/webhooks\/\d+\/[\w-]+$/.test(url.pathname))return false;
 const res=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({content:'Interview room: day-before notice received for '+r.day+' '+fmtDisc(r.start)+'–'+fmtDisc(r.end)+'. See staff records for handover.',allowed_mentions:{parse:[]}}),signal:AbortSignal.timeout(1200)});return res.ok;}catch{return false}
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
 const {first,run}=discordQueries(env),uid=await discOwner(env,i.member.user.id),t=local(),ts=now();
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
 if(r.day===shift(t.day,1)){await run('UPDATE reservations SET notified_at=COALESCE(notified_at,?) WHERE id=?',ts,id);await staffDiscordNotice(env,r);}
 return discReply('Reserved: '+r.day+' '+fmtDisc(r.start)+'–'+fmtDisc(r.end)+'. Reference: '+id+'\n'+(r.day===shift(t.day,1)?'Bocal notice is recorded.':'Use /room-notify the day before to notify Bocal.')+'\nCollect the key 30 minutes before and return it immediately afterward. '+(reminders?'A private DM reminder is scheduled one hour before your interview. Your encrypted delivery ID is removed afterward.':'Private reminders are not enabled yet.'));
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
 if(t.day!==shift(r.day,-1))return discReply('Notify Bocal on the calendar day before the interview.');
 await run('UPDATE reservations SET notified_at=COALESCE(notified_at,?) WHERE id=? AND uid=? AND cancelled_at IS NULL',ts,id,uid);
 const sent=await staffDiscordNotice(env,r);return discReply('Bocal notice recorded in staff records.'+(sent?' Staff Discord notice sent.':''));
 }
 return discReply('Unknown reservation command.');
 }catch{return discReply('The reservation service could not complete your request. Please try again or contact Bocal.')}
}
async function discordReminderJob(req,env){
 if(!discReady(env)||req.method!=='POST'||!env.DISCORD_REMINDER_JOB_SECRET||req.headers.get('authorization')!=='Bearer '+env.DISCORD_REMINDER_JOB_SECRET||!env.DISCORD_BOT_TOKEN)return fail('Not found',404);
 if(demo(env))return json({ok:true,test:true});
 const {run,all}=discordQueries(env),t=local();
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
 const db=env.DB, q=(s,...a)=>db.prepare(demo(env)?s.replace(/\bavailability\b/g,'demo_availability').replace(/\breservations\b/g,'demo_reservations'):s).bind(...a), first=async(s,...a)=>q(s,...a).first(), all=async(s,...a)=>(await q(s,...a).all()).results, run=async(s,...a)=>q(s,...a).run();
 let me=await first('SELECT *,COALESCE(intra_login,login) AS display_login FROM profiles WHERE uid=?',uid);
 if(me)me.login=me.display_login;
 const staff=me?.role==='staff'&&me.approved===1;
 if(req.method==='GET'){
 if(path==='/api/session'){const count=await first("SELECT COUNT(*) AS n FROM profiles WHERE role='staff' AND uid NOT LIKE 'demo:%'");return json({me,email,provider,bootstrap:count.n===0&&(!env.INITIAL_STAFF_EMAIL||email===env.INITIAL_STAFF_EMAIL.toLowerCase()),today:local().day,minute:local().minute});}
 if(configured(env)&&provider==='chatgpt'&&!staff)return fail('Staff access required.',403);
 if(path==='/api/calendar'){
 const from=url.searchParams.get('from');if(!validDay(from))return fail('Invalid week');
 const until=shift(from,6);
 const slots=await all('SELECT day,minute FROM availability WHERE day BETWEEN ? AND ? ORDER BY day,minute',from,until);
 // Only return public times; other students never receive identity, booking IDs, or key records.
 const rows=await all('SELECT day,start,end,CASE WHEN uid=? THEN id ELSE NULL END AS own_id FROM reservations WHERE day BETWEEN ? AND ? AND cancelled_at IS NULL ORDER BY day,start',uid,from,until);
 return json({slots,rows});
 }
 if(path==='/api/mine'){return json({rows:await all('SELECT '+cols+' FROM reservations WHERE uid=? ORDER BY day DESC,start DESC',uid)});}
 if(path==='/api/staff'){if(!staff)return fail('Staff access required.',403);
 return json({rows:await all("SELECT r.*,CASE WHEN p.uid LIKE 'discord:%' OR p.uid LIKE 'demo:discord:%' THEN COALESCE(p.intra_login,p.login)||' (Discord, unverified)' ELSE COALESCE(p.intra_login,p.login) END AS login,p.email,COALESCE(c.intra_login,c.login) AS collector_login,COALESCE(k.intra_login,k.login) AS returner_login,COALESCE(x.intra_login,x.login) AS canceller_login FROM reservations r JOIN profiles p ON p.uid=r.uid LEFT JOIN profiles c ON c.uid=r.collected_by LEFT JOIN profiles k ON k.uid=r.returned_by LEFT JOIN profiles x ON x.uid=r.cancelled_by ORDER BY r.day DESC,r.start DESC")});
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
 return json({ok:true,id});
 }
 if(path==='/api/notify'||path==='/api/cancel'){
 const r=await first('SELECT * FROM reservations WHERE id=?',String(b.id||''));
 if(!r||(!(r.uid===uid)&&!staff))return fail('Reservation not found.',404);
 if(r.cancelled_at)return fail('Reservation is cancelled.');
 if(path==='/api/notify'){
 if(r.uid!==uid)return fail('Only the booking owner can notify Bocal.',403);
 if(t.day!==shift(r.day,-1))return fail('Notify Bocal on the calendar day before the interview.');
 if(r.notified_at)return json({ok:true});
 await run('UPDATE reservations SET notified_at=? WHERE id=? AND cancelled_at IS NULL',ts,r.id);return json({ok:true});
 }
 if(r.collected_at||r.day<t.day||(r.day===t.day&&r.start<=t.minute))return fail('Only unstarted reservations without a collected key may be cancelled.');
 await run('UPDATE reservations SET cancelled_at=?,cancelled_by=? WHERE id=? AND collected_at IS NULL AND cancelled_at IS NULL',ts,uid,r.id);await env.DB.prepare('DELETE FROM '+(demo(env)?'demo_discord_reminders':'discord_reminders')+' WHERE booking_id=?').bind(r.id).run();return json({ok:true});
 }
 if(!staff)return fail('Staff access required.',403);
 if(path==='/api/open'||path==='/api/close'){
 const {day,start,end}=b;if(!validRange(day,start,end)||day<t.day)return fail('Choose a valid future date and time.');
 if(day===t.day&&start<t.minute)return fail('Cannot change time in the past.');
 if(path==='/api/open'){
 await run('WITH RECURSIVE times(m) AS (SELECT ? UNION ALL SELECT m+15 FROM times WHERE m+15<?) INSERT OR IGNORE INTO availability(day,minute) SELECT ?,m FROM times',start,end,day);
 }else{
 const result=await run('DELETE FROM availability WHERE day=? AND minute>=? AND minute<? AND NOT EXISTS(SELECT 1 FROM reservations WHERE day=? AND cancelled_at IS NULL AND start<? AND end>?)',day,start,end,day,end,start);
 if(!result.meta.changes)return fail('No availability removed. Reserved time must be cancelled first.',409);
 }
 return json({ok:true});
 }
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
 if(path==='/api/collect'||path==='/api/return'){
 const r=await first('SELECT * FROM reservations WHERE id=?',String(b.id||''));if(!r||r.cancelled_at)return fail('Reservation not found.',404);
 if(path==='/api/collect'){
 if(r.collected_at||!r.notified_at||r.day!==t.day||t.minute<Math.max(0,r.start-30)||t.minute>=r.end)return fail('Collection requires advance notification and the collection window (30 minutes before start until end).');
 const result=await run('UPDATE reservations SET collected_at=?,collected_by=? WHERE id=? AND collected_at IS NULL AND cancelled_at IS NULL AND NOT EXISTS(SELECT 1 FROM reservations WHERE collected_at IS NOT NULL AND returned_at IS NULL)',ts,uid,r.id);
 if(!result.meta.changes)return fail('The room key is already checked out.',409);
 }else{
 if(!r.collected_at||r.returned_at)return fail('No outstanding key on this reservation.');
 await run('UPDATE reservations SET returned_at=?,returned_by=? WHERE id=? AND returned_at IS NULL',ts,uid,r.id);
 }
 return json({ok:true});
 }
 return fail('Not found',404);
 }catch(e){console.error('Room request failed',e.message);return fail('Something went wrong. Please try again.',500);}
}};
const HTML=String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>1337 Interview Rooms</title><style>
:root{font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;color:#182136;background:#f4f6fa;font-synthesis:none;--purple:#5149d6;--ink:#172036;--muted:#69758a;--line:#e3e7ef;--green:#dff5eb;--greenText:#17654a}*{box-sizing:border-box}body{margin:0}button,input,select{font:inherit}button,a,input,select{outline-offset:4px}button{cursor:pointer}button:disabled{cursor:not-allowed;opacity:.48}a{color:inherit;text-decoration:none}button{border:0;background:transparent;color:inherit}header{height:68px;background:#fff;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;padding:0 28px;position:sticky;top:0;z-index:5}.brand{display:flex;align-items:center;gap:14px}.logo{font-family:monospace;font-weight:900;font-size:29px;letter-spacing:-3px;color:#172036}.brand-line{height:30px;width:1px;background:var(--line)}.brand-name{font-size:15px;font-weight:750}.brand-name small{display:block;font-weight:500;color:var(--muted);font-size:12px;margin-top:2px}.head-right{display:flex;gap:18px;align-items:center}.rules-trigger{width:33px;height:33px;border-radius:50%;border:1px solid #d8d3ff;background:#f2efff;color:var(--purple);font-size:19px;font-weight:850;display:grid;place-items:center}.rules-trigger:hover{background:#e7e2ff}.rules-inline{border-radius:8px;max-height:250px;overflow:auto;background:#f7f8fa;padding:13px;margin-top:10px}.stafflink{font-size:14px;color:var(--purple);font-weight:700}.avatar{width:34px;height:34px;background:#e9e7ff;border-radius:50%;color:var(--purple);display:grid;place-items:center;font-weight:800}.profile{display:flex;align-items:center;gap:9px}.profile strong{font-size:14px}.profile small{display:block;color:var(--muted);font-size:12px}.layout{display:grid;grid-template-columns:244px minmax(0,1fr);min-height:calc(100vh - 68px)}aside{background:#fff;border-right:1px solid var(--line);padding:26px 18px;display:flex;flex-direction:column;gap:24px}.room-mini{padding:16px;border:1px solid var(--line);border-radius:14px;background:linear-gradient(145deg,#f7f6ff,#fff)}.room-icon{height:40px;width:40px;display:grid;place-items:center;background:var(--purple);color:white;border-radius:12px;font-size:22px;margin-bottom:12px}.room-mini strong{display:block;font-size:15px}.room-mini small{display:block;font-size:13px;color:var(--muted);line-height:1.5;margin-top:4px}.nav-label{font-size:12px;letter-spacing:.07em;text-transform:uppercase;color:#8792a4;font-weight:700;margin:0 10px 8px}.nav{display:flex;flex-direction:column;gap:5px}.nav button{display:flex;align-items:center;gap:13px;text-align:left;padding:12px 12px;border-radius:10px;font-weight:650;font-size:14px;color:#546079}.nav button.on{background:#edeaff;color:#4840ca}.nav button:hover{background:#f1f2f8}.nav-icon{font-size:18px;min-width:20px;text-align:center}.side-foot{margin-top:auto;color:var(--muted);font-size:12px;line-height:1.6;padding:10px}.main{max-width:1550px;width:100%;margin:0 auto;padding:32px 34px 40px;min-width:0}.intro{display:flex;align-items:flex-start;justify-content:space-between;gap:20px;margin-bottom:24px}.eyebrow{display:flex;gap:7px;align-items:center;color:var(--purple);font-size:13px;font-weight:700;margin-bottom:8px}.eyebrow:before{content:"";background:var(--purple);width:7px;height:7px;border-radius:50%}h1{font-size:31px;letter-spacing:-1.2px;margin:0 0 7px;font-weight:790}h2{font-size:19px;letter-spacing:-.35px;margin:0}p{margin:0;color:var(--muted);line-height:1.55}.primary,.secondary,.danger{padding:11px 16px;border-radius:9px;font-weight:720;font-size:14px;white-space:nowrap}.primary{color:#fff;background:var(--purple);box-shadow:0 3px 7px #5149d624}.primary:hover{background:#4036c4}.secondary{border:1px solid var(--line);background:#fff}.secondary:hover{background:#f4f5fb}.danger{background:#fff1f1;color:#ab3345;border:1px solid #f3d6db}.panel{background:#fff;border:1px solid var(--line);border-radius:15px;box-shadow:0 3px 12px #22375b06}.summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:13px;margin-bottom:22px}.summary>div{background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px;display:flex;align-items:center;gap:12px}.metric-icon{width:38px;height:38px;border-radius:10px;display:grid;place-items:center;font-size:19px;background:#edf0ff;color:var(--purple)}.metric-icon.green{background:#e7f7ef;color:#278259}.metric-icon.orange{background:#fff4e5;color:#b26b27}.metric strong{display:block;font-size:21px;line-height:1.2}.metric span{font-size:13px;color:var(--muted)}.calendar-head{padding:19px 20px;display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:1px solid var(--line);flex-wrap:wrap}.cal-title{display:flex;flex-direction:column;gap:5px}.cal-title small{font-size:12px;color:var(--muted)}.controls{display:flex;align-items:center;gap:7px}.navbtn{height:34px;width:34px;border:1px solid var(--line);border-radius:8px;background:#fff;font-size:19px}.navbtn:hover{background:#f2f3fa}.legend{display:flex;gap:17px;flex-wrap:wrap;padding:12px 20px;font-size:12px;color:var(--muted);border-bottom:1px solid var(--line)}.legend span{display:flex;align-items:center;gap:7px}.swatch{width:12px;height:12px;border-radius:3px;border:1px solid #c5ccda}.swatch.open{background:#dcf5e8;border-color:#b6e4cb}.swatch.res{background:#fce1e3;border-color:#ef9ca5}.swatch.own{background:#d9d5ff;border-color:#8c83ed}.swatch.closed{background:#f6f7fa}.calendar-scroll{overflow:auto;max-height:520px;scrollbar-color:#c5cbd8 transparent}.calendar-grid{display:grid;grid-template-columns:64px repeat(7,minmax(100px,1fr));min-width:780px}.day-head{position:sticky;top:0;z-index:2;background:white;border-right:1px solid var(--line);border-bottom:1px solid var(--line);height:57px;text-align:center;padding-top:8px;font-size:12px;font-weight:650;color:var(--muted)}.day-head strong{display:block;font-size:19px;color:var(--ink);margin-top:2px}.day-head.today strong{color:var(--purple);background:#edeaff;border-radius:8px;width:35px;margin:2px auto 0}.zone{font-size:10px;padding:13px 0;white-space:nowrap;text-align:center}.hours{background:#fff;position:relative;min-height:1920px;border-right:1px solid var(--line)}.hour{height:80px;border-top:1px solid var(--line);text-align:center;padding-top:4px;color:#8390a3;font-size:11px;font-variant-numeric:tabular-nums}.daycol{height:1920px;position:relative;border-right:1px solid var(--line);background:repeating-linear-gradient(to bottom,#f9fafc 0,#f9fafc 19px,#eceef3 19px,#eceef3 20px);touch-action:pan-y}.daycol:nth-child(odd){background:repeating-linear-gradient(to bottom,#f6f8fa 0,#f6f8fa 19px,#e9ecf2 19px,#e9ecf2 20px)}.daycol.past{opacity:.65}.cellblock{position:absolute;left:4px;right:4px;border-radius:6px;overflow:hidden;padding:5px 6px;font-size:11px;line-height:1.25;font-weight:700;pointer-events:auto;text-align:left;white-space:nowrap}.cellblock.open{background:#e2f6eb;color:#1c6c4c;border-left:3px solid #5cba8b}.cellblock.res{background:#fce1e3;color:#9e263a;border-left:3px solid #e34f65}.cellblock.own{background:#e4e0ff;color:#4840c5;border-left:3px solid #655add}.cellblock span{display:block;font-weight:560;opacity:.87;margin-top:3px}.cellblock.has-x{padding-right:26px}.slot-x{position:absolute;right:2px;top:1px;min-width:20px;height:19px;padding:0 4px;color:inherit;line-height:16px;font-size:18px;font-weight:800;border-radius:4px;background:#ffffff80;display:grid;place-items:center;cursor:pointer}.slot-x:hover,.slot-x:focus-visible{background:#fff;outline:1px solid currentColor}.cellblock.open:hover{filter:brightness(.97);outline:1px solid #54b782}.cellblock.res,.cellblock.own{cursor:default}.selection{position:absolute;left:2px;right:2px;background:#7164ee50;outline:2px solid var(--purple);border-radius:5px;pointer-events:none;z-index:3;color:#312694;font-weight:800;font-size:11px;padding:5px;overflow:hidden;white-space:nowrap}.daycol.selectable{cursor:crosshair}.cellblock.open{cursor:crosshair}.nowline{position:absolute;left:0;right:0;height:2px;background:#e25e71;z-index:1;pointer-events:none}.hint{padding:12px 20px;font-size:13px;color:var(--muted);border-top:1px solid var(--line)}.bottom{margin-top:20px;display:grid;grid-template-columns:1.2fr 1fr;gap:17px}.info{padding:20px}.info h2{margin-bottom:15px}.rules-list{display:grid;gap:13px}.rule{display:flex;gap:11px;align-items:flex-start}.rule-icon{width:31px;height:31px;border-radius:8px;background:#eeedff;color:var(--purple);display:grid;place-items:center;flex-shrink:0;font-weight:750}.rule strong{font-size:14px;display:block;margin:0 0 2px}.rule p{font-size:13px}.room-loc{background:#f7f8fc;border-radius:10px;padding:15px;margin-top:15px;display:flex;gap:11px;color:var(--muted);font-size:14px;line-height:1.5}.room-loc strong{display:block;color:var(--ink)}.empty{text-align:center;padding:28px 16px;color:var(--muted);font-size:14px}.empty-icon{width:42px;height:42px;display:grid;place-items:center;border-radius:12px;background:#f1f0ff;color:var(--purple);font-size:23px;margin:0 auto 12px}.empty strong{display:block;font-size:15px;color:var(--ink);margin-bottom:5px}.banner{background:#fff8e9;border:1px solid #f1deb1;color:#8b601b;padding:13px 16px;border-radius:10px;margin-bottom:18px;font-size:14px;line-height:1.5;display:flex;align-items:center;justify-content:space-between;gap:14px}.banner .secondary{background:white}.record{padding:14px 0;border-top:1px solid var(--line);display:flex;align-items:center;gap:12px;justify-content:space-between;flex-wrap:wrap}.record:first-child{border-top:0}.record strong{font-size:15px;display:block}.record small{display:block;font-size:12px;color:var(--muted);margin-top:3px}.status{display:inline-block;background:#edf0f6;border-radius:6px;padding:5px 8px;font-weight:700;font-size:12px;color:#59677c}.status.good{background:#e4f5eb;color:#23754e}.status.wait{background:#fff2d9;color:#a26a12}.status.bad{background:#fce6e8;color:#a83b4a}.records-panel{padding:20px;margin-bottom:20px}.table-wrap{overflow:auto}.records-table{width:100%;border-collapse:collapse;font-size:14px;min-width:750px}.records-table th{text-align:left;color:var(--muted);font-size:12px;padding:12px 10px;border-bottom:1px solid var(--line);font-weight:700}.records-table td{padding:13px 10px;border-bottom:1px solid var(--line);vertical-align:top}.records-table td small{display:block;color:var(--muted);font-size:12px;margin-top:4px}.action-row{display:flex;gap:6px;flex-wrap:wrap}.action-row button{font-size:12px;padding:8px 9px}.filter-row{display:flex;gap:10px;align-items:center;margin:14px 0;flex-wrap:wrap}.filter-row input{flex:1;min-width:180px}.formrow{display:grid;grid-template-columns:1fr 1fr;gap:12px}.field{display:flex;flex-direction:column;gap:7px;margin:13px 0}.field label{font-weight:650;font-size:13px;color:#43506a}input,select{color:var(--ink);background:#fff;border:1px solid #d8deea;border-radius:8px;padding:11px 12px;width:100%}input:focus,select:focus{border-color:var(--purple);outline-color:#b9b3ff}.check{display:flex;gap:10px;align-items:flex-start;font-size:14px;line-height:1.5;color:#4b566b;margin:12px 0}.check input{width:17px;height:17px;flex-shrink:0;margin-top:3px}dialog{width:min(96vw,460px);border:0;padding:0;border-radius:17px;box-shadow:0 24px 90px #17203645;color:var(--ink)}dialog::backdrop{background:#17203666;backdrop-filter:blur(2px)}.dialog-body{padding:25px}.dialog-title{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}.dialog-title button{font-size:22px;color:var(--muted)}.dialog-actions{display:flex;justify-content:flex-end;gap:9px;margin-top:18px}.error{font-size:13px;color:#b03049;padding:10px 0;display:none}.toast{position:fixed;bottom:24px;right:24px;padding:14px 18px;border-radius:10px;color:white;background:#273a52;box-shadow:0 9px 30px #0002;z-index:10;max-width:90vw;font-size:14px}.toast.bad{background:#a83249}.auth-card{max-width:530px;margin:55px auto;padding:34px}.auth-card h1{margin:12px 0}.auth-card .primary{width:100%;display:block;text-align:center;margin-top:16px}.auth-card .secondary{width:100%;display:block;text-align:center;margin-top:12px}.auth-card p{font-size:15px}.tabs{display:flex;gap:8px}.tabs button{font-size:14px;border-radius:8px;padding:9px 12px;border:1px solid var(--line)}.tabs button.active{background:#edeaff;color:var(--purple);border-color:#d8d3ff}.subsection{margin-top:22px}.muted{color:var(--muted);font-size:13px}.hidden{display:none!important}footer{font-size:12px;color:#8792a4;text-align:center;margin-top:24px}.loader{padding:60px;text-align:center;color:var(--muted)}
@media(max-width:1050px){.layout{grid-template-columns:200px minmax(0,1fr)}aside{padding:20px 12px}.main{padding:25px 20px}.bottom{grid-template-columns:1fr}.summary>div{padding:12px}.metric-icon{width:32px;height:32px}.metric strong{font-size:18px}.metric span{font-size:12px}}
@media(max-width:700px){header{padding:0 14px;height:62px}.brand-name{font-size:12px}.brand-name small{display:none}.head-right{gap:10px}.profile strong,.profile small,.brand-line{display:none}.stafflink{font-size:12px}.layout{display:block}aside{padding:10px 14px;display:block;border-right:0;border-bottom:1px solid var(--line)}.room-mini,.nav-label,.side-foot{display:none}.nav{flex-direction:row;overflow:auto}.nav button{white-space:nowrap;padding:9px 12px;font-size:12px}.nav-icon{font-size:15px}.main{padding:19px 14px}.intro{flex-wrap:wrap;margin-bottom:18px}h1{font-size:26px}.intro p{font-size:14px}.summary{gap:7px}.summary>div{display:block;padding:10px}.metric-icon{display:none}.metric strong{font-size:17px}.metric span{font-size:11px}.calendar-head{padding:14px}.legend{padding:11px 14px;gap:10px}.calendar-scroll{max-height:480px}.calendar-grid{grid-template-columns:53px repeat(7,minmax(86px,1fr));min-width:655px}.bottom{margin-top:14px}.info{padding:16px}.auth-card{margin:25px 0;padding:23px}.formrow{grid-template-columns:1fr 1fr}.head-right .stafflink{max-width:98px}.banner{align-items:flex-start;flex-direction:column}.calendar-head h2{font-size:17px}}
body.signed-out header,body.signed-out aside{display:none}body.signed-out .layout{display:block;min-height:100vh;min-height:100dvh}body.signed-out .main{min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:24px}.login-square{width:min(100%,400px);padding:36px;text-align:center;border-radius:16px}.login-square .logo{font-size:38px;margin-bottom:18px}.login-square h1{font-size:25px;margin-bottom:8px}.login-square .primary,.login-square .secondary{display:block;width:100%;margin-top:12px}.login-square .primary{margin-top:26px}.login-square .muted{margin-top:19px}

.useful-links{display:grid;gap:10px;margin-top:18px}.useful-link{display:flex;gap:13px;align-items:center;padding:14px;border:1px solid var(--line);border-radius:10px;color:var(--ink)}.useful-link:hover{border-color:var(--purple)}.useful-link strong{display:block;font-size:15px}.useful-link small{display:block;color:var(--muted);font-size:13px;line-height:1.45;margin-top:4px}.app-icon{display:grid;place-items:center;min-width:42px;height:42px;border-radius:10px;color:var(--purple);background:#eeedff;font-size:23px}.external-icon{margin-left:auto;color:var(--muted)}[data-theme=dark] .app-icon{background:#373252;color:#c9c4ff}.theme-toggle{width:34px;height:34px;display:inline-grid;place-items:center;border:1px solid var(--line);border-radius:9px;font-size:21px;flex-shrink:0;background:transparent;color:var(--ink)}.theme-toggle:hover{background:#edf0f6}.login-square{position:relative}.login-theme{position:absolute;top:14px;right:14px}.activity-list{margin-top:18px}.key-state .record{padding:0}
:root[data-theme=dark]{color-scheme:dark;background:#111521;color:#eef1f8;--ink:#eef1f8;--muted:#a7afc2;--line:#30394a;--purple:#a6a0ff;--green:#1e443b;--greenText:#a9e6c8}
[data-theme=dark] header,[data-theme=dark] aside,[data-theme=dark] .panel,[data-theme=dark] .day-head,[data-theme=dark] .hours,[data-theme=dark] dialog,[data-theme=dark] .secondary,[data-theme=dark] .navbtn,[data-theme=dark] input,[data-theme=dark] select{background:#1a202e;color:var(--ink);border-color:var(--line)}
[data-theme=dark] .logo{color:var(--ink)}[data-theme=dark] .room-mini{background:#222a3a}[data-theme=dark] .nav button,[data-theme=dark] .field label,[data-theme=dark] .check{color:var(--muted)}[data-theme=dark] .nav button.on,[data-theme=dark] .nav button:hover,[data-theme=dark] .theme-toggle:hover,[data-theme=dark] .navbtn:hover,[data-theme=dark] .secondary:hover{background:#30354c;color:#c3bfff}
[data-theme=dark] .primary,[data-theme=dark] .room-icon{background:#5f55df;color:white}[data-theme=dark] .primary:hover{background:#776ce9}[data-theme=dark] .day-head.today strong,[data-theme=dark] .avatar,[data-theme=dark] .rules-trigger,[data-theme=dark] .rule-icon,[data-theme=dark] .empty-icon{background:#373252;color:#c9c4ff}
[data-theme=dark] .daycol{background:repeating-linear-gradient(to bottom,#171d2a 0,#171d2a 19px,#2b3344 19px,#2b3344 20px)}[data-theme=dark] .daycol:nth-child(odd){background:repeating-linear-gradient(to bottom,#1b2130 0,#1b2130 19px,#2b3344 19px,#2b3344 20px)}
[data-theme=dark] .cellblock.open{background:#20463b;color:#a3e7c7}[data-theme=dark] .cellblock.res{background:#572b3a;color:#ffd3d9}[data-theme=dark] .cellblock.own{background:#3a3464;color:#e5e1ff}[data-theme=dark] .swatch.open{background:#20463b}[data-theme=dark] .swatch.res{background:#572b3a}[data-theme=dark] .swatch.own{background:#3a3464}[data-theme=dark] .swatch.closed{background:#202738}[data-theme=dark] .selection{background:#7164ee75;color:white}[data-theme=dark] .slot-x{background:#10142180}[data-theme=dark] .slot-x:hover{background:#101421}
[data-theme=dark] .status{background:#343d50;color:#d5ddeb}[data-theme=dark] .status.good{background:#21463d;color:#b1ecd0}[data-theme=dark] .status.wait,[data-theme=dark] .banner{background:#402f24;color:#f5cb8d;border-color:#69513a}[data-theme=dark] .status.bad,[data-theme=dark] .danger{background:#512a38;color:#ffbcc8;border-color:#733d50}
[data-theme=dark] .rules-inline,[data-theme=dark] .room-loc{background:#242c3d}[data-theme=dark] .error{color:#ff9bab}[data-theme=dark] .calendar-scroll{scrollbar-color:#515b73 transparent}
</style></head><body class="signed-out">
<header><a class="brand" href="/"><div class="logo">1337</div><div class="brand-line"></div><div class="brand-name">Interview Rooms<small>Campus services</small></div></a><div class="head-right"><button id="theme-toggle" class="theme-toggle" type="button" onclick="toggleTheme()" aria-label="Switch color theme" title="Switch color theme">☾</button><button class="rules-trigger" type="button" aria-label="Room rules" title="Room rules" onclick="showRules()">!</button><a class="stafflink" id="modeLink" href="/staff">Staff portal</a><div class="profile" id="profile"></div></div></header>
<div class="layout"><aside><div class="room-mini"><div class="room-icon">▦</div><strong>Interview room</strong><small>Working Space<br>Opposite C4</small></div><div><div class="nav-label">Workspace</div><nav class="nav" id="nav"></nav></div><div class="side-foot">1337 · Bocal<br>Room reservation service<br><a href="#" id="signout" onclick="signOut(event)" style="color:var(--purple)">Sign out</a></div></aside><main class="main" id="main"><div class="loader">Loading room calendar…</div></main></div>
<dialog id="modal"><div class="dialog-body" id="modalbody"></div></dialog><div id="toast" class="toast hidden" role="status"></div>
<script>
const DEMO=__DEMO_MODE__;
function applyTheme(value){document.documentElement.dataset.theme=value;document.querySelectorAll('.theme-toggle').forEach(b=>{b.textContent=value==='dark'?'☀':'☾';b.setAttribute('aria-label',value==='dark'?'Switch to light mode':'Switch to dark mode');b.title=b.getAttribute('aria-label')})}
function toggleTheme(){const next=document.documentElement.dataset.theme==='dark'?'light':'dark';try{localStorage.setItem('room-theme',next)}catch{}applyTheme(next)}
let initialTheme='light';try{initialTheme=localStorage.getItem('room-theme')||'light'}catch{}applyTheme(initialTheme);

const $=id=>document.getElementById(id), esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])), staffMode=location.pathname==='/staff';
let session=null,week=null,calendar={slots:[],rows:[]},mine=[],staffData={rows:[]},view=staffMode?'records':'calendar',filter='',statusFilter='all',dateFilter='';
function plus(d,n){let a=new Date(d+'T12:00:00Z');a.setUTCDate(a.getUTCDate()+n);return a.toISOString().slice(0,10)}
function monday(d){return plus(d,-((new Date(d+'T12:00Z').getUTCDay()+6)%7))}
function fmt(d,opts){return new Intl.DateTimeFormat('en-GB',Object.assign({timeZone:'UTC'},opts)).format(new Date(d+'T12:00:00Z'))}
function range(d){let last=plus(d,6);return fmt(d,{day:'numeric',month:'short'})+' – '+fmt(last,{day:'numeric',month:'short',year:'numeric'})}
function clock(n){return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')}
function parseTime(t){let p=t.split(':').map(Number);return p[0]*60+p[1]}
function stamp(s){return s?new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Casablanca',dateStyle:'medium',timeStyle:'short'}).format(new Date(s)):'—'}
async function api(path,body){let r=await fetch('/api/'+path,body===undefined?{headers:{'X-Room-Portal':staffMode?'staff':'student'}}:{method:'POST',headers:{'Content-Type':'application/json','X-Room-Portal':staffMode?'staff':'student'},body:JSON.stringify(body)});let d=await r.json();if(!r.ok)throw Error(d.error||'Request failed');return d}
let timer;
function toast(msg,bad){let t=$('toast');t.textContent=msg;t.className='toast'+(bad?' bad':'');clearTimeout(timer);timer=setTimeout(()=>t.classList.add('hidden'),4200)}
function isOverdue(r){return Boolean(!r.cancelled_at&&r.collected_at&&!r.returned_at&&(r.day<session.today||(r.day===session.today&&r.end<=session.minute)))}
function status(r){if(r.cancelled_at)return ['Cancelled','bad'];if(r.returned_at)return ['Key returned','good'];if(r.collected_at)return isOverdue(r)?['Key overdue','bad']:['Key collected','wait'];if(r.day<session.today||(r.day===session.today&&r.end<=session.minute))return ['Past / no checkout','bad'];if(r.notified_at)return ['Bocal notified','good'];return ['Reserved','']}
function badge(r){let s=status(r);return '<span class="status '+s[1]+'">'+s[0]+'</span>'}
function modal(html){$('modalbody').innerHTML=html;$('modal').showModal()}
function closeModal(){$('modal').close()}
function signOut(e){e.preventDefault();if(DEMO){fetch('/api/demo-logout',{method:'POST'}).finally(()=>location.reload());return}fetch('/auth/42/logout',{method:'POST'}).finally(()=>location.assign('/'))}
async function demoSignIn(role){
 if((role==='staff')!==staffMode){sessionStorage.setItem('room-test-role',role);location.assign(role==='staff'?'/staff':'/');return}
 try{await api('demo-login',{role});location.reload()}catch(e){toast(e.message,true)}
}
function auth(){
 document.body.classList.add('signed-out');
 const errors={not_configured:'42 Intra sign-in is not configured yet.',invalid_state:'Your sign-in session expired. Please try again.',token_failed:'42 could not complete authentication. Please try again.',identity_failed:'We could not verify your Intra account.',campus_required:'This service is reserved for verified 1337 accounts.',staff_required:'This account is not verified as 1337 staff.',login_failed:'Sign-in could not be completed. Please try again.'};
 const error=errors[new URLSearchParams(location.search).get('auth_error')];
 const actions=DEMO?'<button class="primary" onclick="demoSignIn(\'student\')">Sign in as student</button><button class="secondary" onclick="demoSignIn(\'staff\')">Sign in as staff</button>':'<a class="primary" href="/auth/42/start" target="_top">Sign in as student</a><a class="secondary" href="/auth/42/start?role=staff" target="_top">Sign in as staff</a>';
 $('main').innerHTML='<div class="login-square panel"><button class="theme-toggle login-theme" type="button" onclick="toggleTheme()" aria-label="Switch color theme" title="Switch color theme">☾</button><div class="logo">1337</div><h1>Room reservations</h1>'+actions+(error?'<p class="muted">'+esc(error)+'</p>':'')+(DEMO?'<p class="muted">Private demo · Test accounts only</p>':'')+'</div>';
 applyTheme(document.documentElement.dataset.theme||'light');
 if(DEMO){let role=sessionStorage.getItem('room-test-role');sessionStorage.removeItem('room-test-role');if(role&&((role==='staff')===staffMode))demoSignIn(role)}
}
async function boot(){
 $('modeLink').textContent=staffMode?'Student portal':'Staff portal';$('modeLink').href=staffMode?'/':'/staff';
 try{session=await api('session');week=monday(session.today);await refresh();}catch(e){if(e.message.includes('Sign in'))auth();else $('main').innerHTML='<div class="auth-card panel"><h1>Unable to load</h1><p>'+esc(e.message)+'</p><button class="primary" onclick="location.reload()">Retry</button></div>'}
}
function menu(){let links=staffMode?[['records','≡','Reservation records'],['calendar','▦','Manage availability']]:[['calendar','▦','Room calendar'],['upcoming','◷','My upcoming bookings'],['mine','≡','Reservation history']];$('nav').innerHTML=links.map(x=>'<button class="'+(view===x[0]?'on':'')+'" onclick="navigate(\''+x[0]+'\')"><span class="nav-icon">'+x[1]+'</span>'+x[2]+'</button>').join('')+(staffMode?'':'<button type="button" onclick="showUsefulLinks()"><span class="nav-icon">↗</span>Other useful links</button>');}
function showUsefulLinks(){
 const items=[['✓','Attendo','Track attendance, campus meals and student updates.','https://attendo.1337.ma/'],['♙','Supervisor','Access the campus supervision portal.','https://supervisor.1337.ma/'],['🚌','Tobis','Reserve your seat on the campus bus.','https://tobis.1337.ma/']];
 modal('<div class="dialog-title"><h2>Other useful links</h2><button aria-label="Close" onclick="closeModal()">×</button></div><div class="useful-links">'+items.map(([icon,title,desc,url])=>'<a class="useful-link" href="'+url+'" target="_blank" rel="noopener noreferrer"><span class="app-icon" aria-hidden="true">'+icon+'</span><span><strong>'+title+'</strong><small>'+desc+'</small></span><span class="external-icon" aria-hidden="true">↗</span></a>').join('')+'</div>');
}
async function refresh(){
 session=await api('session');let me=session.me; document.body.classList.remove('signed-out');
 if(me){$('profile').innerHTML='<div class="avatar">'+esc(me.login.slice(0,1).toUpperCase())+'</div><div><strong>'+esc(me.login)+'</strong><small>'+esc(me.role==='staff'?'Bocal staff':'Student')+'</small></div>'}
 else $('profile').innerHTML='<div class="avatar">?</div>';
 if(staffMode&&me?.role!=='staff'){auth();return}
 if(staffMode&&me?.role==='staff'){staffData=await api('staff')}
 calendar=await api('calendar?from='+week);mine=(await api('mine')).rows;
 render()
}
function navigate(v){view=v;filter='';statusFilter='all';dateFilter='';render()}
function rules(){return '<div class="rules-list"><div class="rule"><span class="rule-icon">01</span><div><strong>Reserve in advance</strong><p>Book at least one calendar day in advance. The room is reserved on a first-come, first-served basis.</p></div></div><div class="rule"><span class="rule-icon">02</span><div><strong>Notify Bocal the day before</strong><p>Open My upcoming bookings and select “Notify Bocal” on the day before your interview. This records your notice for staff.</p></div></div><div class="rule"><span class="rule-icon">03</span><div><strong>Collect the key 30 minutes before</strong><p>Visit the Bocal with your booking and collect the key. Staff record the actual handover time.</p></div></div><div class="rule"><span class="rule-icon">04</span><div><strong>Return the key immediately afterward</strong><p>Return the key to Bocal as soon as your interview finishes. Staff record the return.</p></div></div></div>'}
function showRules(){modal('<div class="dialog-title"><h2>Interview room rules</h2><button aria-label="Close rules" onclick="closeModal()">×</button></div>'+rules()+'<div class="dialog-actions"><button class="primary" onclick="closeModal()">Got it</button></div>')}
function intro(title,subtitle,action){return (DEMO?'<div class="banner"><span><strong>Private test mode</strong> · Signed in as '+esc(session?.me?.login||'test account')+' · No real reservations.</span><a class="secondary" href="'+(staffMode?'/':'/staff')+'">Switch test account</a></div>':'')+'<div class="intro"><div><div class="eyebrow">'+(staffMode?'Bocal staff portal':'1337 · Campus services')+'</div><h1>'+title+'</h1><p>'+subtitle+'</p></div>'+(action||'')+'</div>'}
function empty(title,sub){return '<div class="empty"><div class="empty-icon">▦</div><strong>'+title+'</strong>'+sub+'</div>'}
function render(){menu();if(staffMode&&session.me?.role!=='staff')return;
 if(view==='rules'){$('main').innerHTML=intro('Room rules','Everything you need to know before your interview.')+'<div class="panel info">'+rules()+'<div class="room-loc">⌖ <div><strong>Interview Room · Working Space</strong>Opposite C4 · Collect and return the key at Bocal.</div></div></div>';return}
 if(view==='mine'||view==='upcoming'){renderMine(view==='upcoming');return}
 if(view==='records'){renderRecords();return}
 renderCalendar()
}
function canBook(){return session.me?.role==='student'&&!!session.me?.approved}
function renderCalendar(){
 const action=staffMode?'<button class="primary" onclick="openDialog(\'open\')">+ Open slots</button>' : '';
 let html=intro(staffMode?'Manage slots':'Interview room calendar',staffMode?'Open availability, manage bookings and keep the room running smoothly.':'Book an available time for your next interview at the Working Space.',action);
 if(!staffMode&&!session.me){auth();return;}
 else if(!staffMode&&!session.me?.approved)html+='<div class="banner">Your Intra login is awaiting Bocal approval. You can browse the schedule while you wait.</div>';
 html+='<section class="panel"><div class="calendar-head"><div class="cal-title"><h2>'+range(week)+'</h2><small>Weekly schedule · Casablanca time</small></div><div class="controls"><button class="secondary" onclick="goWeek(0)">Today</button><button class="navbtn" aria-label="Previous week" onclick="goWeek(-7)">‹</button><button class="navbtn" aria-label="Next week" onclick="goWeek(7)">›</button>'+(staffMode?'<button class="secondary" onclick="openDialog(\'close\')">Close slots</button>':'')+'</div></div><div class="legend"><span><i class="swatch open"></i>Available</span><span><i class="swatch res"></i>Reserved</span><span><i class="swatch own"></i>My reservation</span><span><i class="swatch closed"></i>Unavailable</span></div><div class="calendar-scroll" id="scroll"><div class="calendar-grid"><div class="day-head zone">UTC'+esc(new Intl.DateTimeFormat('en',{timeZone:'Africa/Casablanca',timeZoneName:'shortOffset'}).formatToParts(new Date()).find(x=>x.type==='timeZoneName')?.value.replace('GMT','')||'')+'</div>';
 let days=Array.from({length:7},(_,i)=>plus(week,i));
 for(let day of days)html+='<div class="day-head '+(day===session.today?'today':'')+'">'+fmt(day,{weekday:'short'})+'<strong>'+fmt(day,{day:'numeric'})+'</strong></div>';
 html+='<div class="hours">'+Array.from({length:24},(_,i)=>'<div class="hour">'+clock(i*60)+'</div>').join('')+'</div>';
 for(let day of days){let booked=calendar.rows.filter(r=>r.day===day), free=calendar.slots.filter(s=>s.day===day&&(staffMode||day>session.today)&&!booked.some(r=>r.start<=s.minute&&r.end>s.minute)).map(s=>s.minute).sort((a,b)=>a-b), blocks=[];
 for(let m of free){let last=blocks.at(-1);if(last&&last.end===m)last.end=m+15;else blocks.push({start:m,end:m+15})}
 html+='<div class="daycol '+(day<session.today?'past':(staffMode||day>session.today?'selectable':''))+'" data-day="'+day+'" aria-label="'+day+'">';
 for(let b of blocks)html+=block(day,b,'open','Available');
 for(let b of booked){let r=staffMode?staffData.rows.find(r=>r.day===day&&r.start===b.start&&r.end===b.end&&!r.cancelled_at):mine.find(r=>r.id===b.own_id);html+=block(day,b,b.own_id?'own':'res',staffMode&&r?'Reserved · '+esc(r.login):(b.own_id?'My reservation':'Reserved'),r)}
 if(day===session.today)html+='<div class="nowline" style="top:'+(session.minute/15*20)+'px"></div>';
 html+='</div>'}
 html+='</div></div><div class="hint">'+(staffMode?'Click and drag to open a time range. Use the × button on a slot to close availability or cancel a reservation.':'Click and drag across green availability to select an interview range. Red means reserved by another student. Use × to cancel your own future reservation.')+'</div></section>';
 let prev=$('scroll')?.scrollTop;$('main').innerHTML=html;$('scroll').scrollTop=prev??(8*80);attachGrid();
}
function block(day,b,type,label,record){
 let h=(b.end-b.start)/15*20, top=b.start/15*20, visible=h>=38;
 let future=day>session.today||(day===session.today&&b.start>session.minute), action='';
 if(future&&type==='open'&&staffMode)action='<button type="button" class="slot-x" aria-label="Close available slot '+day+' '+clock(b.start)+' to '+clock(b.end)+'" title="Close available slot" onclick="confirmCloseSlot(\''+day+'\','+b.start+','+b.end+');event.stopPropagation()">×</button>';
 else if(future&&record&&!record.cancelled_at&&!record.collected_at&&(staffMode||b.own_id))action='<button type="button" class="slot-x" aria-label="Cancel reservation '+day+' '+clock(b.start)+' to '+clock(b.end)+'" title="Cancel reservation" onclick="confirmCancel(\''+esc(record.id)+'\');event.stopPropagation()">×</button>';
 return '<div class="cellblock '+type+(action?' has-x':'')+'" data-type="'+type+'" data-start="'+b.start+'" data-end="'+b.end+'" style="top:'+top+'px;height:'+Math.max(18,h-2)+'px" title="'+label+' · '+clock(b.start)+' – '+clock(b.end)+'">'+label+(visible?'<span>'+clock(b.start)+'–'+clock(b.end)+'</span>':'')+action+'</div>';
}
function confirmCloseSlot(day,start,end){
 modal('<div class="dialog-title"><h2>Close available slot?</h2><button aria-label="Close" onclick="closeModal()">×</button></div><p>'+esc(day)+' · '+clock(start)+'–'+clock(end)+'. This time will no longer be available to students.</p><div class="dialog-actions"><button class="secondary" onclick="closeModal()">Keep slot</button><button class="danger" onclick="closeSlot(\''+day+'\','+start+','+end+')">Close slot</button></div>');
}
async function closeSlot(day,start,end){try{await api('close',{day,start,end});closeModal();await refresh();toast('Availability closed.')}catch(e){toast(e.message,true)}}

function attachGrid(){
 let drag=null;
 for(let col of document.querySelectorAll('.daycol')){
 col.addEventListener('pointerdown',e=>{if(e.button!==0||e.target.closest('.slot-x'))return;let day=col.dataset.day,type=e.target.closest('.cellblock')?.dataset.type;if(type==='res'||type==='own')return;if(!staffMode&&type!=='open')return;if(day<session.today||(!staffMode&&day===session.today)){if(!staffMode)toast('Same-day reservations are not allowed.',true);return}let m=Math.max(0,Math.min(1425,Math.floor((e.clientY-col.getBoundingClientRect().top)/20)*15));let clicked=e.target.closest('.cellblock');let lo=staffMode?0:Number(clicked.dataset.start),hi=staffMode?1440:Number(clicked.dataset.end);m=Math.max(lo,Math.min(hi-15,m));drag={col,day,start:m,end:m+15,y:e.clientY,lo,hi};if(e.pointerType==='mouse'){e.preventDefault();col.setPointerCapture(e.pointerId);let s=document.createElement('div');s.className='selection';col.appendChild(s);drag.el=s;draw()}});
 col.addEventListener('pointermove',e=>{if(!drag||drag.col!==col||!drag.el)return;let m=Math.max(0,Math.min(1425,Math.floor((e.clientY-col.getBoundingClientRect().top)/20)*15));m=Math.max(drag.lo,Math.min(drag.hi-15,m));drag.end=m+15;draw()});
 col.addEventListener('pointerup',e=>{if(!drag||drag.col!==col)return;let d=drag;drag=null;d.el?.remove();if(e.pointerType!=='mouse'&&Math.abs(e.clientY-d.y)>12)return;let s=Math.min(d.start,d.end-15),end=Math.max(d.start+15,d.end);if(!staffMode&&!canBook()){reserveClick();return}openDialog(staffMode?'open':'book',d.day,s,end)});
 col.addEventListener('pointercancel',()=>{drag?.el?.remove();drag=null});
 }
 function draw(){let s=Math.min(drag.start,drag.end-15),end=Math.max(drag.start+15,drag.end);drag.el.style.top=(s/15*20)+'px';drag.el.style.height=((end-s)/15*20)+'px';drag.el.textContent=clock(s)+' – '+clock(end)+' · '+(end-s)+' min'}
}
async function goWeek(n){week=n?plus(week,n):monday(session.today);try{calendar=await api('calendar?from='+week);renderCalendar()}catch(e){toast(e.message,true)}}
function reserveClick(){if(!session.me){auth();return}if(!canBook()){toast('Bocal approval is required before booking.',true);return}openDialog('book')}
function openDialog(kind,day,start,end){
 if(kind==='book'&&!canBook())return reserveClick();
 day=day||plus(session.today,1);start=start??9*60;end=end??start+45;
 const title=kind==='open'?'Open availability':kind==='close'?'Close availability':'Reserve interview room';
 modal('<div class="dialog-title"><h2>'+title+'</h2><button aria-label="Close" onclick="closeModal()">×</button></div><p>'+(kind==='book'?'Pick a date, start time and interview duration.':'Select the date and time range to '+(kind==='open'?'make available.':'remove from the calendar.'))+'</p><form id="slotform"><div class="field"><label for="day">Date</label><input id="day" type="date" required min="'+(kind==='book'?plus(session.today,1):session.today)+'" value="'+day+'"></div><div class="formrow"><div class="field"><label for="start">Start time</label><select id="start">'+times(start,false)+'</select></div><div class="field"><label for="end">End time</label><select id="end">'+times(end,true)+'</select></div></div><p id="duration" class="muted"></p>'+(kind==='book'?'<div class="check"><input type="checkbox" id="agree" required><label for="agree">I agree to the room rules.</label><button type="button" class="rules-trigger" title="Show room rules" aria-label="Show room rules" onclick="document.getElementById(\'dialogrules\').classList.toggle(\'hidden\')">!</button></div><div class="rules-inline hidden" id="dialogrules">'+rules()+'</div>':'')+'<div class="error" id="sloterr"></div><div class="dialog-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button type="submit" class="primary">'+(kind==='book'?'Confirm reservation':kind==='open'?'Open slots':'Close slots')+'</button></div></form>');
 function duration(){let n=Number($('end').value)-Number($('start').value);$('duration').textContent=n>0?'Duration: '+n+' minutes':'End time must be after start.'}
 $('start').onchange=duration;$('end').onchange=duration;duration();
 $('slotform').onsubmit=async e=>{e.preventDefault();let btn=e.target.querySelector('[type=submit]');btn.disabled=true;try{await api(kind,{day:$('day').value,start:Number($('start').value),end:Number($('end').value),agree:$('agree')?.checked===true});week=monday($('day').value);closeModal();await refresh();toast(kind==='book'?'Reservation confirmed.':kind==='open'?'Availability opened.':'Availability closed.')}catch(err){$('sloterr').textContent=err.message;$('sloterr').style.display='block';btn.disabled=false}};
}
function times(selected,isEnd){let a=[];for(let m=isEnd?15:0;m<=(isEnd?1440:1425);m+=15)a.push('<option value="'+m+'" '+(m===selected?'selected':'')+'>'+clock(m)+'</option>');return a.join('')}
function notifyButton(r){let can=session.today===plus(r.day,-1)&&!r.notified_at&&!r.cancelled_at;return !r.notified_at&&!r.cancelled_at?'<button class="secondary" '+(can?'':'disabled title="Available the day before your interview"')+' onclick="perform(\'notify\',\''+esc(r.id)+'\')">Notify Bocal</button>':''}
function cancelButton(r){return !r.cancelled_at&&!r.collected_at&&(r.day>session.today||(r.day===session.today&&r.start>session.minute))?'<button class="danger" onclick="confirmCancel(\''+esc(r.id)+'\')">Cancel</button>':''}
function upcoming(){let rows=(staffMode?staffData.rows.filter(r=>r.notified_at&&!r.cancelled_at&&!r.returned_at):mine.filter(r=>!r.cancelled_at&&r.day>=session.today)).sort((a,b)=>(a.day+a.start).localeCompare(b.day+b.start)).slice(0,3);
 return rows.length?rows.map(r=>'<div class="record"><div><strong>'+fmt(r.day,{weekday:'short',day:'numeric',month:'short'})+' · '+clock(r.start)+'–'+clock(r.end)+'</strong><small>'+(staffMode?esc(r.login):'Interview room')+' · '+(r.end-r.start)+' min</small></div>'+badge(r)+'</div>').join(''):empty(staffMode?'No upcoming handovers':'No upcoming reservations',staffMode?'Notified bookings will appear here.':'Select an available time on the calendar.');
}
function renderMine(upcomingOnly=false){let rows=upcomingOnly?mine.filter(r=>!r.cancelled_at&&(r.day>session.today||(r.day===session.today&&r.end>session.minute))).sort((a,b)=>a.day.localeCompare(b.day)||a.start-b.start):mine;
 $('main').innerHTML=intro(upcomingOnly?'My upcoming bookings':'Reservation history',upcomingOnly?'Manage your upcoming interviews and Bocal notifications.':'Review your current and past bookings, notifications and key handovers.')+'<section class="panel records-panel">'+(rows.length?rows.map(r=>'<div class="record"><div><strong>'+fmt(r.day,{weekday:'short',day:'numeric',month:'long',year:'numeric'})+' · '+clock(r.start)+'–'+clock(r.end)+'</strong><small>'+(r.end-r.start)+' min · Booked '+stamp(r.created_at)+'</small><small>Bocal notice: '+stamp(r.notified_at)+' · Key collection: '+stamp(r.collected_at)+' · Return: '+stamp(r.returned_at)+'</small></div><div class="action-row">'+badge(r)+notifyButton(r)+cancelButton(r)+'</div></div>').join(''):empty(upcomingOnly?'No upcoming bookings':'No reservations yet',upcomingOnly?'Select available time on the calendar.':'Your bookings and key records will appear here.'))+'</section><button class="primary" onclick="navigate(\'calendar\')">View calendar</button>';
}
function confirmCancel(id){modal('<div class="dialog-title"><h2>Cancel reservation?</h2><button onclick="closeModal()">×</button></div><p>This releases the time for another student. Your cancellation remains in staff records.</p><div class="dialog-actions"><button class="secondary" onclick="closeModal()">Keep reservation</button><button class="danger" onclick="closeModal();perform(\'cancel\',\''+id+'\')">Cancel reservation</button></div>')}
async function perform(path,id){try{await api(path,{id});await refresh();toast(path==='notify'?'Bocal has been notified.':path==='cancel'?'Reservation cancelled.':path==='collect'?'Key collection recorded.':'Key return recorded.')}catch(e){toast(e.message,true)}}
function renderRecords(){
 $('main').innerHTML=intro('Reservation records','Complete Bocal-only records of all bookings, notifications, key handovers and cancellations.')+keyState()+'<section class="panel records-panel"><h2>All reservations</h2><div class="filter-row"><input id="search" placeholder="Search by Intra login or date" value="'+esc(filter)+'"><select id="statusfilter" style="width:auto"><option value="all">All statuses</option><option value="active">Active</option><option value="notified">Notified Bocal</option><option value="notice">Awaiting notice</option><option value="collected">Key collected</option><option value="overdue">Key overdue</option><option value="returned">Key returned</option><option value="cancelled">Cancelled</option></select><input type="date" id="datefilter" aria-label="Filter by interview date" style="flex:0 1 155px;min-width:145px" value="'+esc(dateFilter)+'"><button class="secondary" onclick="exportCSV()">Export CSV</button></div><div id="rows"></div></section>';
 $('search').oninput=e=>{filter=e.target.value;tableRows()};$('statusfilter').value=statusFilter;$('statusfilter').onchange=e=>{statusFilter=e.target.value;tableRows()};$('datefilter').onchange=e=>{dateFilter=e.target.value;tableRows()};tableRows();
}
function filtered(){let f=filter.toLowerCase();return staffData.rows.filter(r=>(r.login.toLowerCase().includes(f)||r.day.includes(f))&&(!dateFilter||r.day===dateFilter)&&(statusFilter==='all'||(statusFilter==='cancelled'&&r.cancelled_at)||(statusFilter==='overdue'&&isOverdue(r))||(statusFilter==='notified'&&r.notified_at&&!r.cancelled_at)||(statusFilter==='notice'&&!r.notified_at&&!r.cancelled_at)||(statusFilter==='returned'&&r.returned_at)||(statusFilter==='collected'&&r.collected_at&&!r.returned_at)||(statusFilter==='active'&&!r.cancelled_at&&!r.returned_at)))}
function tableRows(){let rows=filtered(),outstanding=staffData.rows.some(r=>r.collected_at&&!r.returned_at&&!r.cancelled_at);$('rows').innerHTML=rows.length?'<div class="table-wrap"><table class="records-table"><thead><tr><th>Student</th><th>Interview</th><th>Status</th><th>Booked / notified</th><th>Key collection / return</th><th>Actions</th></tr></thead><tbody>'+rows.map(r=>'<tr><td><strong>'+esc(r.login)+'</strong><small>'+esc(r.email)+'</small></td><td>'+esc(r.day)+'<small>'+clock(r.start)+'–'+clock(r.end)+' · '+(r.end-r.start)+' min</small></td><td>'+badge(r)+(r.cancelled_at?'<small>'+stamp(r.cancelled_at)+'</small>':'')+'</td><td>'+stamp(r.created_at)+'<small>Notice: '+stamp(r.notified_at)+'</small></td><td>'+stamp(r.collected_at)+(r.collector_login?'<small>By '+esc(r.collector_login)+'</small>':'')+'<small>Return: '+stamp(r.returned_at)+(r.returner_login?' · '+esc(r.returner_login):'')+'</small></td><td><div class="action-row">'+(!r.cancelled_at&&!r.collected_at?'<button class="secondary" '+(!outstanding&&r.notified_at&&r.day===session.today&&session.minute>=Math.max(0,r.start-30)&&session.minute<r.end?'':'disabled')+' onclick="perform(\'collect\',\''+r.id+'\')">Collect key</button>':'')+(r.collected_at&&!r.returned_at?'<button class="primary" onclick="perform(\'return\',\''+r.id+'\')">Return key</button>':'')+cancelButton(r)+'<button class="secondary" onclick="recordActivity(\''+esc(r.id)+'\')">Activity</button></div></td></tr>').join('')+'</tbody></table></div>':empty('No matching reservations','Records appear whenever students reserve the room.')}
function exportCSV(){const csv=val=>'"'+String(val??'').replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';let data=[['login','email','date','start','end','booked_at','notified_at','collected_at','collected_by','returned_at','returned_by','cancelled_at','cancelled_by'],...filtered().map(r=>[r.login,r.email,r.day,clock(r.start),clock(r.end),r.created_at,r.notified_at,r.collected_at,r.collector_login,r.returned_at,r.returner_login,r.cancelled_at,r.canceller_login])].map(r=>r.map(csv).join(',')).join('\n');let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'text/csv'}));a.download='1337-interview-room-records.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
function keyState(){
 const outstanding=staffData.rows.find(r=>r.collected_at&&!r.returned_at&&!r.cancelled_at);
 return '<section class="panel records-panel key-state"><div class="record"><div><span class="status '+(outstanding?(isOverdue(outstanding)?'bad':'wait'):'good')+'">'+(outstanding?(isOverdue(outstanding)?'Key overdue':'Key checked out'):'Key available')+'</span><strong style="margin-top:8px">'+(outstanding?esc(outstanding.login):'At Bocal')+'</strong><small>'+(outstanding?'Interview: '+esc(outstanding.day)+' · '+clock(outstanding.start)+'–'+clock(outstanding.end)+' · Collected '+stamp(outstanding.collected_at):'No outstanding key handover.')+'</small></div>'+(outstanding?'<button class="primary" onclick="perform(\'return\',\''+esc(outstanding.id)+'\')">Record key return</button>':'')+'</div></section>';
}
function recordActivity(id){
 const r=staffData.rows.find(x=>x.id===id);if(!r)return;
 const events=[[r.created_at,'Reservation created',r.login],[r.notified_at,'Bocal notified',r.login],[r.collected_at,'Key collected',r.collector_login||'Staff (not recorded)'],[r.returned_at,'Key returned',r.returner_login||'Staff (not recorded)'],[r.cancelled_at,'Reservation cancelled',r.canceller_login||'Not recorded']].filter(e=>e[0]).sort((a,b)=>a[0].localeCompare(b[0]));
 modal('<div class="dialog-title"><h2>Reservation activity</h2><button aria-label="Close" onclick="closeModal()">×</button></div><p>'+esc(r.login)+' · '+esc(r.day)+' · '+clock(r.start)+'–'+clock(r.end)+'</p><div class="activity-list">'+events.map(e=>'<div class="record"><div><strong>'+esc(e[1])+'</strong><small>'+stamp(e[0])+' · '+esc(e[2])+'</small></div></div>').join('')+'</div>');
}
boot();
setInterval(()=>{if(!$('modal').open&&session&&(view==='calendar'&&$('scroll')||staffMode&&view==='records'))refresh().catch(()=>{})},60000);
</script></body></html>`;
