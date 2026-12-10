import { Router, type IRouter, type Request, type Response } from "express";
import { db, clubsTable, playersTable, mlpEventsTable, mlpTeamsTable, mlpTiesTable, type MlpPlayer } from "@workspace/db";
import { eq, and, asc, desc, inArray, ne, sql } from "drizzle-orm";
import { requireAuth, isClubAdmin, parseToken } from "../lib/auth";
import {
  tieResult, cleanScores, seasonSchedule, computeTeamStandings,
  scheduleDates, nextPlayDate, championshipOpeners, championshipFollowUps, finalPlacings,
} from "../lib/mlpEngine";

const router: IRouter = Router();

type Event = typeof mlpEventsTable.$inferSelect;
type Tie = typeof mlpTiesTable.$inferSelect;
type Player = typeof playersTable.$inferSelect;

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const clean = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const param = (req: Request, name: string) => String(req.params[name]);
const GAME_POINTS = [15, 21];

// Optional whole number within a range; "" or null clears it. Returns undefined when invalid.
function optionalInt(v: unknown, min: number, max: number): number | null | undefined {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
}

async function optionalPlayer(req: Request): Promise<Player | null> {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : null;
  const parsed = token ? parseToken(token) : null;
  if (!parsed) return null;
  const [player] = await db.select().from(playersTable).where(eq(playersTable.id, parsed.playerId));
  return player && player.isActive ? player : null;
}

async function loadEvent(id: string, res: Response): Promise<Event | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) { res.status(404).json({ error: "Event not found" }); return null; }
  const [event] = await db.select().from(mlpEventsTable).where(eq(mlpEventsTable.id, id)).limit(1);
  if (!event) { res.status(404).json({ error: "Event not found" }); return null; }
  return event;
}

async function loadManagedEvent(req: Request, res: Response, id: string): Promise<Event | null> {
  const event = await loadEvent(id, res);
  if (!event) return null;
  if (!(await isClubAdmin((req as any).player, event.clubId))) {
    res.status(403).json({ error: "Not an admin of this club" });
    return null;
  }
  return event;
}

const eventTeams = (eventId: string) =>
  db.select().from(mlpTeamsTable).where(eq(mlpTeamsTable.eventId, eventId)).orderBy(asc(mlpTeamsTable.createdAt));
const eventTies = (eventId: string) =>
  db.select().from(mlpTiesTable).where(eq(mlpTiesTable.eventId, eventId)).orderBy(asc(mlpTiesTable.round), asc(mlpTiesTable.updatedAt));

const EMAIL_RE = /^\S+@\S+\.\S+$/;

function personInput(raw: any, who: string, emailRequired: boolean): { error: string } | { person: MlpPlayer } {
  const firstName = clean(raw?.firstName), lastName = clean(raw?.lastName);
  const email = clean(raw?.email)?.toLowerCase() ?? null;
  if (!firstName || !lastName) return { error: `${who}: first and last name are required` };
  if (raw?.gender !== "F" && raw?.gender !== "M") return { error: `${who}: choose woman or man` };
  if (emailRequired && !email) return { error: `${who}: email is required` };
  if (email && !EMAIL_RE.test(email)) return { error: `${who}: the email doesn't look right` };
  return { person: { firstName, lastName, gender: raw.gender, email } };
}

function teamInput(body: any): { error: string } | { values: { name: string; players: MlpPlayer[]; captainName: string; captainEmail: string } } {
  const name = clean(body.name);
  if (!name) return { error: "Team name is required" };
  const captain = personInput(body.captain, "Captain", true);
  if ("error" in captain) return captain;
  const players: MlpPlayer[] = [{ ...captain.person, isCaptain: true }];
  const others = Array.isArray(body.players) ? body.players.slice(0, 11) : [];
  for (let i = 0; i < others.length; i++) {
    const p = personInput(others[i], `Player ${i + 2}`, true);
    if ("error" in p) return p;
    players.push(p.person);
  }
  const emails = players.map((p) => p.email).filter(Boolean);
  if (new Set(emails).size !== emails.length) return { error: "Two players on this team have the same email" };
  return { values: { name, players, captainName: `${captain.person.firstName} ${captain.person.lastName}`, captainEmail: captain.person.email! } };
}

