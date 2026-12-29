// Registers only this application's guild commands. No directory or history requests.
const {DISCORD_APPLICATION_ID:app,DISCORD_GUILD_ID:guild,DISCORD_BOT_TOKEN:token}=process.env;
if(!/^\d{16,22}$/.test(app||'')||!/^\d{16,22}$/.test(guild||'')||!token)throw Error('Set application ID, test guild ID, and bot token in the environment.');
const options=[{name:'reference',description:'Private reservation reference from your booking confirmation',type:3,required:true}];
const commands=[{name:'reserve',description:'Reserve the room and receive a private reminder before the interview'},{name:'room-notify',description:'Notify Bocal on the day before your interview',options},{name:'room-cancel',description:'Cancel your own upcoming reservation',options},{name:'room-reminder',description:'Enable or restore your private reminder',options}];
for(const command of commands){
 const r=await fetch('https://discord.com/api/v10/applications/'+app+'/guilds/'+guild+'/commands',{method:'POST',headers:{authorization:'Bot '+token,'content-type':'application/json'},body:JSON.stringify({type:1,...command})});
 if(!r.ok)throw Error('Registration failed for '+command.name+' ('+r.status+').');
 console.log('Registered /'+command.name);
}
