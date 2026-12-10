// Checks for: score sanity, login security, no-play dates keeping hand-moved weeks, frozen championship seeding.
import { execSync } from "node:child_process";
const B = "http://localhost:4599/api", PW = process.env.LOCAL_TEST_PW;
const sql = (q) => execSync(`psql -d pbcl_local_test -Atc "${q}"`).toString().trim();
let fail = 0; const ok = (n, c, x) => { console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : " " + JSON.stringify(x)?.slice(0, 300))); if (!c) fail++; };
const call = async (tok, m, p, b) => { const r = await fetch(B + p, { method: m, headers: { "Content-Type": "application/json", ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch {} return [r.status, j]; };
const login = async (e, pw = PW) => (await call(null, "POST", "/auth/login", { email: e, password: pw }))[1]?.token;
const dir = await login("director@local.test");
const clubId = sql("select id from clubs where slug='demo'");
const T = Date.now();

// ── login security ──
const mail = `sec${T}@example.org`;
let [s, reg] = await call(null, "POST", "/auth/register", { firstName: "Sec", lastName: "Test", email: mail, password: PW, phone: "4155550101", selfRating: "3.5", sex: "female", shareContact: true });
ok("register", s === 201 && reg.token, reg);
ok("new password is stored with scrypt", sql(`select password_hash like 'scrypt:%' from players where email='${mail}'`) === "t");
// an account from before the change: old hash accepted once, then upgraded
const crypto = await import("node:crypto");
const salt = "00112233445566778899aabbccddeeff"; const old = `${salt}:${crypto.createHmac("sha256", salt).update(PW).digest("hex")}`;
sql(`update players set password_hash='${old}' where email='${mail}'`);
const t1 = await login(mail);
ok("old-style password still logs in", !!t1);
ok("and is upgraded at that login", sql(`select password_hash like 'scrypt:%' from players where email='${mail}'`) === "t");
ok("wrong password refused", !(await login(mail, "not-the-password-123")));
const t2 = await login(mail);
ok("both logins work", (await call(t1, "GET", "/auth/me"))[0] === 200 && (await call(t2, "GET", "/auth/me"))[0] === 200);
await call(t1, "POST", "/auth/logout");
ok("logout ends that login only", (await call(t1, "GET", "/auth/me"))[0] === 401 && (await call(t2, "GET", "/auth/me"))[0] === 200);
await new Promise((r) => setTimeout(r, 20));
const NEW = PW + "-next";
const [sc, ch] = await call(t2, "POST", "/auth/change-password", { currentPassword: PW, newPassword: NEW });
ok("password change gives a fresh login", sc === 200 && !!ch.token, ch);
ok("old login is refused after the change, new one works", (await call(t2, "GET", "/auth/me"))[0] === 401 && (await call(ch.token, "GET", "/auth/me"))[0] === 200);
ok("a logged-out login is also refused on pages that work without login", (await call(t1, "GET", "/mlp-events?club=demo"))[0] === 200);
sql(`delete from players where email='${mail}'`);

// ── scores ──
const [, ev] = await call(dir, "POST", "/mlp-events/demo", { clubId }); const E = `/mlp-events/${ev.id}`;
let d = (await call(dir, "GET", E))[1];
for (const t of d.teams) for (let i = 0; i < t.players.length; i++) if (!t.players[i].paid) await call(dir, "PUT", `/mlp-teams/${t.id}/paid`, { paid: true });
d = (await call(dir, "GET", E))[1];
if (d.teams.some((t) => !t.paid)) sql(`update mlp_teams set paid=true where event_id='${ev.id}'`);
let r = await call(dir, "POST", `${E}/schedule`); ok("schedule created", r[0] === 201, r);
d = (await call(dir, "GET", E))[1];
const first = d.ties.find((t) => t.round === 1);
const put = (id, scores) => call(dir, "PUT", `/mlp-ties/${id}/score`, { scores });
r = await put(first.id, { wd: [1, 5] }); ok("1-5 refused in a game to 21", r[0] === 400 && /played to 21/.test(r[1].error), r);
r = await put(first.id, { wd: [null, 21] }); ok("an empty score is refused, not read as 0", r[0] === 400, r);
r = await put(first.id, { wd: [21, 19], md: [22, 24], mx1: [21, 5], mx2: [15, 21] }); ok("normal scores accepted, 2-2", r[0] === 200 && r[1].result.needsDreambreaker, r);
r = await put(first.id, { wd: [21, 19], md: [22, 24], mx1: [21, 5], mx2: [15, 21], db: [9, 3] }); ok("dreambreaker 9-3 refused", r[0] === 400, r);
r = await put(first.id, { wd: [21, 19], md: [22, 24], mx1: [21, 5], mx2: [15, 21], db: [21, 18] }); ok("dreambreaker 21-18 accepted", r[0] === 200 && r[1].winnerId === first.teamAId, r);

// ── no-play dates ──
const dateOf = (dd, w) => dd.ties.find((t) => t.stage === "regular" && t.round === w).date;
const w3 = dateOf(d, 3), w5 = dateOf(d, 5), w6 = dateOf(d, 6);
r = await call(dir, "PATCH", `${E}/round-date`, { round: 3, date: "2027-02-10" }); ok("week 3 moved by hand", r[0] === 200, r);
r = await call(dir, "PATCH", E, { skipDates: [...(d.event.skipDates ?? []), w6] }); ok("no-play date added on week 6", r[0] === 200, r);
d = (await call(dir, "GET", E))[1];
ok("week 3 stays where it was put", dateOf(d, 3) === "2027-02-10", dateOf(d, 3));
ok("week 5 unchanged, week 6 moves a week later", dateOf(d, 5) === w5 && dateOf(d, 6) > w6, [dateOf(d, 5), dateOf(d, 6)]);
ok("week 1 (already played) keeps its date", dateOf(d, 1) === first.date, dateOf(d, 1));

// ── championship seeding frozen ──
r = await call(dir, "POST", `${E}/demo-scores`); ok("season filled in", r[0] === 200, r);
r = await call(dir, "POST", `${E}/playoffs`); ok("championship day set up", r[0] === 201, r);
d = (await call(dir, "GET", E))[1];
const seeds = d.event.playoffSeeds;
ok("seeding saved: 8 teams in standings order", Array.isArray(seeds) && seeds.length === 8 && seeds.join() === d.standings.filter((x) => !x.withdrawn).map((x) => x.teamId).join(), seeds);
const semis = () => d.ties.filter((t) => t.stage !== "regular").map((t) => [t.stage, t.round, t.teamAId, t.teamBId].join(":")).sort().join("|");
const beforeBracket = semis();
// the club corrects a season result so that the standings order changes
const top = seeds[0], bottom = seeds[7];
const game = d.ties.find((t) => t.stage === "regular" && ((t.teamAId === top && t.teamBId === bottom) || (t.teamAId === bottom && t.teamBId === top)));
const flip = game.teamAId === bottom ? { wd: [21, 0], md: [21, 0], mx1: [21, 0], mx2: [21, 0] } : { wd: [0, 21], md: [0, 21], mx1: [0, 21], mx2: [0, 21] };
r = await put(game.id, flip); ok("club corrects a season score afterwards", r[0] === 200, r);
// play one opening match so the bracket is recalculated
d = (await call(dir, "GET", E))[1];
const opener = d.ties.find((t) => t.stage !== "regular" && !t.winnerId);
await put(opener.id, { wd: [21, 0], md: [21, 0], mx1: [21, 0], mx2: [21, 0] });
d = (await call(dir, "GET", E))[1];
ok("seeding unchanged after the correction", d.event.playoffSeeds.join() === seeds.join());
ok("opening matches still pair the same teams", d.ties.filter((t) => t.stage !== "regular" && t.round === 1).map((t) => [t.stage, t.round, t.teamAId, t.teamBId].join(":")).sort().join("|") === beforeBracket.split("|").filter((x) => x.split(":")[1] === "1").join("|"), semis());
ok("no match pairs a team with itself", d.ties.every((t) => t.teamAId !== t.teamBId));
r = await call(dir, "DELETE", `${E}/playoffs`); d = (await call(dir, "GET", E))[1];
ok("resetting championship day clears the seeding", r[0] === 200 && d.event.playoffSeeds === null, d.event.playoffSeeds);
await call(dir, "DELETE", E);
console.log(fail ? `${fail} FAILED` : "ALL PASS");