// Older rows may hold plain names; always hand back the full shape.
function teamPlayers(team: { players: unknown }): MlpPlayer[] {
  const list = Array.isArray(team.players) ? team.players : [];
  return list.map((p: any) => typeof p === "string"
    ? { firstName: p, lastName: "", gender: "F" as const, email: null }
    : { firstName: p.firstName ?? "", lastName: p.lastName ?? "", gender: p.gender === "M" ? "M" as const : "F" as const, email: p.email ?? null, isCaptain: !!p.isCaptain });
}

// No-play dates: a short list of valid dates, sorted, without doubles. Returns undefined when invalid.
function skipDatesInput(v: unknown): string[] | undefined {
  if (v === null || v === undefined) return [];
  if (!Array.isArray(v) || v.length > 20 || !v.every(isDate)) return undefined;
  return Array.from(new Set(v as string[])).sort();
}

async function rankedTeamIds(eventId: string, ties: Tie[]): Promise<string[]> {
  const teams = await eventTeams(eventId);
  return computeTeamStandings(teams.map((t) => t.id), ties.filter((t) => t.stage === "regular")).map((s) => s.teamId);
}

// Keeps the second matches of championship day in step with the results of the first ones.
async function syncPlayoffs(eventId: string): Promise<void> {
  const ties = await eventTies(eventId);
  const playoff = ties.filter((t) => t.stage !== "regular");
  if (playoff.length === 0) return;
  const { wanted, waiting } = championshipFollowUps(await rankedTeamIds(eventId, ties), playoff);

  const untouched = playoff.filter((t) => waiting.includes(t.stage) && Object.keys(t.scores ?? {}).length === 0).map((t) => t.id);
  if (untouched.length > 0) await db.delete(mlpTiesTable).where(inArray(mlpTiesTable.id, untouched));

  for (const w of wanted) {
    const existing = playoff.find((t) => t.stage === w.stage);
    if (!existing) {
      await db.insert(mlpTiesTable).values({ eventId, date: playoff[0].date, ...w });
    } else if (existing.teamAId !== w.teamAId || existing.teamBId !== w.teamBId) {
      await db.update(mlpTiesTable)
        .set({ teamAId: w.teamAId, teamBId: w.teamBId, scores: {}, winnerId: null, updatedAt: new Date() })
        .where(eq(mlpTiesTable.id, existing.id));
    }
  }
}

// ── Public ────────────────────────────────────────────────────────────────────

router.get("/mlp-events", async (req, res): Promise<void> => {
  const slug = clean(req.query.club);
  if (!slug) { res.status(400).json({ error: "club is required" }); return; }
  const [club] = await db.select().from(clubsTable).where(eq(clubsTable.slug, slug)).limit(1);
  if (!club) { res.json([]); return; }
  const player = await optionalPlayer(req);
  const manages = player ? await isClubAdmin(player, club.id) : false;
  if (club.status !== "approved" && !manages) { res.json([]); return; }

  const events = await db.select().from(mlpEventsTable)
    .where(eq(mlpEventsTable.clubId, club.id)).orderBy(desc(mlpEventsTable.createdAt));
  const out = await Promise.all(events.filter((e) => manages || e.isActive).map(async (e) => {
    const [teamCount] = await db.select({ count: sql<number>`count(*)::int` }).from(mlpTeamsTable).where(eq(mlpTeamsTable.eventId, e.id));
    const [weeks] = await db.select({ count: sql<number>`count(distinct ${mlpTiesTable.round})::int` }).from(mlpTiesTable)
      .where(and(eq(mlpTiesTable.eventId, e.id), eq(mlpTiesTable.stage, "regular")));
    return { ...e, teamCount: teamCount?.count ?? 0, weekCount: weeks?.count ?? 0 };
  }));
  res.json(out);
});

