import { Router, type IRouter, type Request, type Response } from "express";
import {
  db, clubsTable, playersTable,
  sessionLaddersTable, sessionLadderEntriesTable, ladderSessionsTable, sessionRoundsTable, sessionGamesTable,
  type SessionAttendance,
} from "@workspace/db";
import { eq, and, asc, desc, inArray, isNull, sql } from "drizzle-orm";
import { oneAtATime } from "../lib/lock";
import { requireAuth, isClubAdmin, playerFromToken } from "../lib/auth";
import {
  computeStandings, pickByes, planUpDownRound, nextUpDownOrder, planMixerRound, buildPairHistory,
  type PartnerMode,
} from "../lib/sessionEngine";
import { sendWeeklySpotOpenedEmail } from "../lib/email";

const router: IRouter = Router();

type Ladder = typeof sessionLaddersTable.$inferSelect;
type Player = typeof playersTable.$inferSelect;

const PARTNER_MODES = ["rotating", "fixed"];
const COURT_MODES = ["updown", "mixer"];
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const clean = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const param = (req: Request, name: string) => String(req.params[name]);

async function optionalPlayer(req: Request): Promise<Player | null> {
  const header = req.headers.authorization;
  return playerFromToken(header?.startsWith("Bearer ") ? header.slice(7) : undefined);
}

async function loadLadder(id: string, res: Response): Promise<Ladder | null> {
  const [ladder] = await db.select().from(sessionLaddersTable).where(eq(sessionLaddersTable.id, id)).limit(1);
  if (!ladder) { res.status(404).json({ error: "Ladder not found" }); return null; }
  return ladder;
}

async function loadManagedLadder(req: Request, res: Response, id: string): Promise<Ladder | null> {
  const ladder = await loadLadder(id, res);
  if (!ladder) return null;
  if (!(await isClubAdmin((req as any).player, ladder.clubId))) {
    res.status(403).json({ error: "Not an admin of this club" });
    return null;
  }
  return ladder;
}

async function loadManagedSession(req: Request, res: Response) {
  const [session] = await db.select().from(ladderSessionsTable).where(eq(ladderSessionsTable.id, param(req, "sessionId"))).limit(1);
  if (!session) { res.status(404).json({ error: "Session not found" }); return null; }
  const ladder = await loadManagedLadder(req, res, session.ladderId);
  return ladder ? { session, ladder } : null;
}

// Entries that hold a spot. The waiting list is kept apart and takes no part in sessions or standings.
const activeEntries = (ladderId: string) =>
  db.select().from(sessionLadderEntriesTable)
    .where(and(eq(sessionLadderEntriesTable.ladderId, ladderId), isNull(sessionLadderEntriesTable.withdrawnAt), eq(sessionLadderEntriesTable.waitlisted, false)))
    .orderBy(asc(sessionLadderEntriesTable.seed), asc(sessionLadderEntriesTable.createdAt));

const waitingEntries = (ladderId: string) =>
  db.select().from(sessionLadderEntriesTable)
    .where(and(eq(sessionLadderEntriesTable.ladderId, ladderId), isNull(sessionLadderEntriesTable.withdrawnAt), eq(sessionLadderEntriesTable.waitlisted, true)))
    .orderBy(asc(sessionLadderEntriesTable.createdAt));

// Full when the cap is reached. People already waiting keep their turn: newcomers queue behind them.
const isFull = (ladder: Ladder, activeCount: number, waitingCount: number) =>
  ladder.maxPlayers != null && (activeCount >= ladder.maxPlayers || waitingCount > 0);

