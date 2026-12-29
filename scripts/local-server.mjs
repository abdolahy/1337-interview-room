import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import worker from '../worker/index.js';

// Local review adapter. Never expose this server beyond loopback.
const port=Number(process.env.PORT||3000);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('PORT must be between 1024 and 65535.');
const dataDir=new URL('../.data/',import.meta.url);
mkdirSync(dataDir,{recursive:true});
const db=new DatabaseSync(fileURLToPath(new URL('review.sqlite',dataDir)));
db.exec('PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS _local_migrations (name TEXT PRIMARY KEY);');
const migrations=new URL('../drizzle/',import.meta.url);
for(const name of readdirSync(migrations).filter(x=>x.endsWith('.sql')).sort()){
 if(db.prepare('SELECT 1 FROM _local_migrations WHERE name=?').get(name))continue;
 db.exec('BEGIN');
 try{db.exec(readFileSync(new URL(name,migrations),'utf8'));db.prepare('INSERT INTO _local_migrations VALUES (?)').run(name);db.exec('COMMIT');}
 catch(e){db.exec('ROLLBACK');throw e;}
}
function makeStatement(statement,args){
 const st=db.prepare(statement);
 return {async first(){return st.get(...args)||null},async all(){return{results:st.all(...args)}},async run(){const r=st.run(...args);return{meta:{changes:Number(r.changes)}}}};
}
const DB={prepare(statement){return{bind(...args){return makeStatement(statement,args)}}},async batch(statements){db.exec('BEGIN');try{const results=[];for(const statement of statements)results.push(await statement.run());db.exec('COMMIT');return results}catch(e){db.exec('ROLLBACK');throw e}}};
const env={DB,DEMO_MODE:'1',INITIAL_STAFF_EMAIL:'reviewer@example.invalid'};
if(!db.prepare("SELECT 1 FROM profiles WHERE uid='demo:sample'").get()){
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Casablanca',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const tomorrow=new Date(Date.parse(today+'T12:00:00Z')+86400000).toISOString().slice(0,10);
 const ts=new Date().toISOString();
 db.exec('BEGIN');
 try{
  for(const [uid,login,role] of [['demo:staff','teststaff','staff'],['demo:student','teststudent','student'],['demo:sample','sample_student','student']]){
   db.prepare('INSERT OR IGNORE INTO profiles(uid,email,login,intra_login,role,approved,created_at) VALUES(?,?,?,?,?,1,?)').run(uid,login+'@example.invalid',uid,login,role,ts);
  }
  for(let minute=9*60;minute<12*60;minute+=15)db.prepare('INSERT OR IGNORE INTO demo_availability(day,minute) VALUES(?,?)').run(tomorrow,minute);
  db.prepare('INSERT INTO demo_reservations(id,uid,day,start,end,created_at) VALUES(?,?,?,?,?,?)').run('sample-booking','demo:sample',tomorrow,10*60,10*60+45,ts);
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
const server=http.createServer(async (incoming,outgoing)=>{
 try{
  const host=incoming.headers.host;
  if(host!=='localhost:'+port&&host!=='127.0.0.1:'+port){outgoing.writeHead(403);outgoing.end('Local review only.');return;}
  const origin='http://'+host,headers=new Headers();
  for(const [key,value] of Object.entries(incoming.headers)){
   if(value===undefined)continue;
   if(key.startsWith('oai-authenticated-'))continue;
   headers.set(key,Array.isArray(value)?value.join(', '):value);
  }
  // Local-only simulated identity; the production Worker never trusts browser-supplied identities.
  headers.set('oai-authenticated-user-id','local-reviewer');
  headers.set('oai-authenticated-user-email','reviewer@example.invalid');
  // The review adapter is HTTP loopback only. Map local cookies back to their production names.
  if(headers.has('cookie'))headers.set('cookie',headers.get('cookie').replace(/\blocal-reservation/g,'__Host-reservation'));
  const chunks=[];let bytes=0;for await(const chunk of incoming){bytes+=chunk.length;if(bytes>1024*1024){outgoing.writeHead(413);outgoing.end('Request too large');return;}chunks.push(chunk);}
  const method=incoming.method||'GET';
  const request=new Request(new URL(incoming.url,origin),{method,headers,...(!['GET','HEAD'].includes(method)?{body:Buffer.concat(chunks)}:{})});
  const response=await worker.fetch(request,env);
  outgoing.statusCode=response.status;
  for(const [key,value] of response.headers)if(key!=='set-cookie')outgoing.setHeader(key,value);
  const cookies=response.headers.getSetCookie().map(value=>value.replace(/^__Host-reservation/,'local-reservation').replace(/; Secure(?=;|$)/g,''));
  if(cookies.length)outgoing.setHeader('Set-Cookie',cookies);
  outgoing.end(Buffer.from(await response.arrayBuffer()));
 }catch(error){console.error(error.message);outgoing.writeHead(500);outgoing.end('Local review error');}
});
server.listen(port,'127.0.0.1',()=>console.log('1337 Reservations review is running at http://localhost:'+port+' (demo only).'));