router.get("/mlp-events/:id", async (req, res): Promise<void> => {
  const event = await loadEvent(param(req, "id"), res);
  if (!event) return;
  const [club] = await db.select({ slug: clubsTable.slug, name: clubsTable.name, status: clubsTable.status })
    .from(clubsTable).where(eq(clubsTable.id, event.clubId)).limit(1);
  const player = await optionalPlayer(req);
  const canManage = player ? await isClubAdmin(player, event.clubId) : false;
  if (!canManage && (!event.isActive || club?.status !== "approved")) {
    res.status(404).json({ error: "Event not found" });
    return;
  }
  const teams = await eventTeams(event.id);
  const ties = await eventTies(event.id);
  const regular = ties.filter((t) => t.stage === "regular");
  const myEmail = player?.email.toLowerCase();

  res.json({
    event,
    club: club ? { slug: club.slug, name: club.name } : null,
    canManage,
    myTeamIds: myEmail ? teams.filter((t) => t.captainEmail === myEmail).map((t) => t.id) : [],
    // Teams I play for (captain included), matched on the email the club entered for me.
    myMemberTeamIds: myEmail ? teams.filter((t) => teamPlayers(t).some((p) => p.email === myEmail)).map((t) => t.id) : [],
    // Emails stay private; only club admins see them.
    teams: teams.map((t) => ({
      id: t.id, name: t.name, captainName: t.captainName,
      players: teamPlayers(t).map((p) => (canManage ? p : { ...p, email: null })),
      ...(canManage ? { captainEmail: t.captainEmail } : {}),
    })),
    ties: ties.map((t) => ({ ...t, result: tieResult(t.scores ?? {}) })),
    standings: computeTeamStandings(teams.map((t) => t.id), regular),
    regularComplete: regular.length > 0 && regular.every((t) => t.winnerId),
    placings: finalPlacings(
      computeTeamStandings(teams.map((t) => t.id), regular).map((s) => s.teamId),
      ties.filter((t) => t.stage !== "regular"),
    ),
  });
});

// Leagues where my email is on a team, so a player can find their league after logging in.
router.get("/my-mlp-events", requireAuth, async (req, res): Promise<void> => {
  const email = ((req as any).player as Player).email.toLowerCase();
  const rows = await db.select({
    id: mlpEventsTable.id, name: mlpEventsTable.name, firstDate: mlpEventsTable.firstDate,
    teamName: mlpTeamsTable.name, captainEmail: mlpTeamsTable.captainEmail,
    clubName: clubsTable.name, clubSlug: clubsTable.slug,
  }).from(mlpTeamsTable)
    .innerJoin(mlpEventsTable, eq(mlpTeamsTable.eventId, mlpEventsTable.id))
    .innerJoin(clubsTable, eq(mlpEventsTable.clubId, clubsTable.id))
    .where(and(
      eq(mlpEventsTable.isActive, true), eq(clubsTable.status, "approved"),
      sql`(${mlpTeamsTable.captainEmail} = ${email} or ${mlpTeamsTable.players} @> ${JSON.stringify([{ email }])}::jsonb)`,
    ))
    .orderBy(desc(mlpEventsTable.createdAt));
  res.json(rows.map(({ captainEmail, ...r }) => ({ ...r, isCaptain: captainEmail === email })));
});

// ── Club admin: events ────────────────────────────────────────────────────────

