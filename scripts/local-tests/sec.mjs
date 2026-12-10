import { execSync } from "node:child_process";
const B="http://localhost:4599/api", PW=process.env.LOCAL_TEST_PW;
const sql=(q)=>execSync(`psql -d pbcl_local_test -Atc "${q}"`).toString().trim();
let fail=0; const ok=(n,c,x)=>{ console.log((c?"PASS ":"FAIL ")+n+(c?"":" "+JSON.stringify(x)?.slice(0,300))); if(!c) fail++; };
const call=async(tok,m,p,b)=>{ const r=await fetch(B+p,{method:m,headers:{"Content-Type":"application/json",...(tok?{Authorization:`Bearer ${tok}`}:{})},body:b?JSON.stringify(b):undefined}); let j=null; try{ j=await r.json(); }catch{} return [r.status,j]; };
const login=async(e)=>(await call(null,"POST","/auth/login",{email:e,password:PW}))[1].token;
const dir=await login("director@local.test"), pl=await login("player@local.test");
// player search: names only
let [s1,list]=await call(pl,"GET","/players?search=a");
ok("player search gives no email, phone, token or role", s1===200 && list.length>0 && list.every(p=>!("email" in p)&&!("phone" in p)&&!("emailVerificationToken" in p)&&!("role" in p)&&p.fullName), list[0]);
const other=list.find(p=>p.fullName);
let [,one]=await call(pl,"GET",`/players/${other.id}`);
const meId=sql("select id from players where email='player@local.test'");
if(other.id!==meId) ok("another player's page: no contact details", !("email" in one)&&!("phone" in one), one);
let [,self]=await call(pl,"GET",`/players/${meId}`);
ok("own player page still has the email", self.email==="player@local.test", self);
// teams list: outsiders get no contact and no payment references
let [s2,teams]=await call(pl,"GET","/teams");
const mineIds=new Set([meId]);
const foreign=(teams||[]).filter(t=>!mineIds.has(t.player1Id)&&!mineIds.has(t.player2Id));
ok("teams list loads", s2===200, teams);
if(foreign.length) ok("other teams: no emails, phones or Stripe references", foreign.every(t=>!("stripePaymentIntentId" in t)&&!("player1RefundId" in t)&&[t.player1,t.player2].every(p=>!p||(!("email" in p)&&!("phone" in p)))), foreign[0]); else console.log("NOTE no other teams locally");
// public ladder
let [s3,lad]=await call(null,"GET","/ladder");
const st=(lad?.standings)||[];
ok("public ladder loads", s3===200, lad);
if(st.length) ok("public ladder: no tokens, contact or payment references", st.every(x=>!x.team||(!("stripePaymentIntentId" in x.team)&&[x.team.player1,x.team.player2].every(p=>!p||(!("emailVerificationToken" in p)&&!("email" in p)&&!("emailVerified" in p))))), st[0]); else console.log("NOTE no public standings locally");
// bad ids are 404, impossible dates 400
ok("bad league id is 404", (await call(null,"GET","/mlp-events/not-an-id"))[0]===404);
ok("bad team id is 404", (await call(dir,"PATCH","/mlp-teams/xyz",{name:"x"}))[0]===404);
ok("bad weekly ladder id is 404", (await call(null,"GET","/session-ladders/nope"))[0]===404);
// unverified captain gets no captain rights
const clubId=sql("select id from clubs where slug='demo'");
const T=Date.now(); const cap=`cap${T}@example.org`;
const [,ev]=await call(dir,"POST","/mlp-events",{clubId,name:`Sec ${T}`,maxTeams:4,gamePoints:21,regularWeeks:2,firstDate:"2027-03-06"});
const E=`/mlp-events/${ev.id}`;
const P=(n,e,g)=>({firstName:n,lastName:"Test",gender:g,email:e});
const [sa,team]=await call(dir,"POST",`${E}/teams`,{name:"Squatters",captain:P("Cap",cap,"F"),players:[P("B",`b${T}@example.org`,"F"),P("C",`c${T}@example.org`,"M"),P("D",`d${T}@example.org`,"M")]});
ok("club adds a team for a captain without an account", sa===201, team);
const [sr,reg]=await call(null,"POST","/auth/register",{firstName:"Cap",lastName:"Squat",email:cap,password:PW,phone:"4155550100",selfRating:"3.5",sex:"female",shareContact:true});
ok("someone registers with that email (not verified)", sr===201 && reg.token, reg);
let d=(await call(reg.token,"GET",E))[1]; const tid=d.teams[0].id;
ok("unverified: not shown as captain, sees no emails or paid ticks", d.myTeamIds.length===0 && d.teams[0].players.every(p=>p.email===null&&p.paid===undefined), d.myTeamIds);
ok("unverified: cannot edit the team", (await call(reg.token,"PATCH",`/mlp-teams/${tid}`,{name:"Hacked"}))[0]===403);
ok("unverified: cannot delete the team", (await call(reg.token,"DELETE",`/mlp-teams/${tid}`))[0]===403);
sql(`update players set email_verified=true where email='${cap}'`);
d=(await call(reg.token,"GET",E))[1];
ok("verified captain: is captain and sees their own roster's emails", d.myTeamIds.join()===tid && d.teams[0].players.every(p=>!!p.email), d.teams[0].players);
const edited=d.teams[0].players.map(p=>({...p})); edited[1].firstName="Bee";
const [se,er]=await call(reg.token,"PATCH",`/mlp-teams/${tid}`,{name:"Squatters",captain:edited.find(p=>p.isCaptain),players:edited.filter(p=>!p.isCaptain)});
ok("verified captain can save an edit made from what the page shows", se===200, er);
// double sign-up at the same moment: only one team
const [s9,ev2]=await call(dir,"POST","/mlp-events",{clubId,name:`Race ${T}`,maxTeams:2,gamePoints:21,regularWeeks:2,firstDate:"2027-03-06",signupOpen:true});
if(s9!==201) console.log("DEBUG ev2",s9,JSON.stringify(ev2));
const body=(n,x)=>({name:n,captain:P("Cap",cap,"F"),players:[P("B",`${x}b${T}@example.org`,"F"),P("C",`${x}c${T}@example.org`,"M"),P("D",`${x}d${T}@example.org`,"M")]});
const two=await Promise.all([call(reg.token,"POST",`/mlp-events/${ev2.id}/signup`,body("Twin A","x")),call(reg.token,"POST",`/mlp-events/${ev2.id}/signup`,body("Twin B","y"))]);
const d2=(await call(dir,"GET",`/mlp-events/${ev2.id}`))[1];
if(!d2.teams) console.log("DEBUG d2",JSON.stringify(d2).slice(0,300), JSON.stringify(two).slice(0,400));
ok("two sign-ups at once from one captain: one team, nothing on the waiting list", d2.teams.length===1 && d2.waitlist.length===0 && two.filter(r=>r[0]===201).length===1, two.map(r=>[r[0],r[1]?.error]));
// schedule created twice at once: one schedule
sql(`update mlp_teams set paid=true, players=(select jsonb_agg(p||'{\\"paid\\":true}') from jsonb_array_elements(players) p) where event_id='${ev.id}'`);
await call(dir,"POST",`${E}/teams`,{name:"Second",captain:P("Zed",`z${T}@example.org`,"F"),players:[P("Y",`y${T}@example.org`,"F"),P("X",`x${T}@example.org`,"M"),P("W",`w${T}@example.org`,"M")]});
sql(`update mlp_teams set paid=true, players=(select jsonb_agg(p||'{\\"paid\\":true}') from jsonb_array_elements(players) p) where event_id='${ev.id}'`);
const sch=await Promise.all([call(dir,"POST",`${E}/schedule`),call(dir,"POST",`${E}/schedule`)]);
const d3=(await call(dir,"GET",E))[1];
ok("schedule created twice at once: one schedule", sch.map(r=>r[0]).sort().join()==="201,409" && d3.ties.filter(t=>t.stage==="regular").length===2, [sch.map(r=>r[0]), d3.ties.length]);
// reset clears "sent" marker
await call(dir,"POST",`${E}/notify-schedule`); await call(dir,"DELETE",`${E}/schedule`);
ok("resetting the schedule clears 'schedule sent'", (await call(dir,"GET",E))[1].event.scheduleNotifiedAt===null);
await call(dir,"DELETE",E); await call(dir,"DELETE",`/mlp-events/${ev2.id}`);
sql(`delete from players where email='${cap}'`);
console.log(fail?`${fail} FAILED`:"ALL PASS");
