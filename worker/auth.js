import { now, fail, demo, configured } from './core.js';

const SESSION_COOKIE='__Host-reservation42', STATE_COOKIE='__Host-reservation-state', PORTAL_COOKIE='__Host-reservation-portal';
const cookie=(req,name)=>(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)||'';
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const sha=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),x=>x.toString(16).padStart(2,'0')).join('');
const setCookie=(name,value,age)=>name+'='+value+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Lax';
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


export { oauth, demoLogin, identity };