router.post("/mlp-events", requireAuth, async (req, res): Promise<void> => {
  const clubId = clean(req.body.clubId);
  if (!clubId || !(await isClubAdmin((req as any).player, clubId))) { res.status(403).json({ error: "Not an admin of this club" }); return; }
  const name = clean(req.body.name);
  if (!name) { res.status(400).json({ error: "Name is required" }); return; }
  const gamePoints = Number(req.body.gamePoints ?? 15);
  if (!GAME_POINTS.includes(gamePoints)) { res.status(400).json({ error: "Games are played to 15 or 21" }); return; }
  if (req.body.firstDate && !isDate(req.body.firstDate)) { res.status(400).json({ error: "Invalid date" }); return; }
  const regularWeeks = optionalInt(req.body.regularWeeks, 1, 30);
  if (regularWeeks === undefined) { res.status(400).json({ error: "Round-robin weeks must be between 1 and 30" }); return; }
  const maxTeams = optionalInt(req.body.maxTeams, 2, 64);
  if (maxTeams === undefined) { res.status(400).json({ error: "Maximum teams must be between 2 and 64" }); return; }
  const skipDates = skipDatesInput(req.body.skipDates);
  if (!skipDates) { res.status(400).json({ error: "One of the no-play dates is not valid" }); return; }
  const [event] = await db.insert(mlpEventsTable).values({
    clubId, name, gamePoints, firstDate: req.body.firstDate || null, regularWeeks, maxTeams, skipDates,
    signupOpen: !!req.body.signupOpen,
    description: clean(req.body.description), location: clean(req.body.location), startTime: clean(req.body.startTime),
  }).returning();
  res.status(201).json(event);
});

router.patch("/mlp-events/:id", requireAuth, async (req, res): Promise<void> => {
  const event = await loadManagedEvent(req, res, param(req, "id"));
  if (!event) return;
  const b = req.body;
  const updates: Partial<typeof mlpEventsTable.$inferInsert> = {};
  if (b.name !== undefined) {
    if (!clean(b.name)) { res.status(400).json({ error: "Name cannot be empty" }); return; }
    updates.name = clean(b.name)!;
  }
  if (b.description !== undefined) updates.description = clean(b.description);
  if (b.location !== undefined) updates.location = clean(b.location);
  if (b.startTime !== undefined) updates.startTime = clean(b.startTime);
  if (b.isActive !== undefined) updates.isActive = !!b.isActive;
  if (b.signupOpen !== undefined) updates.signupOpen = !!b.signupOpen;
  if (b.gamePoints !== undefined) {
    if (!GAME_POINTS.includes(Number(b.gamePoints))) { res.status(400).json({ error: "Games are played to 15 or 21" }); return; }
    updates.gamePoints = Number(b.gamePoints);
  }
  if (b.firstDate !== undefined) {
    if (b.firstDate && !isDate(b.firstDate)) { res.status(400).json({ error: "Invalid date" }); return; }
    updates.firstDate = b.firstDate || null;
  }
  if (b.regularWeeks !== undefined) {
    const v = optionalInt(b.regularWeeks, 1, 30);
    if (v === undefined) { res.status(400).json({ error: "Round-robin weeks must be between 1 and 30" }); return; }
    updates.regularWeeks = v;
  }
  if (b.maxTeams !== undefined) {
    const v = optionalInt(b.maxTeams, 2, 64);
    if (v === undefined) { res.status(400).json({ error: "Maximum teams must be between 2 and 64" }); return; }
    if (v !== null) {
      const [c] = await db.select({ count: sql<number>`count(*)::int` }).from(mlpTeamsTable).where(eq(mlpTeamsTable.eventId, event.id));
      if ((c?.count ?? 0) > v) { res.status(400).json({ error: `There are already ${c.count} teams. Remove a team first or choose a higher maximum.` }); return; }
    }
    updates.maxTeams = v;
  }
  let redate = false;
  if (b.skipDates !== undefined) {
    const v = skipDatesInput(b.skipDates);
    if (!v) { res.status(400).json({ error: "One of the no-play dates is not valid" }); return; }
    redate = JSON.stringify(v) !== JSON.stringify(event.skipDates ?? []);
    updates.skipDates = v;
  }
  if (Object.keys(updates).length === 0) { res.json(event); return; }
  const [updated] = await db.update(mlpEventsTable).set(updates).where(eq(mlpEventsTable.id, event.id)).returning();

  // A change of no-play dates moves every week of an existing schedule, championship day included.
  if (redate && updated.firstDate) {
    const ties = await eventTies(event.id);
    const weeks = Math.max(0, ...ties.filter((t) => t.stage === "regular").map((t) => t.round));
    const dates = scheduleDates(updated.firstDate, weeks, updated.skipDates);
    for (let i = 0; i < weeks; i++) {
      await db.update(mlpTiesTable).set({ date: dates[i] })
        .where(and(eq(mlpTiesTable.eventId, event.id), eq(mlpTiesTable.stage, "regular"), eq(mlpTiesTable.round, i + 1)));
    }
    if (weeks > 0) {
      await db.update(mlpTiesTable).set({ date: nextPlayDate(dates[weeks - 1], updated.skipDates) })
        .where(and(eq(mlpTiesTable.eventId, event.id), ne(mlpTiesTable.stage, "regular")));
    }
  }
  res.json(updated);
});