// Moves people in from the waiting list while there are free spots, first come first served, and tells them.
async function fillFromWaitlist(ladder: Ladder): Promise<void> {
  if (ladder.maxPlayers == null) {
    // No cap any more: everyone waiting gets in.
    ladder = { ...ladder, maxPlayers: Number.MAX_SAFE_INTEGER };
  }
  const entries = await activeEntries(ladder.id);
  const waiting = await waitingEntries(ladder.id);
  let seed = entries.reduce((m, e) => Math.max(m, e.seed), 0);
  const free = Math.max(0, ladder.maxPlayers! - entries.length);
  for (const w of waiting.slice(0, free)) {
    await db.update(sessionLadderEntriesTable).set({ waitlisted: false, seed: ++seed }).where(eq(sessionLadderEntriesTable.id, w.id));
    const ids = [w.player1Id, w.player2Id].filter((v): v is string => !!v);
    if (ids.length === 0) continue;
    const players = await db.select({ email: playersTable.email }).from(playersTable).where(inArray(playersTable.id, ids));
    const [club] = await db.select({ name: clubsTable.name }).from(clubsTable).where(eq(clubsTable.id, ladder.clubId)).limit(1);
    for (const p of players) sendWeeklySpotOpenedEmail(p.email, { ladderId: ladder.id, ladderName: ladder.name, clubName: club?.name }).catch(() => {});
  }
}

// A sub's results do not count for the entry they replaced that night.
function excludedResults(sessions: { id: string; attendance: SessionAttendance }[]): Set<string> {
  const out = new Set<string>();
  for (const s of sessions) {
    for (const [entryId, a] of Object.entries(s.attendance ?? {})) if (a.status === "sub") out.add(`${s.id}:${entryId}`);
  }
  return out;
}

async function ladderStandings(ladderId: string) {
  const entries = await activeEntries(ladderId);
  const sessions = await db.select().from(ladderSessionsTable)
    .where(eq(ladderSessionsTable.ladderId, ladderId)).orderBy(asc(ladderSessionsTable.sessionNumber));
  const games = await db.select().from(sessionGamesTable).where(eq(sessionGamesTable.ladderId, ladderId));
  const standings = computeStandings(entries.map((e) => e.id), games, excludedResults(sessions));
  return { entries, sessions, games, standings };
}

// ── Public ────────────────────────────────────────────────────────────────────

router.get("/session-ladders", async (req, res): Promise<void> => {
  const slug = clean(req.query.club);
  if (!slug) { res.status(400).json({ error: "club is required" }); return; }
  const [club] = await db.select().from(clubsTable).where(eq(clubsTable.slug, slug)).limit(1);
  if (!club) { res.json([]); return; }
  const player = await optionalPlayer(req);
  const manages = player ? await isClubAdmin(player, club.id) : false;
  if (club.status !== "approved" && !manages) { res.json([]); return; }

  const ladders = await db.select().from(sessionLaddersTable)
    .where(eq(sessionLaddersTable.clubId, club.id)).orderBy(desc(sessionLaddersTable.createdAt));
  const visible = ladders.filter((l) => manages || l.isActive);
  const out = await Promise.all(visible.map(async (l) => {
    const [entryCount] = await db.select({ count: sql<number>`count(*)::int` }).from(sessionLadderEntriesTable)
      .where(and(eq(sessionLadderEntriesTable.ladderId, l.id), isNull(sessionLadderEntriesTable.withdrawnAt), eq(sessionLadderEntriesTable.waitlisted, false)));
    const waitingCount = (await waitingEntries(l.id)).length;
    const sessions = await db.select({ date: ladderSessionsTable.date, status: ladderSessionsTable.status })
      .from(ladderSessionsTable).where(eq(ladderSessionsTable.ladderId, l.id)).orderBy(asc(ladderSessionsTable.sessionNumber));
    return { ...l, entryCount: entryCount?.count ?? 0, waitingCount, full: isFull(l, entryCount?.count ?? 0, waitingCount), sessions };
  }));
  res.json(out);
});

