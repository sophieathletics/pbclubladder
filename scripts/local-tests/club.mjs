import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import zlib from "node:zlib";
const B = "http://localhost:4599/api"; const pw = process.env.LOCAL_TEST_PW;
const sql = (q) => execSync(`psql -d pbcl_local_test -Atc "${q}"`).toString().trim();
const login = async (email) => (await (await fetch(B + "/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: pw }) })).json()).token;
const call = async (t, m, p, b) => { const r = await fetch(B + p, { method: m, headers: { "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: m === "GET" ? undefined : JSON.stringify(b ?? {}) }); return [r.status, await r.json().catch(() => ({}))]; };
let fails = 0; const ok = (n, c, x) => { if (!c) fails++; console.log(c ? "PASS" : "FAIL", n, c ? "" : JSON.stringify(x ?? "").slice(0, 400)); };
const mails = () => readFileSync(process.env.LOG, "utf8").split("\n").filter(l => l.includes("email not sent") && l.includes("Your schedule:")).map(l => JSON.parse(l));
const wait = () => new Promise(r => setTimeout(r, 800));
// a real 2x2 PNG
const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xffffffff; for (const v of b) x = t[(x ^ v) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2;
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(Buffer.from([0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255]))), chunk("IEND", Buffer.alloc(0))]);
const dataUrl = "data:image/png;base64," + png.toString("base64");

const dir = await login("director@local.test"), pl = await login("player@local.test");
const M = "/clubs/demo/manage";
let r = await call(dir, "PATCH", M, { address: "  12 Court Street ", zip: "94901" }); ok("address and zip saved", r[0] === 200 && r[1].address === "12 Court Street" && r[1].zip === "94901", r);
r = await call(null, "GET", "/clubs/demo"); ok("public club page has the address", (r[1].club ?? r[1]).address === "12 Court Street", r[1]);
ok("player cannot upload a logo", (await call(pl, "PUT", "/clubs/demo/logo", { dataUrl }))[0] === 403);
ok("logged out cannot upload", (await call(null, "PUT", "/clubs/demo/logo", { dataUrl }))[0] === 401);
ok("gif refused", (await call(dir, "PUT", "/clubs/demo/logo", { dataUrl: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" }))[0] === 400);
ok("svg refused", (await call(dir, "PUT", "/clubs/demo/logo", { dataUrl: "data:image/svg+xml;base64,PHN2Zy8+" }))[0] === 400);
ok("text renamed as png refused", (await call(dir, "PUT", "/clubs/demo/logo", { dataUrl: "data:image/png;base64," + Buffer.from("<script>alert(1)</script>").toString("base64") }))[0] === 400);
r = await call(dir, "PUT", "/clubs/demo/logo", { dataUrl: "data:image/png;base64," + Buffer.concat([png, Buffer.alloc(450 * 1024)]).toString("base64") }); ok("over 400 KB refused with a clear message", r[0] === 400 && /too large/.test(r[1].error), r);
r = await call(dir, "PUT", "/clubs/demo/logo", { dataUrl }); ok("png accepted", r[0] === 200 && /\/api\/clubs\/demo\/logo\?v=\d+$/.test(r[1].logoUrl), r);
let img = await fetch(r[1].logoUrl); let bytes = Buffer.from(await img.arrayBuffer());
ok("logo is served as the same image", img.status === 200 && img.headers.get("content-type") === "image/png" && bytes.equals(png), [img.status, img.headers.get("content-type"), bytes.length]);
ok("clubs list carries the link, not the image", JSON.stringify((await call(null, "GET", "/clubs"))[1]).length < 20000);
const first = r[1].logoUrl; await wait();
r = await call(dir, "PUT", "/clubs/demo/logo", { dataUrl }); ok("replacing gives a new link", r[1].logoUrl !== first);
r = await call(dir, "DELETE", "/clubs/demo/logo"); ok("logo removed", r[1].logoUrl === null && (await fetch(B + "/clubs/demo/logo")).status === 404, r);
r = await call(dir, "PATCH", M, { name: "Demo Pickleball Club" }); ok("other club saves untouched", r[0] === 200 && r[1].address === "12 Court Street");

// schedule email
const clubId = sql("select id from clubs where slug='demo'");
const [, ev] = await call(dir, "POST", "/mlp-events/demo", { clubId }); const E = `/mlp-events/${ev.id}`;
ok("no schedule yet: refused", (await call(dir, "POST", E + "/notify-schedule"))[0] === 409);
let d = (await call(dir, "GET", E))[1];
await call(dir, "PUT", `/mlp-teams/${d.teams[7].id}/paid`, { paid: true });
await call(dir, "PATCH", E, { location: "Courts 1 to 4" });
ok("schedule created", (await call(dir, "POST", E + "/schedule"))[0] === 201);
const t0 = d.teams[0];
sql(`update mlp_teams set captain_email='cap-notify@example.org', players = jsonb_set(jsonb_set(players, '{0,email}', '\\"cap-notify@example.org\\"'), '{1,email}', '\\"mate-notify@example.org\\"') where id='${t0.id}'`);
ok("player cannot notify", (await call(pl, "POST", E + "/notify-schedule"))[0] === 403);
const before = mails().length;
r = await call(dir, "POST", E + "/notify-schedule"); await wait();
ok("notify: 2 reachable players on 1 team (made-up addresses skipped)", r[0] === 200 && r[1].players === 2 && r[1].teams === 1 && r[1].hasAddress === true && !!r[1].scheduleNotifiedAt, r);
const sent = mails().slice(before);
ok("one email each, nobody else", sent.length === 2 && sent.map(m => [].concat(m.to).join()).sort().join() === "cap-notify@example.org,mate-notify@example.org", sent.map(m => m.to));
d = (await call(dir, "GET", E))[1]; ok("league remembers when it was sent", !!d.event.scheduleNotifiedAt);
// content check straight from the builder
const { sendMlpScheduleEmail } = { sendMlpScheduleEmail: null };
await call(dir, "DELETE", E);
await call(dir, "PATCH", M, { address: "", zip: "" });
console.log(fails ? `${fails} FAILED` : "ALL PASS");