router.delete("/mlp-events/:id", requireAuth, async (req, res): Promise<void> => {
  const event = await loadManagedEvent(req, res, param(req, "id"));
  if (!event) return;
  await db.delete(mlpEventsTable).where(eq(mlpEventsTable.id, event.id));
  res.json({ success: true });
});

// ── Club admin: teams ─────────────────────────────────────────────────────────

const hasSchedule = async (eventId: string) =>
  (await db.select({ id: mlpTiesTable.id }).from(mlpTiesTable).where(eq(mlpTiesTable.eventId, eventId)).limit(1)).length > 0;

// Returns an error message when no team can be added, otherwise null.
async function cannotAddTeam(event: Event, forAdmin: boolean): Promise<string | null> {
  if (await hasSchedule(event.id)) {
    return forAdmin ? "The schedule is already made. Reset it in Settings to add a team." : "Sign-up is closed: the schedule is already made.";
  }
  if (event.maxTeams != null) {
    const [c] = await db.select({ count: sql<number>`count(*)::int` }).from(mlpTeamsTable).where(eq(mlpTeamsTable.eventId, event.id));
    if ((c?.count ?? 0) >= event.maxTeams) return `This league is full (${event.maxTeams} teams).`;
  }
  return null;
}

router.post("/mlp-events/:id/teams", requireAuth, async (req, res): Promise<void> => {
  const event = await loadManagedEvent(req, res, param(req, "id"));
  if (!event) return;
  const blocked = await cannotAddTeam(event, true);
  if (blocked) { res.status(409).json({ error: blocked }); return; }
  const parsed = teamInput(req.body);
  if ("error" in parsed) { res.status(400).json({ error: parsed.error }); return; }
  const [team] = await db.insert(mlpTeamsTable).values({ eventId: event.id, ...parsed.values }).returning();
  res.status(201).json(team);
});

// A captain registers their own team. The captain is always the logged-in account.
router.post("/mlp-events/:id/signup", requireAuth, async (req, res): Promise<void> => {
  const player = (req as any).player as Player;
  const event = await loadEvent(param(req, "id"), res);
  if (!event) return;
  const [club] = await db.select({ status: clubsTable.status }).from(clubsTable).where(eq(clubsTable.id, event.clubId)).limit(1);
  if (!event.isActive || club?.status !== "approved") { res.status(404).json({ error: "Event not found" }); return; }
  if (!event.signupOpen) { res.status(403).json({ error: "Sign-up is not open for this league." }); return; }
  if (!player.emailVerified) { res.status(403).json({ error: "Please verify your email first (see the banner at the top of the page)." }); return; }
  const blocked = await cannotAddTeam(event, false);
  if (blocked) { res.status(409).json({ error: blocked }); return; }

  const email = player.email.toLowerCase();
  const parsed = teamInput({ ...req.body, captain: { ...req.body.captain, email } });
  if ("error" in parsed) { res.status(400).json({ error: parsed.error }); return; }
  const teams = await eventTeams(event.id);
  if (teams.some((t) => t.captainEmail === email)) { res.status(409).json({ error: "You have already signed up a team in this league." }); return; }
  if (teams.some((t) => t.name.toLowerCase() === parsed.values.name.toLowerCase())) { res.status(409).json({ error: "That team name is already taken in this league." }); return; }
  const [team] = await db.insert(mlpTeamsTable).values({ eventId: event.id, ...parsed.values }).returning();
  res.status(201).json(team);
});