router.get("/session-ladders/:id", async (req, res): Promise<void> => {
  const ladder = await loadLadder(param(req, "id"), res);
  if (!ladder) return;
  const [club] = await db.select({ slug: clubsTable.slug, name: clubsTable.name, status: clubsTable.status })
    .from(clubsTable).where(eq(clubsTable.id, ladder.clubId)).limit(1);
  const player = await optionalPlayer(req);
  const canManage = player ? await isClubAdmin(player, ladder.clubId) : false;
  if (!canManage && (!ladder.isActive || club?.status !== "approved")) {
    res.status(404).json({ error: "Ladder not found" });
    return;
  }

  const { entries, sessions, games, standings } = await ladderStandings(ladder.id);
  const rounds = sessions.length > 0
    ? await db.select().from(sessionRoundsTable)
        .where(inArray(sessionRoundsTable.sessionId, sessions.map((s) => s.id))).orderBy(asc(sessionRoundsTable.roundNumber))
    : [];
  const myEntry = player ? entries.find((e) => e.player1Id === player.id || e.player2Id === player.id) : undefined;
  const waiting = await waitingEntries(ladder.id);
  const myWaiting = player ? waiting.findIndex((e) => e.player1Id === player.id || e.player2Id === player.id) : -1;

  res.json({
    ladder,
    club: club ? { slug: club.slug, name: club.name } : null,
    canManage,
    myEntryId: myEntry?.id ?? null,
    full: isFull(ladder, entries.length, waiting.length),
    waitlist: waiting.map((e) => ({ id: e.id, name: e.name })),
    myWaitlistPosition: myWaiting >= 0 ? myWaiting + 1 : null,
    // Emails and account links stay private; only names are public.
    entries: entries.map((e) => ({ id: e.id, name: e.name, seed: e.seed, hasAccount: !!(e.player1Id || e.player2Id) })),
    standings,
    sessions: sessions.map((s) => ({
      ...s,
      rounds: rounds.filter((r) => r.sessionId === s.id).map((r) => ({
        id: r.id, roundNumber: r.roundNumber, byes: r.byes,
        games: games.filter((g) => g.roundId === r.id).sort((a, b) => a.court - b.court || a.gameNumber - b.gameNumber),
      })),
    })),
  });
});

// ── Players: join / leave ─────────────────────────────────────────────────────

router.post("/session-ladders/:id/join", requireAuth, oneAtATime((req) => `wl:${req.params.id}`), async (req, res): Promise<void> => {
  const player: Player = (req as any).player;
  const ladder = await loadLadder(param(req, "id"), res);
  if (!ladder) return;
  if (!ladder.isActive || !ladder.signupOpen) { res.status(409).json({ error: "Sign-up is closed for this ladder" }); return; }
  const entries = await activeEntries(ladder.id);
  const waiting = await waitingEntries(ladder.id);
  if ([...entries, ...waiting].some((e) => e.player1Id === player.id || e.player2Id === player.id)) {
    res.status(409).json({ error: "You are already signed up" });
    return;
  }
  let name = player.fullName;
  if (ladder.partnerMode === "fixed") {
    const partnerName = clean(req.body?.partnerName);
    if (!partnerName) { res.status(400).json({ error: "Enter your partner's name" }); return; }
    name = `${player.fullName} & ${partnerName}`;
  }
  const waitlisted = isFull(ladder, entries.length, waiting.length);
  const seed = waitlisted ? 0 : entries.reduce((m, e) => Math.max(m, e.seed), 0) + 1;
  const [entry] = await db.insert(sessionLadderEntriesTable)
    .values({ ladderId: ladder.id, name, player1Id: player.id, seed, waitlisted }).returning();
  res.status(201).json({ id: entry.id, waitlisted, waitlistPosition: waitlisted ? waiting.length + 1 : null });
});

router.post("/session-ladders/:id/leave", requireAuth, oneAtATime((req) => `wl:${req.params.id}`), async (req, res): Promise<void> => {
  const player: Player = (req as any).player;
  const ladder = await loadLadder(param(req, "id"), res);
  if (!ladder) return;
  const mine = [...await activeEntries(ladder.id), ...await waitingEntries(ladder.id)].find((e) => e.player1Id === player.id || e.player2Id === player.id);
  if (!mine) { res.status(404).json({ error: "You are not signed up" }); return; }
  if (mine.waitlisted) await db.delete(sessionLadderEntriesTable).where(eq(sessionLadderEntriesTable.id, mine.id));
  else {
    await db.update(sessionLadderEntriesTable).set({ withdrawnAt: new Date() }).where(eq(sessionLadderEntriesTable.id, mine.id));
    await fillFromWaitlist(ladder);
  }
  res.json({ success: true });
});

