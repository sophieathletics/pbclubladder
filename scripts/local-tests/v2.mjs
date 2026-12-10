import { execSync } from "node:child_process";
const B = "http://localhost:4599/api"; const pw = process.env.LOCAL_TEST_PW;
const sql = (q) => execSync(`psql -d pbcl_local_test -Atc "${q}"`).toString().trim();
const login = async (email) => (await (await fetch(B + "/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: pw }) })).json()).token;
const call = async (t, m, p, b) => { const r = await fetch(B + p, { method: m, headers: { "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: b ? JSON.stringify(b) : undefined }); return [r.status, await r.json().catch(() => ({}))]; };
let fails = 0; const ok = (n, c, x) => { if (!c) fails++; console.log(c ? "PASS" : "FAIL", n, c ? "" : JSON.stringify(x ?? "").slice(0, 300)); };
sql("update players set email_verified=true, password_hash=(select password_hash from players where email='director@local.test') where email like 'alice%' or email like 'bob%' or email='player@local.test'");
sql("delete from mlp_events where name like 'V2%' or name like 'Signup Test%'");
const dir = await login("director@local.test"), pl = await login("player@local.test");
const al = await login(sql("select email from players where email like 'alice%'")), bob = await login(sql("select email from players where email like 'bob%'"));
const clubId = sql("select id from clubs where slug='demo'");
const slug = (n) => n.replace(/ /g, "").toLowerCase();
const body = (n, cap = "c@x.test", genders = "FMFM") => ({ name: n, captain: { firstName: "Cap", lastName: n, gender: genders[0], email: cap },
  players: [...genders.slice(1)].map((g, i) => ({ firstName: `P${i}`, lastName: n, gender: g, email: `p${i}-${slug(n)}@x.test` })) });

// ── roster rule ──
let [, ev] = await call(dir, "POST", "/mlp-events", { clubId, name: "V2 Roster", gamePoints: 21, maxTeams: 2, signupOpen: true, firstDate: "2027-01-23" });
let E = `/mlp-events/${ev.id}`;
let r = await call(pl, "POST", E + "/signup", body("Short", "x", "FMMM")); ok("captain sign-up with 1 woman refused", r[0] === 400 && /at least 2 women/.test(r[1].error), r);
r = await call(pl, "POST", E + "/signup", body("Short", "x", "FM")); ok("captain sign-up with 2 players refused", r[0] === 400, r);
r = await call(pl, "POST", E + "/signup", body("Dinkers", "x", "FMFM")); ok("valid roster accepted", r[0] === 201 && r[1].waitlisted === false, r); const tPl = r[1];
r = await call(pl, "PATCH", `/mlp-teams/${tPl.id}`, body("Dinkers", "x", "FMM")); ok("captain cannot cut roster below rule", r[0] === 400, r);
r = await call(dir, "POST", E + "/teams", body("Admin Short", "as@x.test", "FM")); ok("admin may add incomplete team", r[0] === 201, r); const tShort = r[1];
let d = (await call(dir, "GET", E))[1];
ok("admin sees roster warning + paid flag", d.teams.find(t => t.id === tShort.id).rosterProblem && d.teams.find(t => t.id === tPl.id).rosterProblem === null && d.teams[0].paid === false);
d = (await call(null, "GET", E))[1]; ok("public sees neither paid nor roster warning", d.teams.every(t => t.paid === undefined && t.rosterProblem === undefined));
d = (await call(pl, "GET", E))[1]; ok("captain sees own paid status only", d.teams.find(t => t.id === tPl.id).paid === false && d.teams.find(t => t.id === tShort.id).paid === undefined);

// ── one team per player ──
{ const [, e3] = await call(dir, "POST", "/mlp-events", { clubId, name: "V2 Dups", signupOpen: true }); const E3 = `/mlp-events/${e3.id}`;
  await call(dir, "POST", E3 + "/teams", body("Orig", "orig@x.test"));
  const dup = body("Copycat", "cc@x.test"); dup.players[0].email = "P1-Orig@x.test";
  let q = await call(dir, "POST", E3 + "/teams", dup); ok("admin cannot add a player who is on another team", q[0] === 409 && /P0 Copycat \(Orig\)/.test(q[1].error), q);
  q = await call(dir, "POST", E3 + "/teams", body("Copycat", "ORIG@x.test")); ok("nor a captain who already has a team (any letter case)", q[0] === 409 && /Already on another team/.test(q[1].error), q);
  q = await call(al, "POST", E3 + "/signup", dup); ok("captain sign-up with a player from another team refused", q[0] === 409 && /Already on another team/.test(q[1].error), q);
  q = await call(dir, "POST", E3 + "/teams", body("Different", "diff@x.test")); ok("a team of new players is fine", q[0] === 201, q);
  q = await call(dir, "POST", E + "/teams", body("Orig", "orig@x.test")); ok("same players allowed in another league (blocked here only because it is full)", q[0] === 409 && /full/.test(q[1].error), q);
  q = await call(dir, "PATCH", `/mlp-teams/${tShort.id}`, { name: "Admin Short", captain: { firstName: "A", lastName: "S", gender: "F", email: "as@x.test" }, players: [{ firstName: "X", lastName: "Y", gender: "M", email: "p0-dinkers@x.test" }] });
  ok("cannot move a player in by editing another team", q[0] === 409, q);
  q = await call(pl, "PATCH", `/mlp-teams/${tPl.id}`, body("Dinkers", "x", "FMFM")); ok("a team can still be saved with its own players", q[0] === 200, q); }

// ── waiting list ──
r = await call(al, "POST", E + "/signup", body("Wait One")); ok("full -> waiting list", r[0] === 201 && r[1].waitlisted === true, r); const w1 = r[1];
r = await call(bob, "POST", E + "/signup", body("Wait Two")); ok("second waiting team", r[0] === 201 && r[1].waitlisted === true, r); const w2 = r[1];
r = await call(al, "POST", E + "/signup", body("Wait Again")); ok("one team per captain incl. waiting list", r[0] === 409, r);
d = (await call(al, "GET", E))[1];
ok("waiting list shown in order, apart from teams", d.teams.length === 2 && d.waitlist.map(t => t.name).join() === "Wait One,Wait Two" && d.myWaitlistTeamIds[0] === w1.id && d.myTeamIds.length === 0, d.waitlist);
ok("list count excludes waiting teams", (await call(null, "GET", "/mlp-events?club=demo"))[1].find(e => e.id === ev.id).teamCount === 2);
ok("my events shows waiting list", (await call(al, "GET", "/my-events"))[1].mlp.some(m => m.teamName === "Wait One" && m.waitlisted === true));
ok("admin add blocked when full", (await call(dir, "POST", E + "/teams", body("Extra", "e@x.test")))[0] === 409);
ok("captain can edit waiting team", (await call(al, "PATCH", `/mlp-teams/${w1.id}`, body("Wait One", "x", "FMFMM")))[0] === 200);
r = await call(dir, "DELETE", `/mlp-teams/${tShort.id}`); ok("admin removes a team", r[0] === 200, r);
d = (await call(dir, "GET", E))[1];
ok("first waiting team moved in automatically", d.teams.some(t => t.id === w1.id) && d.waitlist.length === 1 && d.waitlist[0].id === w2.id, d.teams.map(t => t.name));
r = await call(dir, "PATCH", E, { maxTeams: 3 }); d = (await call(dir, "GET", E))[1];
ok("raising the maximum moves the next one in", r[0] === 200 && d.teams.length === 3 && d.waitlist.length === 0, d.teams.map(t => t.name));

// ── paid gate ──
r = await call(dir, "POST", E + "/schedule"); ok("schedule blocked while unpaid", r[0] === 409 && /Dinkers \(4 not paid\), Wait One \(5 not paid\), Wait Two/.test(r[1].error), r);
ok("captain cannot mark paid", (await call(pl, "PUT", `/mlp-teams/${tPl.id}/paid`, { paid: true }))[0] === 403);
for (const t of d.teams.slice(0, 2)) await call(dir, "PUT", `/mlp-teams/${t.id}/paid`, { paid: true });
// per player
{ const tm = d.teams[2]; const em = tm.players.map(p => p.email);
  for (const e of em.slice(0, -1)) await call(dir, "PUT", `/mlp-teams/${tm.id}/paid`, { paid: true, email: e });
  let g = (await call(dir, "GET", E))[1].teams.find(t => t.id === tm.id);
  ok("all but one player ticked: team not paid", g.paid === false && g.players.filter(p => p.paid).length === em.length - 1, g);
  ok("unknown player email -> 404", (await call(dir, "PUT", `/mlp-teams/${tm.id}/paid`, { paid: true, email: "nobody@x.test" }))[0] === 404);
  await call(dir, "PUT", `/mlp-teams/${tm.id}/paid`, { paid: true, email: em[em.length - 1] });
  g = (await call(dir, "GET", E))[1].teams.find(t => t.id === tm.id); ok("last player ticked: team paid", g.paid === true);
  // admin adds a sub: sub is unpaid, the others keep their tick
  const cap = g.players.find(p => p.isCaptain), rest = g.players.filter(p => !p.isCaptain);
  await call(dir, "PATCH", `/mlp-teams/${tm.id}`, { name: g.name, captain: cap, players: [...rest, { firstName: "Sub", lastName: "New", gender: "F", email: "sub-new@x.test" }] });
  g = (await call(dir, "GET", E))[1].teams.find(t => t.id === tm.id);
  ok("new player unpaid, others keep their tick, team unpaid again", g.paid === false && g.players.filter(p => p.paid).length === em.length && g.players.find(p => p.email === "sub-new@x.test").paid === false, g.players);
  ok("public does not see who paid", (await call(null, "GET", E))[1].teams.every(t => t.players.every(p => p.paid === undefined)));
  await call(dir, "PUT", `/mlp-teams/${tm.id}/paid`, { paid: false }); }
r = await call(dir, "POST", E + "/schedule"); ok("still blocked with one unpaid", r[0] === 409 && /paid: Wait Two \(5 not paid\)\./.test(r[1].error), r);
await call(dir, "PUT", `/mlp-teams/${w2.id}/paid`, { paid: true });
r = await call(dir, "POST", E + "/schedule"); ok("schedule made once all paid", r[0] === 201, r);
r = await call(al, "POST", E + "/signup", body("Late")); ok("no sign-up after schedule", r[0] === 409, r);

// ── forfeits + withdrawal: 8 teams, 7 weeks ──
[, ev] = await call(dir, "POST", "/mlp-events", { clubId, name: "V2 Season", gamePoints: 21, maxTeams: 8, regularWeeks: 7, firstDate: "2027-01-23", skipDates: ["2027-02-13"] });
E = `/mlp-events/${ev.id}`; const T = [];
for (let i = 1; i <= 8; i++) { const t = (await call(dir, "POST", E + "/teams", body(`T${i}`, i === 1 ? "player@local.test" : `c${i}@x.test`)))[1]; await call(dir, "PUT", `/mlp-teams/${t.id}/paid`, { paid: true }); T.push(t.id); }
ok("schedule", (await call(dir, "POST", E + "/schedule"))[0] === 201);
const win = (aWins) => ({ wd: aWins ? [21, 10] : [10, 21], md: aWins ? [21, 10] : [10, 21], mx1: aWins ? [21, 10] : [10, 21], mx2: aWins ? [21, 10] : [10, 21] });
const idx = (id) => T.indexOf(id);
let v = (await call(dir, "GET", E))[1];
// weeks 1-3: lower index wins
for (const t of v.ties.filter(t => t.round <= 3)) await call(dir, "PUT", `/mlp-ties/${t.id}/score`, { scores: win(idx(t.teamAId) < idx(t.teamBId)) });
const w4 = v.ties.filter(t => t.round === 4);
const f = w4.find(t => t.teamAId !== T[7] && t.teamBId !== T[7] && t.teamAId !== T[0] && t.teamBId !== T[0]);
const v0 = (await call(dir, "GET", E))[1]; const before = { sa: v0.standings.find(s => s.teamId === f.teamAId), sb: v0.standings.find(s => s.teamId === f.teamBId) };
ok("captain cannot record a forfeit", (await call(pl, "PUT", `/mlp-ties/${f.id}/forfeit`, { teamId: f.teamAId }))[0] === 403);
ok("forfeit needs one of the two teams", (await call(dir, "PUT", `/mlp-ties/${f.id}/forfeit`, { teamId: T[0] }))[0] === 400);
r = await call(dir, "PUT", `/mlp-ties/${f.id}/forfeit`, { teamId: f.teamAId }); ok("admin records a forfeit", r[0] === 200, r);
v = (await call(dir, "GET", E))[1];
let ft = v.ties.find(t => t.id === f.id), sa = v.standings.find(s => s.teamId === f.teamAId), sb = v.standings.find(s => s.teamId === f.teamBId);
ok("forfeit: other team wins 4-0 with full points (84), forfeiting team gets none", ft.forfeitBy === f.teamAId && ft.winnerId === f.teamBId && sa.played === 4 && sb.played === 4 && sb.pointsFor - before.sb.pointsFor === 84 && sa.pointsFor === before.sa.pointsFor && sb.gamesWon - before.sb.gamesWon === 4, { sa, sb, before });
ok("undo forfeit", (await call(dir, "PUT", `/mlp-ties/${f.id}/forfeit`, { teamId: null }))[0] === 200 && (await call(dir, "GET", E))[1].ties.find(t => t.id === f.id).winnerId === null);
await call(dir, "PUT", `/mlp-ties/${f.id}/forfeit`, { teamId: f.teamAId });
// captain of T1 cannot overwrite a forfeit on own match
const mine4 = w4.find(t => t.teamAId === T[0] || t.teamBId === T[0]);
await call(dir, "PUT", `/mlp-ties/${mine4.id}/forfeit`, { teamId: mine4.teamAId === T[0] ? mine4.teamBId : mine4.teamAId });
ok("captain cannot score over a forfeit", (await call(pl, "PUT", `/mlp-ties/${mine4.id}/score`, { scores: win(true) }))[0] === 409);
r = await call(dir, "PUT", `/mlp-ties/${mine4.id}/score`, { scores: win(mine4.teamAId === T[0]) }); ok("admin score replaces forfeit", r[0] === 200 && r[1].forfeitBy === null, r);
// T8 withdraws after week 3 (its week-4 match is still open)
ok("captain cannot withdraw a team mid-season", (await call(pl, "POST", `/mlp-teams/${T[0]}/withdraw`))[0] === 403);
ok("delete refused after schedule", (await call(dir, "DELETE", `/mlp-teams/${T[7]}`))[0] === 409);
r = await call(dir, "POST", `/mlp-teams/${T[7]}/withdraw`); ok("admin withdraws T8", r[0] === 200, r);
v = (await call(dir, "GET", E))[1];
const t8 = v.ties.filter(t => t.teamAId === T[7] || t.teamBId === T[7]);
ok("T8: 3 played results kept, 4 remaining forfeited", t8.filter(t => !t.forfeitBy && t.winnerId).length === 3 && t8.filter(t => t.forfeitBy === T[7] && t.winnerId && t.winnerId !== T[7]).length === 4, t8.map(t => [t.round, t.forfeitBy && 1]));
ok("T8 last in standings and flagged", v.standings[7].teamId === T[7] && v.standings[7].withdrawn === true && v.standings.slice(0, 7).every(s => !s.withdrawn) && v.teams.find(t => t.id === T[7]).withdrawn === true);
ok("undo forfeit refused for withdrawn team", (await call(dir, "PUT", `/mlp-ties/${t8.find(t => t.forfeitBy).id}/forfeit`, { teamId: null }))[0] === 409);
r = await call(dir, "POST", `/mlp-teams/${T[7]}/reinstate`); v = (await call(dir, "GET", E))[1];
ok("bring back: forfeits reopened", r[0] === 200 && v.ties.filter(t => (t.teamAId === T[7] || t.teamBId === T[7]) && !t.winnerId).length === 4 && !v.teams.find(t => t.id === T[7]).withdrawn, r);
await call(dir, "POST", `/mlp-teams/${T[7]}/withdraw`);
// finish the season
v = (await call(dir, "GET", E))[1];
for (const t of v.ties.filter(t => !t.winnerId)) await call(dir, "PUT", `/mlp-ties/${t.id}/score`, { scores: win(idx(t.teamAId) < idx(t.teamBId)) });
v = (await call(dir, "GET", E))[1]; ok("regular season complete with forfeits", v.regularComplete === true);
r = await call(dir, "POST", E + "/playoffs"); ok("championship day set", r[0] === 201, r);
v = (await call(dir, "GET", E))[1]; let po = v.ties.filter(t => t.stage !== "regular");
ok("championship: 7 teams, T8 left out, on Mar 20", po.every(t => t.teamAId !== T[7] && t.teamBId !== T[7]) && po.length === 3 && po.every(t => t.date === "2027-03-20"), po.map(t => [t.stage, idx(t.teamAId), idx(t.teamBId), t.date]));
ok("reinstate blocked once championship is set", (await call(dir, "POST", `/mlp-teams/${T[7]}/reinstate`))[0] === 409);
// a semi-finalist withdraws on championship day
const semi = po.find(t => t.stage === "semi" && t.round === 1); const goner = semi.teamBId;
await call(dir, "POST", `/mlp-teams/${goner}/withdraw`);
v = (await call(dir, "GET", E))[1]; po = v.ties.filter(t => t.stage !== "regular");
ok("withdrawn semi-finalist forfeits the semi", po.find(t => t.id === semi.id).forfeitBy === goner && po.find(t => t.id === semi.id).winnerId === semi.teamAId);
const semi2 = po.find(t => t.stage === "semi" && t.round === 2);
await call(dir, "PUT", `/mlp-ties/${semi2.id}/score`, { scores: win(true) });
v = (await call(dir, "GET", E))[1]; po = v.ties.filter(t => t.stage !== "regular");
const bronze = po.find(t => t.stage === "bronze"), fin = po.find(t => t.stage === "final");
ok("bronze match auto-forfeited by the withdrawn team, final open", bronze && bronze.forfeitBy === goner && bronze.winnerId === semi2.teamBId && fin && !fin.winnerId, bronze);
ok("my events: no crash, T1 listed", (await call(pl, "GET", "/my-events"))[1].mlp.some(m => m.teamName === "T1"));
console.log(fails ? `${fails} FAILED` : "ALL PASS", ev.id);