// The team plus what the caller may do with it: a club admin always, the team's captain until the schedule is made.
async function loadEditableTeam(req: Request, res: Response) {
  const player = (req as any).player as Player;
  const [team] = await db.select().from(mlpTeamsTable).where(eq(mlpTeamsTable.id, param(req, "teamId"))).limit(1);
  if (!team) { res.status(404).json({ error: "Team not found" }); return null; }
  const event = await loadEvent(team.eventId, res);
  if (!event) return null;
  const admin = await isClubAdmin(player, event.clubId);
  const captain = !!team.captainEmail && team.captainEmail === player.email.toLowerCase();
  if (!admin && !captain) { res.status(403).json({ error: "Only the captain or a club admin can change this team" }); return null; }
  const scheduled = await hasSchedule(event.id);
  if (!admin && scheduled) { res.status(409).json({ error: "The schedule is made. Ask a club admin to change your team." }); return null; }
  return { team, event, admin, scheduled };
}

router.patch("/mlp-teams/:teamId", requireAuth, async (req, res): Promise<void> => {
  const ctx = await loadEditableTeam(req, res);
  if (!ctx) return;
  // A captain cannot hand the team to another email; only an admin can change the captain.
  const body = ctx.admin ? req.body : { ...req.body, captain: { ...req.body.captain, email: ctx.team.captainEmail } };
  const parsed = teamInput(body);
  if ("error" in parsed) { res.status(400).json({ error: parsed.error }); return; }
  const [team] = await db.update(mlpTeamsTable).set(parsed.values).where(eq(mlpTeamsTable.id, ctx.team.id)).returning();
  res.json(team);
});

router.delete("/mlp-teams/:teamId", requireAuth, async (req, res): Promise<void> => {
  const ctx = await loadEditableTeam(req, res);
  if (!ctx) return;
  if (ctx.scheduled) { res.status(409).json({ error: "The schedule is already made. Reset it in Settings to remove a team." }); return; }
  await db.delete(mlpTeamsTable).where(eq(mlpTeamsTable.id, ctx.team.id));
  res.json({ success: true });
});

// ── Club admin: schedule and playoffs ─────────────────────────────────────────

router.post("/mlp-events/:id/schedule", requireAuth, async (req, res): Promise<void> => {
  const event = await loadManagedEvent(req, res, param(req, "id"));
  if (!event) return;
  const teams = await eventTeams(event.id);
  if (teams.length < 2) { res.status(400).json({ error: "Add at least two teams first" }); return; }
  const [anyTie] = await db.select({ id: mlpTiesTable.id }).from(mlpTiesTable).where(eq(mlpTiesTable.eventId, event.id)).limit(1);
  if (anyTie) { res.status(409).json({ error: "The schedule already exists" }); return; }
  const rounds = seasonSchedule(teams.map((t) => t.id), event.regularWeeks);
  const dates = event.firstDate ? scheduleDates(event.firstDate, rounds.length, event.skipDates ?? []) : [];
  const rows = rounds.flatMap((pairs, i) => pairs.map(([a, b]) => ({
    eventId: event.id, stage: "regular", round: i + 1, date: dates[i] ?? null, teamAId: a, teamBId: b,
  })));
  await db.insert(mlpTiesTable).values(rows);
  res.status(201).json({ weeks: rounds.length });
});

router.delete("/mlp-events/:id/schedule", requireAuth, async (req, res): Promise<void> => {
  const event = await loadManagedEvent(req, res, param(req, "id"));
  if (!event) return;
  await db.delete(mlpTiesTable).where(eq(mlpTiesTable.eventId, event.id));
  res.json({ success: true });
});

// Move one week (or the playoff night) to another date.
router.patch("/mlp-events/:id/round-date", requireAuth, async (req, res): Promise<void> => {
  const event = await loadManagedEvent(req, res, param(req, "id"));
  if (!event) return;
  if (!isDate(req.body.date)) { res.status(400).json({ error: "Invalid date" }); return; }
  const where = req.body.round === "playoffs"
    ? and(eq(mlpTiesTable.eventId, event.id), ne(mlpTiesTable.stage, "regular"))
    : and(eq(mlpTiesTable.eventId, event.id), eq(mlpTiesTable.stage, "regular"), eq(mlpTiesTable.round, Number(req.body.round) || 0));
  await db.update(mlpTiesTable).set({ date: req.body.date }).where(where);
  res.json({ success: true });
});