// ── Club admin: ladder set-up ────────────────────────────────────────────────

function ladderFields(body: any, partial: boolean): { error?: string; values: Partial<typeof sessionLaddersTable.$inferInsert> } {
  const values: Partial<typeof sessionLaddersTable.$inferInsert> = {};
  if (!partial || body.name !== undefined) {
    const name = clean(body.name);
    if (!name) return { error: "Name is required", values };
    values.name = name;
  }
  if (body.description !== undefined) values.description = clean(body.description);
  if (body.location !== undefined) values.location = clean(body.location);
  if (body.startTime !== undefined) values.startTime = clean(body.startTime);
  if (body.partnerMode !== undefined) {
    if (!PARTNER_MODES.includes(body.partnerMode)) return { error: "partnerMode must be rotating or fixed", values };
    values.partnerMode = body.partnerMode;
  }
  if (body.courtMode !== undefined) {
    if (!COURT_MODES.includes(body.courtMode)) return { error: "courtMode must be updown or mixer", values };
    values.courtMode = body.courtMode;
  }
  for (const [key, min, max] of [["courts", 1, 50], ["gamePoints", 1, 99]] as const) {
    if (body[key] === undefined) continue;
    const n = Number(body[key]);
    if (!Number.isInteger(n) || n < min || n > max) return { error: `${key} must be a whole number between ${min} and ${max}`, values };
    values[key] = n;
  }
  if (body.maxPlayers !== undefined) {
    if (body.maxPlayers === null || body.maxPlayers === "") values.maxPlayers = null;
    else {
      const n = Number(body.maxPlayers);
      if (!Number.isInteger(n) || n < 2 || n > 500) return { error: "The maximum must be a whole number between 2 and 500, or empty for no limit", values };
      values.maxPlayers = n;
    }
  }
  if (body.signupOpen !== undefined) values.signupOpen = !!body.signupOpen;
  if (body.isActive !== undefined) values.isActive = !!body.isActive;
  return { values };
}

router.post("/session-ladders", requireAuth, async (req, res): Promise<void> => {
  const clubId = clean(req.body?.clubId);
  if (!clubId) { res.status(400).json({ error: "clubId is required" }); return; }
  const [club] = await db.select({ id: clubsTable.id }).from(clubsTable).where(eq(clubsTable.id, clubId)).limit(1);
  if (!club) { res.status(400).json({ error: "Club not found" }); return; }
  if (!(await isClubAdmin((req as any).player, clubId))) { res.status(403).json({ error: "Not an admin of this club" }); return; }

  const { error, values } = ladderFields(req.body, false);
  if (error) { res.status(400).json({ error }); return; }
  const dates: unknown[] = Array.isArray(req.body.dates) ? req.body.dates : [];
  if (dates.length === 0 || dates.length > 52 || !dates.every(isDate)) {
    res.status(400).json({ error: "Add at least one session date" });
    return;
  }
  const ladder = await db.transaction(async (tx) => {
    const [created] = await tx.insert(sessionLaddersTable).values({ ...values, clubId, name: values.name! }).returning();
    await tx.insert(ladderSessionsTable).values(
      [...(dates as string[])].sort().map((date, i) => ({ ladderId: created.id, sessionNumber: i + 1, date })),
    );
    return created;
  });
  res.status(201).json(ladder);
});

