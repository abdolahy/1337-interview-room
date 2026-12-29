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
function stamp(s){return s?new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Casablanca',dateStyle:'medium',timeStyle:'short'}).format(new Date(s)):'—'}
async function api(path,body){let r=await fetch('/api/'+path,body===undefined?{headers:{'X-Room-Portal':staffMode?'staff':'student'}}:{method:'POST',headers:{'Content-Type':'application/json','X-Room-Portal':staffMode?'staff':'student'},body:JSON.stringify(body)});let d=await r.json();if(!r.ok)throw Error(d.error||'Request failed');return d}
let timer;
function toast(msg,bad){let t=$('toast');t.textContent=msg;t.className='toast'+(bad?' bad':'');clearTimeout(timer);timer=setTimeout(()=>t.classList.add('hidden'),4200)}
function isPast(r){return r.day<session.today||(r.day===session.today&&r.end<=session.minute)}
function status(r){if(r.cancelled_at)return ['Cancelled','bad'];if(isPast(r))return ['Past interview',''];if(r.collected_at)return ['Key collected','good'];return ['Reserved','']}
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
 try{session=await api('session');week=monday(session.today);await refresh();}catch(e){if(e.message.includes('Sign in'))auth();else $('main').innerHTML='<div class="auth-card panel"><h1>Unable to load</h1><p>'+esc(e.message)+'</p><button class="primary" onclick="location.reload()">Retry</button></div>'}
}
function menu(){let links=staffMode?[['records','≡','Reservation records']]:[['calendar','▦','Room calendar'],['mine','◷','My bookings']];$('nav').innerHTML=links.map(x=>'<button class="'+(view===x[0]?'on':'')+'" onclick="navigate(\''+x[0]+'\')"><span class="nav-icon">'+x[1]+'</span>'+x[2]+'</button>').join('')+(staffMode?'':'<button type="button" onclick="showUsefulLinks()"><span class="nav-icon">↗</span>Other useful links</button>');}
function showUsefulLinks(){
 const items=[['✓','Attendo','Track attendance, campus meals and student updates.','https://attendo.1337.ma/'],['♙','Supervisor','Access the campus supervision portal.','https://supervisor.1337.ma/'],['🚌','Tobis','Reserve your seat on the campus bus.','https://tobis.1337.ma/']];
 modal('<div class="dialog-title"><h2>Other useful links</h2><button aria-label="Close" onclick="closeModal()">×</button></div><div class="useful-links">'+items.map(([icon,title,desc,url])=>'<a class="useful-link" href="'+url+'" target="_blank" rel="noopener noreferrer"><span class="app-icon" aria-hidden="true">'+icon+'</span><span><strong>'+title+'</strong><small>'+desc+'</small></span><span class="external-icon" aria-hidden="true">↗</span></a>').join('')+'</div>');
}
async function refresh(){
 session=await api('session');let me=session.me; document.body.classList.remove('signed-out');
 if(me){$('profile').innerHTML='<details class="profile-menu" id="profile-menu"><summary aria-label="Account menu for '+esc(me.login)+'"><div class="avatar">'+esc(me.login.slice(0,1).toUpperCase())+'</div><div><strong>'+esc(me.login)+'</strong><small>'+esc(me.role==='staff'?'Bocal staff':'Student')+'</small></div><span class="profile-chevron" aria-hidden="true">⌄</span></summary><div class="profile-dropdown"><button type="button" onclick="signOut(event)"><span class="logout-icon" aria-hidden="true">⎋</span> Sign out</button></div></details>'}
 else $('profile').innerHTML='<div class="avatar">?</div>';
 if(staffMode&&me?.role!=='staff'){auth();return}
 if(staffMode&&me?.role==='staff'){staffData=await api('staff')}
 else{calendar=await api('calendar?from='+week);mine=(await api('mine')).rows;}
 render()
}
function navigate(v){view=v;filter='';statusFilter='all';dateFilter='';render()}
function rules(){return '<div class="rules-list"><div class="rule"><span class="rule-icon">01</span><div><strong>Reserve in advance</strong><p>Book at least one calendar day in advance. The room is reserved on a first-come, first-served basis.</p></div></div><div class="rule"><span class="rule-icon">02</span><div><strong>Bocal notification</strong><p>Bocal is notified automatically when you reserve.</p></div></div><div class="rule"><span class="rule-icon">03</span><div><strong>Collect the key 30 minutes before</strong><p>Visit the Bocal with your booking and collect the key. Staff record the actual handover time.</p></div></div><div class="rule"><span class="rule-icon">04</span><div><strong>Return the key immediately afterward</strong><p>Return the key to Bocal as soon as your interview finishes. Return the key to Bocal immediately.</p></div></div></div>'}
function showRules(){modal('<div class="dialog-title"><h2>Interview room rules</h2><button aria-label="Close rules" onclick="closeModal()">×</button></div>'+rules()+'<div class="dialog-actions"><button class="primary" onclick="closeModal()">Got it</button></div>')}
function intro(title,subtitle=''){return (DEMO?'<div class="demo-note">Test mode · No real reservations</div>':'')+'<div class="intro"><div><h1>'+title+'</h1>'+(subtitle?'<p>'+subtitle+'</p>':'')+'</div></div>'}
function empty(title,sub){return '<div class="empty"><div class="empty-icon">▦</div><strong>'+title+'</strong>'+sub+'</div>'}
function render(){menu();if(staffMode){if(session.me?.role==='staff')renderRecords();return;}
 if(view==='mine'){renderMine();return}
 renderCalendar()
}
function canBook(){return session.me?.role==='student'&&!!session.me?.approved}
function renderCalendar(){
 let html=intro('Room calendar');
 if(!staffMode&&!session.me){auth();return;}
 else if(!staffMode&&!session.me?.approved)html+='<div class="banner">Your Intra login is awaiting Bocal approval. You can browse the schedule while you wait.</div>';
 html+='<section class="panel"><div class="calendar-head"><div class="cal-title"><h2>'+range(week)+'</h2><small>Weekly schedule · Casablanca time</small></div><div class="controls"><button class="secondary" onclick="goWeek(0)">Today</button><button class="navbtn" aria-label="Previous week" onclick="goWeek(-7)">‹</button><button class="navbtn" aria-label="Next week" onclick="goWeek(7)">›</button>'+'</div></div><div class="legend"><span><i class="swatch open"></i>Available</span><span><i class="swatch res"></i>Reserved</span><span><i class="swatch own"></i>My reservation</span><span><i class="swatch closed"></i>Unavailable</span></div><div class="calendar-scroll" id="scroll"><div class="calendar-grid"><div class="day-head zone">UTC'+esc(new Intl.DateTimeFormat('en',{timeZone:'Africa/Casablanca',timeZoneName:'shortOffset'}).formatToParts(new Date()).find(x=>x.type==='timeZoneName')?.value.replace('GMT','')||'')+'</div>';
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
 html+='</div></div><div class="hint">'+('Click and drag across green availability to select an interview range. Red means reserved by another student. Use × to cancel your own future reservation.')+'</div></section>';
 let prev=$('scroll')?.scrollTop;$('main').innerHTML=html;$('scroll').scrollTop=prev??(8*80);attachGrid();
}
function block(day,b,type,label,record){
 let h=(b.end-b.start)/15*20, top=b.start/15*20, visible=h>=38;
 let future=day>session.today||(day===session.today&&b.start>session.minute), action='';
 if(future&&record&&!record.cancelled_at&&!record.collected_at&&(staffMode||b.own_id))action='<button type="button" class="slot-x" aria-label="Cancel reservation '+day+' '+clock(b.start)+' to '+clock(b.end)+'" title="Cancel reservation" onclick="confirmCancel(\''+esc(record.id)+'\');event.stopPropagation()">×</button>';
 return '<div class="cellblock '+type+(action?' has-x':'')+'" data-type="'+type+'" data-start="'+b.start+'" data-end="'+b.end+'" style="top:'+top+'px;height:'+Math.max(18,h-2)+'px" title="'+label+' · '+clock(b.start)+' – '+clock(b.end)+'">'+label+(visible?'<span>'+clock(b.start)+'–'+clock(b.end)+'</span>':'')+action+'</div>';
}
function attachGrid(){
 let drag=null;
 for(let col of document.querySelectorAll('.daycol')){
 col.addEventListener('pointerdown',e=>{if(e.button!==0||e.target.closest('.slot-x'))return;let day=col.dataset.day,type=e.target.closest('.cellblock')?.dataset.type;if(type==='res'||type==='own')return;if(!staffMode&&type!=='open')return;if(day<session.today||(!staffMode&&day===session.today)){if(!staffMode)toast('Same-day reservations are not allowed.',true);return}let m=Math.max(0,Math.min(1425,Math.floor((e.clientY-col.getBoundingClientRect().top)/20)*15));let clicked=e.target.closest('.cellblock');let lo=staffMode?0:Number(clicked.dataset.start),hi=staffMode?1440:Number(clicked.dataset.end);m=Math.max(lo,Math.min(hi-15,m));drag={col,day,start:m,end:m+15,y:e.clientY,lo,hi};if(e.pointerType==='mouse'){e.preventDefault();col.setPointerCapture(e.pointerId);let s=document.createElement('div');s.className='selection';col.appendChild(s);drag.el=s;draw()}});
 col.addEventListener('pointermove',e=>{if(!drag||drag.col!==col||!drag.el)return;let m=Math.max(0,Math.min(1425,Math.floor((e.clientY-col.getBoundingClientRect().top)/20)*15));m=Math.max(drag.lo,Math.min(drag.hi-15,m));drag.end=m+15;draw()});
 col.addEventListener('pointerup',e=>{if(!drag||drag.col!==col)return;let d=drag;drag=null;d.el?.remove();if(e.pointerType!=='mouse'&&Math.abs(e.clientY-d.y)>12)return;let s=Math.min(d.start,d.end-15),end=Math.max(d.start+15,d.end);if(!staffMode&&!canBook()){reserveClick();return}openDialog('book',d.day,s,end)});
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
function cancelButton(r){return !r.cancelled_at&&!r.collected_at&&(r.day>session.today||(r.day===session.today&&r.start>session.minute))?'<button class="danger" onclick="confirmCancel(\''+esc(r.id)+'\')">Cancel</button>':''}
function renderMine(){
 const isUpcoming=r=>!r.cancelled_at&&!isPast(r);
 const upcomingRows=mine.filter(isUpcoming).sort((a,b)=>a.day.localeCompare(b.day)||a.start-b.start);
 const historyRows=mine.filter(r=>!isUpcoming(r)).sort((a,b)=>b.day.localeCompare(a.day)||b.start-a.start);
 const card=r=>'<div class="record"><div><strong>'+fmt(r.day,{weekday:'short',day:'numeric',month:'long',year:'numeric'})+' · '+clock(r.start)+'–'+clock(r.end)+'</strong><small>'+(r.end-r.start)+' min · Booked '+stamp(r.created_at)+'</small><small>Key collection: '+stamp(r.collected_at)+'</small></div><div class="action-row">'+badge(r)+cancelButton(r)+'</div></div>';
 $('main').innerHTML=intro('My bookings')+'<section class="panel records-panel"><h2>Upcoming bookings</h2>'+(upcomingRows.length?upcomingRows.map(card).join(''):empty('No upcoming bookings','Select available time on the calendar.'))+'</section><section class="panel records-panel"><h2>Reservation history</h2>'+(historyRows.length?historyRows.map(card).join(''):empty('No previous bookings','Completed and cancelled bookings will appear here.'))+'</section>';
}
function confirmCancel(id){modal('<div class="dialog-title"><h2>Cancel reservation?</h2><button onclick="closeModal()">×</button></div><p>This releases the time for another student. Your cancellation remains in staff records.</p><div class="dialog-actions"><button class="secondary" onclick="closeModal()">Keep reservation</button><button class="danger" onclick="closeModal();perform(\'cancel\',\''+id+'\')">Cancel reservation</button></div>')}
async function perform(path,id){try{await api(path,{id});await refresh();toast(path==='notify'?'Bocal has been notified.':path==='cancel'?'Reservation cancelled.':'Key collection recorded.')}catch(e){toast(e.message,true)}}
function renderRecords(){
 $('main').innerHTML=intro('Reservation records')+keyState()+'<section class="panel records-panel"><div class="filter-row"><input id="search" placeholder="Search by Intra login or date" value="'+esc(filter)+'"><select id="statusfilter" style="width:auto"><option value="all">All statuses</option><option value="active">Active</option><option value="collected">Key collected</option><option value="past">Past interviews</option><option value="cancelled">Cancelled</option></select><input type="date" id="datefilter" aria-label="Filter by interview date" style="flex:0 1 155px;min-width:145px" value="'+esc(dateFilter)+'"><button class="secondary" onclick="exportCSV()">Export CSV</button></div><div id="rows"></div></section>';
 $('search').oninput=e=>{filter=e.target.value;tableRows()};$('statusfilter').value=statusFilter;$('statusfilter').onchange=e=>{statusFilter=e.target.value;tableRows()};$('datefilter').onchange=e=>{dateFilter=e.target.value;tableRows()};tableRows();
}
function filtered(){
 const f=filter.toLowerCase();
 return staffData.rows.filter(r=>(r.login.toLowerCase().includes(f)||r.day.includes(f))&&(!dateFilter||r.day===dateFilter)&&(statusFilter==='all'||(statusFilter==='cancelled'&&r.cancelled_at)||(statusFilter==='collected'&&r.collected_at)||(statusFilter==='past'&&!r.cancelled_at&&isPast(r))||(statusFilter==='active'&&!r.cancelled_at&&!isPast(r))));
}
function tableRows(){
 const rows=filtered();
 const body=rows.map(r=>{
  const canCollect=r.notified_at&&r.day===session.today&&session.minute>=Math.max(0,r.start-30)&&session.minute<r.end;
  const collect=!r.cancelled_at&&!r.collected_at&&r.day>=session.today?'<button class="secondary" '+(canCollect?'':'disabled')+' onclick="perform(\'collect\',\''+esc(r.id)+'\')">Collect key</button>':'';
  return '<tr><td><strong>'+esc(r.login)+'</strong></td><td>'+esc(r.day)+'<small>'+clock(r.start)+'–'+clock(r.end)+' · '+(r.end-r.start)+' min</small></td><td>'+badge(r)+'</td><td><div class="action-row">'+collect+cancelButton(r)+'<button class="secondary" onclick="recordActivity(\''+esc(r.id)+'\')">Activity</button></div></td></tr>';
 }).join('');
 $('rows').innerHTML=rows.length?'<div class="table-wrap"><table class="records-table"><thead><tr><th>Student</th><th>Interview</th><th>Status</th><th>Actions</th></tr></thead><tbody>'+body+'</tbody></table></div>':empty('No matching reservations','');
}
function exportCSV(){const csv=val=>'"'+String(val??'').replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';let data=[['login','email','date','start','end','booked_at','notified_at','collected_at','collected_by','cancelled_at','cancelled_by'],...filtered().map(r=>[r.login,r.email,r.day,clock(r.start),clock(r.end),r.created_at,r.notified_at,r.collected_at,r.collector_login,r.cancelled_at,r.canceller_login])].map(r=>r.map(csv).join(',')).join('\n');let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'text/csv'}));a.download='1337-interview-room-records.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
function keyState(){
 const holder=staffData.rows.filter(r=>r.collected_at).sort((a,b)=>b.collected_at.localeCompare(a.collected_at))[0];
 return '<div class="key-summary"><span>Last recorded key holder:</span> <strong>'+(holder?esc(holder.login):'None recorded')+'</strong>'+(holder?' <span>· '+stamp(holder.collected_at)+'</span>':'')+'</div>';
}
function recordActivity(id){
 const r=staffData.rows.find(x=>x.id===id);if(!r)return;
 const events=[[r.created_at,'Reservation created',r.login],[r.notified_at,'Bocal notified',r.login],[r.collected_at,'Key collected',r.collector_login||'Staff (not recorded)'],[r.cancelled_at,'Reservation cancelled',r.canceller_login||'Not recorded']].filter(e=>e[0]).sort((a,b)=>a[0].localeCompare(b[0]));
 modal('<div class="dialog-title"><h2>Reservation activity</h2><button aria-label="Close" onclick="closeModal()">×</button></div><p>'+esc(r.login)+' · '+esc(r.day)+' · '+clock(r.start)+'–'+clock(r.end)+'</p><div class="activity-list">'+events.map(e=>'<div class="record"><div><strong>'+esc(e[1])+'</strong><small>'+stamp(e[0])+' · '+esc(e[2])+'</small></div></div>').join('')+'</div>');
}
document.addEventListener('click',e=>{const menu=$('profile-menu');if(menu?.open&&!menu.contains(e.target))menu.open=false});
document.addEventListener('keydown',e=>{const menu=$('profile-menu');if(e.key==='Escape'&&menu?.open){menu.open=false;menu.querySelector('summary')?.focus()}});
boot();
setInterval(()=>{if(!$('modal').open&&!$('profile-menu')?.open&&session&&(view==='calendar'&&$('scroll')||staffMode&&view==='records'))refresh().catch(()=>{})},60000);