router.post("/mlp-events/:id/playoffs", requireAuth, async (req, res): Promise<void> => {
  const event = await loadManagedEvent(req, res, param(req, "id"));
  if (!event) return;
  const teams = await eventTeams(event.id);
  const ties = await eventTies(event.id);
  const regular = ties.filter((t) => t.stage === "regular");
  if (ties.some((t) => t.stage !== "regular")) { res.status(409).json({ error: "Championship week is already set" }); return; }
  if (regular.length === 0 || !regular.every((t) => t.winnerId)) {
    res.status(400).json({ error: "Enter every round-robin result before setting up championship week" });
    return;
  }
  const ranked = computeTeamStandings(teams.map((t) => t.id), regular).map((s) => s.teamId);
  const lastDate = regular.map((t) => t.date).filter(Boolean).sort().pop();
  const date = isDate(req.body?.date) ? req.body.date : lastDate ? nextPlayDate(lastDate, event.skipDates ?? []) : null;
  const openers = championshipOpeners(ranked);
  if (openers.length === 0) { res.status(400).json({ error: "At least two teams are needed" }); return; }
  await db.insert(mlpTiesTable).values(openers.map((o) => ({ eventId: event.id, date, ...o })));
  res.status(201).json({ success: true });
});

router.delete("/mlp-events/:id/playoffs", requireAuth, async (req, res): Promise<void> => {
  const event = await loadManagedEvent(req, res, param(req, "id"));
  if (!event) return;
  await db.delete(mlpTiesTable).where(and(eq(mlpTiesTable.eventId, event.id), ne(mlpTiesTable.stage, "regular")));
  res.json({ success: true });
});

// ── Scores: either captain or a club admin. One entry is final, no dispute step. ──

router.put("/mlp-ties/:tieId/score", requireAuth, async (req, res): Promise<void> => {
  const player = (req as any).player as Player;
  const [tie] = await db.select().from(mlpTiesTable).where(eq(mlpTiesTable.id, param(req, "tieId"))).limit(1);
  if (!tie) { res.status(404).json({ error: "Match not found" }); return; }
  const event = await loadEvent(tie.eventId, res);
  if (!event) return;

  const admin = await isClubAdmin(player, event.clubId);
  if (!admin) {
    const sides = await db.select({ captainEmail: mlpTeamsTable.captainEmail }).from(mlpTeamsTable)
      .where(inArray(mlpTeamsTable.id, [tie.teamAId, tie.teamBId]));
    if (!sides.some((s) => s.captainEmail && s.captainEmail === player.email.toLowerCase())) {
      res.status(403).json({ error: "Only the two captains or a club admin can enter this score" });
      return;
    }
    if (tie.stage === "regular") {
      const [playoff] = await db.select({ id: mlpTiesTable.id }).from(mlpTiesTable)
        .where(and(eq(mlpTiesTable.eventId, event.id), ne(mlpTiesTable.stage, "regular"))).limit(1);
      if (playoff) { res.status(409).json({ error: "Championship week has started. Ask a club admin to correct this score." }); return; }
    }
  }

  const parsed = cleanScores(req.body.scores);
  if ("error" in parsed) { res.status(400).json({ error: parsed.error }); return; }
  const result = tieResult(parsed.scores);
  const winnerId = result.winner === "A" ? tie.teamAId : result.winner === "B" ? tie.teamBId : null;
  const [updated] = await db.update(mlpTiesTable)
    .set({ scores: parsed.scores, winnerId, updatedAt: new Date() })
    .where(eq(mlpTiesTable.id, tie.id)).returning();
  if (tie.stage !== "regular") await syncPlayoffs(event.id);
  res.json({ ...updated, result });
});

export default router;