router.patch("/session-ladders/:id", requireAuth, async (req, res): Promise<void> => {
  const ladder = await loadManagedLadder(req, res, param(req, "id"));
  if (!ladder) return;
  const { error, values } = ladderFields(req.body ?? {}, true);
  if (error) { res.status(400).json({ error }); return; }
  if (values.partnerMode && values.partnerMode !== ladder.partnerMode) {
    const [entryCount] = await db.select({ count: sql<number>`count(*)::int` })
      .from(sessionLadderEntriesTable).where(eq(sessionLadderEntriesTable.ladderId, ladder.id));
    if ((entryCount?.count ?? 0) > 0) {
      res.status(409).json({ error: "The partner format cannot change once players are entered" });
      return;
    }
  }
  if (Object.keys(values).length === 0) { res.json(ladder); return; }
  const [updated] = await db.update(sessionLaddersTable).set(values).where(eq(sessionLaddersTable.id, ladder.id)).returning();
  // A higher (or removed) maximum lets people in from the waiting list.
  if (values.maxPlayers !== undefined) await fillFromWaitlist(updated);
  res.json(updated);
});

router.delete("/session-ladders/:id", requireAuth, async (req, res): Promise<void> => {
  const ladder = await loadManagedLadder(req, res, param(req, "id"));
  if (!ladder) return;
  const [scored] = await db.select({ count: sql<number>`count(*)::int` }).from(sessionGamesTable)
    .where(and(eq(sessionGamesTable.ladderId, ladder.id), sql`${sessionGamesTable.scoreA} is not null`));
  if ((scored?.count ?? 0) > 0 && (req as any).player.role !== "admin") {
    res.status(409).json({ error: "This ladder has results. Set it to inactive instead." });
    return;
  }
  await db.delete(sessionLaddersTable).where(eq(sessionLaddersTable.id, ladder.id));
  res.json({ success: true });
});

// ── Club admin: entries ──────────────────────────────────────────────────────

router.get("/session-ladders/:id/entries", requireAuth, async (req, res): Promise<void> => {
  const ladder = await loadManagedLadder(req, res, param(req, "id"));
  if (!ladder) return;
  const entries = await activeEntries(ladder.id);
  const ids = entries.flatMap((e) => [e.player1Id, e.player2Id]).filter((v): v is string => !!v);
  const players = ids.length > 0
    ? await db.select({ id: playersTable.id, email: playersTable.email }).from(playersTable).where(inArray(playersTable.id, ids))
    : [];
  const emailOf = new Map(players.map((p) => [p.id, p.email]));
  res.json(entries.map((e) => ({
    id: e.id, name: e.name, seed: e.seed,
    emails: [e.player1Id, e.player2Id].map((id) => (id ? emailOf.get(id) ?? null : null)).filter(Boolean),
  })));
});

router.post("/session-ladders/:id/entries", requireAuth, oneAtATime((req) => `wl:${req.params.id}`), async (req, res): Promise<void> => {
  const ladder = await loadManagedLadder(req, res, param(req, "id"));
  if (!ladder) return;
  const name = clean(req.body?.name);
  if (!name) { res.status(400).json({ error: "Name is required" }); return; }
  const entries = await activeEntries(ladder.id);
  const waiting = await waitingEntries(ladder.id);
  if (isFull(ladder, entries.length, waiting.length)) {
    res.status(409).json({ error: waiting.length > 0 && entries.length < ladder.maxPlayers!
      ? "People are on the waiting list for this ladder. Raise the maximum in Settings to add someone directly."
      : `This ladder is full (${ladder.maxPlayers}). Raise the maximum in Settings to add someone.` });
    return;
  }

  // Optional emails link the entry to existing accounts so those players can enter scores.
  const linked: (string | null)[] = [];
  for (const raw of [req.body.email1, req.body.email2]) {
    const email = clean(raw)?.toLowerCase();
    if (!email) { linked.push(null); continue; }
    const [p] = await db.select({ id: playersTable.id }).from(playersTable).where(eq(playersTable.email, email)).limit(1);
    if (!p) { res.status(400).json({ error: `No account found for ${email}. Leave the email empty or ask them to register first.` }); return; }
    if (linked.includes(p.id) || [...entries, ...waiting].some((e) => e.player1Id === p.id || e.player2Id === p.id)) {
      res.status(409).json({ error: `${email} is already entered in this ladder` });
      return;
    }
    linked.push(p.id);
  }
  const seed = entries.reduce((m, e) => Math.max(m, e.seed), 0) + 1;
  const [entry] = await db.insert(sessionLadderEntriesTable)
    .values({ ladderId: ladder.id, name, player1Id: linked[0], player2Id: linked[1], seed }).returning();
  res.status(201).json(entry);
});

