const zone='Africa/Casablanca';
const now=()=>new Date().toISOString();
const local=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return {day:p.year+'-'+p.month+'-'+p.day,minute:Number(p.hour)*60+Number(p.minute)}};
function shift(day,n){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
const validDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d+'T12:00Z'))&&new Date(d+'T12:00Z').toISOString().slice(0,10)===d;
const validRange=(d,s,e)=>validDay(d)&&Number.isInteger(s)&&Number.isInteger(e)&&s>=0&&e<=1440&&e>s&&s%15===0&&e%15===0;
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
const fail=(message,status=400)=>json({error:message},status);
const demo=env=>env.DEMO_MODE==='1';
const configured=env=>!demo(env)&&Boolean(env.INTRA42_CLIENT_ID&&env.INTRA42_CLIENT_SECRET&&env.INTRA42_REDIRECT_URI);

export { zone, now, local, shift, validDay, validRange, json, fail, demo, configured };
