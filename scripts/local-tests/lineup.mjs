// Blind lineups: rules, who sees what and when, locking, emails. Needs the API in production mode (LOG = its log file).
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
const B = "http://localhost:4599/api", PW = process.env.LOCAL_TEST_PW, LOG = process.env.LOG;
const sql = (q) => execSync(`psql -d pbcl_local_test -Atc "${q}"`).toString().trim();
let fail = 0; const ok = (n, c, x) => { console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : " " + JSON.stringify(x)?.slice(0, 400))); if (!c) fail++; };
const call = async (tok, m, p, b) => { const r = await fetch(B + p, { method: m, headers: { "Content-Type": "application/json", ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch {} return [r.status, j]; };
const login = async (e) => (await call(null, "POST", "/auth/login", { email: e, password: PW }))[1]?.token;
const sent = () => { try { return readFileSync(LOG, "utf8").split("\n").filter((l) => l.includes("email not sent")).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const T = Date.now(), dir = await login("director@local.test"), clubId = sql("select id from clubs where slug='demo'");
const mk = async (tag) => { const email = `${tag}${T}@example.org`; await call(null, "POST", "/auth/register", { firstName: tag, lastName: "Cap", email, password: PW, phone: "4155550102", selfRating: "3.5", sex: "female", shareContact: true }); sql(`update players set email_verified=true where email='${email}'`); return { email, tok: await login(email) }; };
const capA = await mk("lina"), capB = await mk("linb"), out = await mk("linx");
const P = (f, e, g) => ({ firstName: f, lastName: "Player", gender: g, email: e });
const [, ev] = await call(dir, "POST", "/mlp-events", { clubId, name: `Lineup ${T}`, maxTeams: 4, gamePoints: 21, regularWeeks: 1, firstDate: "2027-03-06" });
const E = `/mlp-events/${ev.id}`;
const roster = (x, cap, extra = []) => ({ name: `Team ${x}`, captain: P(`W1${x}`, cap, "F"), players: [P(`W2${x}`, `w2${x}${T}@example.org`, "F"), P(`M1${x}`, `m1${x}${T}@example.org`, "M"), P(`M2${x}`, `m2${x}${T}@example.org`, "M"), ...extra] });
await call(dir, "POST", `${E}/teams`, roster("a", capA.email, [P("W3a", `w3a${T}@example.org`, "F")]));
await call(dir, "POST", `${E}/teams`, roster("b", capB.email));
sql(`update mlp_teams set paid=true, players=(select jsonb_agg(p||'{\\"paid\\":true}') from jsonb_array_elements(players) p) where event_id='${ev.id}'`);
let r = await call(dir, "POST", `${E}/schedule`); ok("schedule created", r[0] === 201, r);
let d = (await call(dir, "GET", E))[1];
const tie = d.ties[0], ta = d.teams.find((t) => t.name === "Team a"), tb = d.teams.find((t) => t.name === "Team b");
const aIsA = tie.teamAId === ta.id;
const mine = (dd, team) => (dd.ties[0].teamAId === team.id ? dd.ties[0].lineups.a : dd.ties[0].lineups.b);
const sentFlag = (dd, team) => (dd.ties[0].teamAId === team.id ? dd.ties[0].lineups.sentA : dd.ties[0].lineups.sentB);
const e = (x) => ({ w1: x === "a" ? capA.email : capB.email, w2: `w2${x}${T}@example.org`, m1: `m1${x}${T}@example.org`, m2: `m2${x}${T}@example.org` });
const A = e("a"), Bm = e("b");
const good = (p) => ({ wd: [p.w1, p.w2], md: [p.m1, p.m2], mx1: [p.w1, p.m1], mx2: [p.w2, p.m2] });
const put = (tok, team, lineup) => call(tok, "PUT", `/mlp-ties/${tie.id}/lineup`, { teamId: team.id, lineup });
const L = `/mlp-ties/${tie.id}/lineup`;

ok("starts with no lineups", !tie.lineups.revealed && !tie.lineups.sentA && !tie.lineups.sentB && tie.lineups.a === null);
// rules
ok("someone not on either team is refused", (await put(out.tok, ta, good(A)))[0] === 403);
ok("captain B cannot set team A's lineup", (await put(capB.tok, ta, good(A)))[0] === 403);
ok("logged out is refused", (await put(null, ta, good(A)))[0] === 401);
ok("a team not in this match is refused", (await call(capA.tok, "PUT", L, { teamId: "00000000-0000-0000-0000-000000000000", lineup: good(A) }))[0] === 400);
r = await put(capA.tok, ta, { ...good(A), wd: [A.w1, A.m1] }); ok("women's doubles needs two women", r[0] === 400 && /two women/.test(r[1].error), r);
r = await put(capA.tok, ta, { ...good(A), md: [A.m1, A.m1] }); ok("same player twice in a game refused", r[0] === 400, r);
r = await put(capA.tok, ta, { ...good(A), mx2: [A.w1, A.m2] }); ok("a player in both mixed games refused", r[0] === 400 && /mixed/.test(r[1].error), r);
r = await put(capA.tok, ta, { ...good(A), mx1: [A.w1, Bm.m1] }); ok("a player from the other team refused", r[0] === 400 && /roster/.test(r[1].error), r);
r = await put(capA.tok, ta, { ...good(A), mx1: [A.w1] }); ok("a game with one player refused", r[0] === 400, r);
// first lineup: hidden
const n0 = sent().length;
r = await put(capA.tok, ta, good(A)); ok("captain A sends a lineup", r[0] === 200 && r[1].revealed === false, r);
await wait(400);
let mails = sent().slice(n0);
ok("captain B is told a lineup is waiting, without its content", mails.length === 1 && [].concat(mails[0].to).join() === capB.email && /Your lineup is needed/.test(mails[0].subject), mails.map((m) => [m.to, m.subject]));
let va = (await call(capA.tok, "GET", E))[1], vb = (await call(capB.tok, "GET", E))[1], vp = (await call(null, "GET", E))[1], vd = (await call(dir, "GET", E))[1];
ok("captain A sees their own lineup", mine(va, ta)?.wd.length === 2 && sentFlag(va, ta) && !va.ties[0].lineups.revealed, va.ties[0].lineups);
ok("captain B sees that A has sent, not what", sentFlag(vb, ta) && mine(vb, ta) === null && !JSON.stringify(vb.ties[0].lineups).includes("W2a"), vb.ties[0].lineups);
ok("the public sees that A has sent, not what", sentFlag(vp, ta) && mine(vp, ta) === null, vp.ties[0].lineups);
ok("the club admin sees the status only", sentFlag(vd, ta) && mine(vd, ta) === null, vd.ties[0].lineups);
// change before reveal: extra woman (sub) in
r = await put(capA.tok, ta, { ...good(A), wd: [A.w1, `w3a${T}@example.org`] }); ok("captain A changes it before the reveal (sub in)", r[0] === 200, r);
await wait(300);
ok("changing it sends no second nudge", sent().slice(n0).length === 1);
ok("captain A can remove it, then send again", (await call(capA.tok, "DELETE", `${L}?teamId=${ta.id}`))[0] === 200 && !sentFlag((await call(null, "GET", E))[1], ta) && (await put(capA.tok, ta, good(A)))[0] === 200);
// second lineup: revealed and locked
const n1 = sent().length;
r = await put(capB.tok, tb, { ...good(Bm), mx1: [Bm.m2, Bm.w1], mx2: [Bm.w2, Bm.m1] }); ok("captain B sends: revealed", r[0] === 200 && r[1].revealed === true, r);
await wait(500);
mails = sent().slice(n1).filter((m) => /Lineups are in/.test(m.subject));
ok("both captains get both lineups by email", mails.length === 2 && mails.map((m) => [].concat(m.to).join()).sort().join() === [capA.email, capB.email].sort().join(), sent().slice(n1).map((m) => [m.to, m.subject]));
vp = (await call(null, "GET", E))[1];
const pl = vp.ties[0].lineups;
ok("everyone now sees both lineups, names only", pl.revealed && pl.a.wd.length === 2 && pl.b.md.length === 2 && !JSON.stringify(pl).includes("@"), pl);
ok("in mixed the woman is listed first", mine(vp, tb).mx1[0].firstName === "W1b" && mine(vp, tb).mx1[1].firstName === "M2b", mine(vp, tb).mx1);
r = await put(capA.tok, ta, good(A)); ok("captain cannot change after the reveal", r[0] === 409 && /locked/.test(r[1].error), r);
ok("captain cannot remove after the reveal", (await call(capA.tok, "DELETE", `${L}?teamId=${ta.id}`))[0] === 409);
r = await put(dir, ta, { ...good(A), wd: [A.w2, `w3a${T}@example.org`] }); ok("club admin can still change one (late sub)", r[0] === 200, r);
vd = (await call(dir, "GET", E))[1];
ok("admin sees emails in the lineups, change is saved", mine(vd, ta).wd.some((p) => p.firstName === "W3a") && !!mine(vd, ta).wd[0].email, mine(vd, ta));
// result entered: lineups stay, captains locked
await call(dir, "PUT", `/mlp-ties/${tie.id}/score`, { scores: { wd: [21, 5], md: [21, 7], mx1: [21, 9], mx2: [21, 11] } });
ok("lineups still shown after the result", (await call(null, "GET", E))[1].ties[0].lineups.revealed);
// reset removes them
await call(dir, "DELETE", `${E}/schedule`);
ok("resetting the schedule removes the lineups", sql(`select count(*) from mlp_lineups l join mlp_teams t on t.id=l.team_id where t.event_id='${ev.id}'`) === "0");
await call(dir, "DELETE", E);
sql(`delete from players where email like 'lin_${T}@example.org'`);
console.log(fail ? `${fail} FAILED` : "ALL PASS");