// Starting order for the first night: the list of entry ids, best first.
router.put("/session-ladders/:id/seeds", requireAuth, async (req, res): Promise<void> => {
  const ladder = await loadManagedLadder(req, res, param(req, "id"));
  if (!ladder) return;
  const order: unknown = req.body?.order;
  const entries = await activeEntries(ladder.id);
  const known = new Set(entries.map((e) => e.id));
  if (!Array.isArray(order) || order.length !== entries.length || new Set(order).size !== order.length || !order.every((id) => known.has(id))) {
    res.status(400).json({ error: "order must list every entry exactly once" });
    return;
  }
  await db.transaction(async (tx) => {
    for (let i = 0; i < order.length; i++) {
      await tx.update(sessionLadderEntriesTable).set({ seed: i + 1 }).where(eq(sessionLadderEntriesTable.id, order[i]));
    }
  });
  res.json({ success: true });
});

router.delete("/session-ladders/:id/entries/:entryId", requireAuth, async (req, res): Promise<void> => {
  const ladder = await loadManagedLadder(req, res, param(req, "id"));
  if (!ladder) return;
  const entryId = param(req, "entryId");
  const [played] = await db.select({ count: sql<number>`count(*)::int` }).from(sessionGamesTable)
    .where(and(
      eq(sessionGamesTable.ladderId, ladder.id),
      sql`(${sessionGamesTable.sideA} ? ${entryId} or ${sessionGamesTable.sideB} ? ${entryId})`,
    ));
  const where = and(eq(sessionLadderEntriesTable.id, entryId), eq(sessionLadderEntriesTable.ladderId, ladder.id));
  // Keep entries that have played so past games still show a name.
  if ((played?.count ?? 0) > 0) await db.update(sessionLadderEntriesTable).set({ withdrawnAt: new Date() }).where(where);
  else await db.delete(sessionLadderEntriesTable).where(where);
  await fillFromWaitlist(ladder);
  res.json({ success: true });
});

// ── Club admin: sessions ─────────────────────────────────────────────────────

router.post("/session-ladders/:id/sessions", requireAuth, async (req, res): Promise<void> => {
  const ladder = await loadManagedLadder(req, res, param(req, "id"));
  if (!ladder) return;
  if (!isDate(req.body?.date)) { res.status(400).json({ error: "date is required" }); return; }
  const [last] = await db.select({ n: sql<number>`coalesce(max(${ladderSessionsTable.sessionNumber}), 0)::int` })
    .from(ladderSessionsTable).where(eq(ladderSessionsTable.ladderId, ladder.id));
  const [session] = await db.insert(ladderSessionsTable)
    .values({ ladderId: ladder.id, sessionNumber: (last?.n ?? 0) + 1, date: req.body.date }).returning();
  res.status(201).json(session);
});

router.patch("/ladder-sessions/:sessionId", requireAuth, async (req, res): Promise<void> => {
  const ctx = await loadManagedSession(req, res);
  if (!ctx) return;
  const updates: Partial<typeof ladderSessionsTable.$inferInsert> = {};
  if (req.body?.date !== undefined) {
    if (!isDate(req.body.date)) { res.status(400).json({ error: "Invalid date" }); return; }
    updates.date = req.body.date;
  }
  if (req.body?.status !== undefined) {
    if (!["scheduled", "live", "done"].includes(req.body.status)) { res.status(400).json({ error: "Invalid status" }); return; }
    updates.status = req.body.status;
  }
  if (req.body?.attendance !== undefined) {
    const attendance: SessionAttendance = {};
    for (const [entryId, raw] of Object.entries(req.body.attendance ?? {})) {
      const a = raw as any;
      if (a?.status === "absent") attendance[entryId] = { status: "absent" };
      else if (a?.status === "sub") attendance[entryId] = { status: "sub", subName: clean(a.subName) ?? "Sub" };
    }
    updates.attendance = attendance;
  }
  if (Object.keys(updates).length === 0) { res.json(ctx.session); return; }
  const [updated] = await db.update(ladderSessionsTable).set(updates).where(eq(ladderSessionsTable.id, ctx.session.id)).returning();
  res.json(updated);
});

router.delete("/ladder-sessions/:sessionId", requireAuth, async (req, res): Promise<void> => {
  const ctx = await loadManagedSession(req, res);
  if (!ctx) return;
  const [rounds] = await db.select({ count: sql<number>`count(*)::int` })
    .from(sessionRoundsTable).where(eq(sessionRoundsTable.sessionId, ctx.session.id));
  if ((rounds?.count ?? 0) > 0) { res.status(409).json({ error: "This session already has rounds" }); return; }
  await db.delete(ladderSessionsTable).where(eq(ladderSessionsTable.id, ctx.session.id));
  res.json({ success: true });
});

// ── Club admin: rounds ───────────────────────────────────────────────────────

router.post("/ladder-sessions/:sessionId/rounds", requireAuth, oneAtATime((req) => `wls:${req.params.sessionId}`), async (req, res): Promise<void> => {
  const ctx = await loadManagedSession(req, res);
  if (!ctx) return;
  const { session, ladder } = ctx;
  const mode = ladder.partnerMode as PartnerMode;

  const { entries, standings, games: allGames } = await ladderStandings(ladder.id);
  const present = entries.filter((e) => session.attendance?.[e.id]?.status !== "absent").map((e) => e.id);
  const needed = mode === "rotating" ? 4 : 2;
  if (present.length < needed) {
    res.status(409).json({ error: `At least ${needed} ${mode === "rotating" ? "players" : "pairs"} must be present to start a round` });
    return;
  }

  const rounds = await db.select().from(sessionRoundsTable)
    .where(eq(sessionRoundsTable.sessionId, session.id)).orderBy(asc(sessionRoundsTable.roundNumber));
  const last = rounds[rounds.length - 1];
  const sessionGames = allGames.filter((g) => g.sessionId === session.id);
  const lastGames = last ? sessionGames.filter((g) => g.roundId === last.id) : [];
  if (lastGames.some((g) => g.scoreA == null || g.scoreB == null)) {
    res.status(409).json({ error: "Enter every score for the current round first" });
    return;
  }

  // Ladder order going into this round: carried from the last round tonight, otherwise overall standings.
  const base = last
    ? (ladder.courtMode === "updown" ? nextUpDownOrder(last.order, last.byes, lastGames) : last.order)
    : standings.map((s) => s.entryId);
  const presentSet = new Set(present);
  const order = [...base.filter((id) => presentSet.has(id)), ...present.filter((id) => !base.includes(id))];

  const byeCounts = new Map<string, number>();
  for (const r of rounds) for (const id of r.byes) byeCounts.set(id, (byeCounts.get(id) ?? 0) + 1);
  const { active, byes } = pickByes(order, mode, ladder.courts, byeCounts);
  const planned = ladder.courtMode === "updown"
    ? planUpDownRound(active, mode)
    : planMixerRound(active, mode, buildPairHistory(sessionGames));

  const round = await db.transaction(async (tx) => {
    const [created] = await tx.insert(sessionRoundsTable)
      .values({ sessionId: session.id, roundNumber: (last?.roundNumber ?? 0) + 1, order, byes }).returning();
    await tx.insert(sessionGamesTable).values(
      planned.map((g) => ({ ...g, roundId: created.id, sessionId: session.id, ladderId: ladder.id })),
    );
    if (session.status !== "live") await tx.update(ladderSessionsTable).set({ status: "live" }).where(eq(ladderSessionsTable.id, session.id));
    return created;
  });
  res.status(201).json(round);
});

// Undo the latest round (wrong check-in, started too early).
router.delete("/ladder-sessions/:sessionId/rounds/latest", requireAuth, async (req, res): Promise<void> => {
  const ctx = await loadManagedSession(req, res);
  if (!ctx) return;
  const [last] = await db.select().from(sessionRoundsTable)
    .where(eq(sessionRoundsTable.sessionId, ctx.session.id)).orderBy(desc(sessionRoundsTable.roundNumber)).limit(1);
  if (!last) { res.status(404).json({ error: "No round to remove" }); return; }
  await db.delete(sessionRoundsTable).where(eq(sessionRoundsTable.id, last.id));
  res.json({ success: true });
});

// ── Scores ───────────────────────────────────────────────────────────────────

router.put("/session-games/:gameId/score", requireAuth, async (req, res): Promise<void> => {
  const player: Player = (req as any).player;
  const [game] = await db.select().from(sessionGamesTable).where(eq(sessionGamesTable.id, param(req, "gameId"))).limit(1);
  if (!game) { res.status(404).json({ error: "Game not found" }); return; }
  const ladder = await loadLadder(game.ladderId, res);
  if (!ladder) return;

  if (!(await isClubAdmin(player, ladder.clubId))) {
    // Players may score their own game while its round is the current one.
    const sides = [...game.sideA, ...game.sideB];
    const mine = await db.select({ id: sessionLadderEntriesTable.id }).from(sessionLadderEntriesTable)
      .where(and(
        inArray(sessionLadderEntriesTable.id, sides),
        sql`(${sessionLadderEntriesTable.player1Id} = ${player.id} or ${sessionLadderEntriesTable.player2Id} = ${player.id})`,
      ));
    const [latest] = await db.select({ id: sessionRoundsTable.id }).from(sessionRoundsTable)
      .where(eq(sessionRoundsTable.sessionId, game.sessionId)).orderBy(desc(sessionRoundsTable.roundNumber)).limit(1);
    const [session] = await db.select({ status: ladderSessionsTable.status }).from(ladderSessionsTable)
      .where(eq(ladderSessionsTable.id, game.sessionId)).limit(1);
    if (mine.length === 0 || latest?.id !== game.roundId || session?.status !== "live") {
      res.status(403).json({ error: "Only the club admin or a player in this game can enter the score, during the current round" });
      return;
    }
  }

  const clear = req.body?.scoreA === null && req.body?.scoreB === null;
  const scoreA = Number(req.body?.scoreA);
  const scoreB = Number(req.body?.scoreB);
  if (!clear) {
    const ok = (n: number) => Number.isInteger(n) && n >= 0 && n <= 99;
    if (req.body?.scoreA == null || req.body?.scoreB == null || req.body.scoreA === "" || req.body.scoreB === "" || !ok(scoreA) || !ok(scoreB)) {
      res.status(400).json({ error: "Enter both scores as whole numbers" });
      return;
    }
    if (scoreA === scoreB) { res.status(400).json({ error: "A game cannot end in a tie" }); return; }
    if (ladder.gamePoints > 0 && Math.max(scoreA, scoreB) < ladder.gamePoints) {
      res.status(400).json({ error: `${scoreA}-${scoreB} cannot be right: games are played to ${ladder.gamePoints}, so the winner needs at least ${ladder.gamePoints} points.` });
      return;
    }
  }
  const [updated] = await db.update(sessionGamesTable)
    .set({ scoreA: clear ? null : scoreA, scoreB: clear ? null : scoreB, updatedAt: new Date() })
    .where(eq(sessionGamesTable.id, game.id)).returning();
  res.json(updated);
});

export default router;
