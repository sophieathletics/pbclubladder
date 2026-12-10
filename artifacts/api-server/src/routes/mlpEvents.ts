import { Router, type IRouter, type Request, type Response } from "express";
import {
  db, clubsTable, clubMembersTable, playersTable, mlpEventsTable, mlpTeamsTable, mlpTiesTable,
  mlpFreeAgentsTable, mlpTeamInvitesTable, mlpLineupsTable, type MlpPlayer, type MlpLineup, type MlpLineupPlayer,
} from "@workspace/db";
import { gte, eq, and, asc, desc, inArray, ne, sql } from "drizzle-orm";
import {
  sendMlpSignupConfirmationEmail, sendMlpSignupAdminEmail, sendMlpTeamLeftAdminEmail,
  sendMlpSpotOpenedEmail, sendMlpSpotFilledAdminEmail,
  sendMlpFreeAgentAdminEmail, sendMlpTeamInviteEmail, sendMlpInviteAnswerEmail, sendMlpPlacedEmail, sendMlpTeammateEmails, sendMlpScoreEnteredEmail, sendMlpTeamRemovedEmail, sendMlpScheduleEmail, sendMlpLineupsRevealedEmail, sendMlpLineupWaitingEmail,
} from "../lib/email";
import { oneAtATime } from "../lib/lock";
import { requireAuth, isClubAdmin, playerFromToken } from "../lib/auth";
import {
  tieResult, cleanScores, seasonSchedule, computeTeamStandings, type Scores,
  scheduleDates, nextPlayDate, championshipOpeners, championshipFollowUps, finalPlacings,
} from "../lib/mlpEngine";

const router: IRouter = Router();

type Event = typeof mlpEventsTable.$inferSelect;
type Tie = typeof mlpTiesTable.$inferSelect;
type Team = typeof mlpTeamsTable.$inferSelect;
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
  return playerFromToken(header?.startsWith("Bearer ") ? header.slice(7) : undefined);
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

// Teams that hold a spot in the league. Teams on the waiting list are kept apart.
const eventTeams = (eventId: string) =>
  db.select().from(mlpTeamsTable).where(and(eq(mlpTeamsTable.eventId, eventId), eq(mlpTeamsTable.waitlisted, false))).orderBy(asc(mlpTeamsTable.createdAt));
const waitingTeams = (eventId: string) =>
  db.select().from(mlpTeamsTable).where(and(eq(mlpTeamsTable.eventId, eventId), eq(mlpTeamsTable.waitlisted, true))).orderBy(asc(mlpTeamsTable.createdAt));
const spotCount = async (eventId: string) =>
  (await db.select({ count: sql<number>`count(*)::int` }).from(mlpTeamsTable)
    .where(and(eq(mlpTeamsTable.eventId, eventId), eq(mlpTeamsTable.waitlisted, false))))[0]?.count ?? 0;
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
    : { firstName: p.firstName ?? "", lastName: p.lastName ?? "", gender: p.gender === "M" ? "M" as const : "F" as const, email: p.email ?? null, isCaptain: !!p.isCaptain, paid: !!p.paid });
}
const allPaid = (players: MlpPlayer[]) => players.length > 0 && players.every((p) => p.paid);
const unpaidCount = (t: Team) => teamPlayers(t).filter((p) => !p.paid).length;

// No-play dates: a short list of valid dates, sorted, without doubles. Returns undefined when invalid.
function skipDatesInput(v: unknown): string[] | undefined {
  if (v === null || v === undefined) return [];
  if (!Array.isArray(v) || v.length > 20 || !v.every(isDate)) return undefined;
  return Array.from(new Set(v as string[])).sort();
}

// MLP format: two women's and two men's spots are needed to play a match.
const MIN_WOMEN = 2, MIN_MEN = 2;
function rosterProblem(players: MlpPlayer[]): string | null {
  const women = players.filter((p) => p.gender === "F").length, men = players.length - women;
  if (women >= MIN_WOMEN && men >= MIN_MEN) return null;
  const n = (c: number, one: string, many: string) => `${c} ${c === 1 ? one : many}`;
  return `A team needs at least ${MIN_WOMEN} women and ${MIN_MEN} men. This one has ${n(women, "woman", "women")} and ${n(men, "man", "men")}.`;
}

// Regular-season table: teams still in the league first (ranked), withdrawn teams after them.
function seasonStandings(teams: Team[], ties: Tie[], gamePoints: number) {
  const gone = new Set(teams.filter((t) => t.withdrawnAt).map((t) => t.id));
  const all = computeTeamStandings(teams.map((t) => t.id), ties.filter((t) => t.stage === "regular"), gamePoints)
    .map((s) => ({ ...s, withdrawn: gone.has(s.teamId) }));
  return [...all.filter((s) => !s.withdrawn), ...all.filter((s) => s.withdrawn)];
}
const rankedActive = (teams: Team[], ties: Tie[], gamePoints: number) => seasonStandings(teams, ties, gamePoints).filter((s) => !s.withdrawn).map((s) => s.teamId);

async function rankedTeamIds(eventId: string, ties: Tie[]): Promise<string[]> {
  const [event] = await db.select({ gamePoints: mlpEventsTable.gamePoints, playoffSeeds: mlpEventsTable.playoffSeeds }).from(mlpEventsTable).where(eq(mlpEventsTable.id, eventId)).limit(1);
  // The order the bracket was drawn from. A team that withdraws afterwards keeps its seed and forfeits.
  if (Array.isArray(event?.playoffSeeds) && event.playoffSeeds.length > 0) return event.playoffSeeds;
  return rankedActive(await eventTeams(eventId), ties, event?.gamePoints ?? 0);
}

// Every undecided match of a withdrawn team becomes a forfeit. Returns true when something changed.
async function forfeitWithdrawn(eventId: string): Promise<boolean> {
  const gone = new Set((await eventTeams(eventId)).filter((t) => t.withdrawnAt).map((t) => t.id));
  if (gone.size === 0) return false;
  const open = (await eventTies(eventId)).filter((t) => !t.winnerId && (gone.has(t.teamAId) || gone.has(t.teamBId)));
  for (const t of open) {
    const forfeitBy = gone.has(t.teamAId) ? t.teamAId : t.teamBId;
    await db.update(mlpTiesTable)
      .set({ scores: {}, forfeitBy, winnerId: forfeitBy === t.teamAId ? t.teamBId : t.teamAId, updatedAt: new Date() })
      .where(eq(mlpTiesTable.id, t.id));
  }
  return open.length > 0;
}

const clubNameOf = async (clubId: string) =>
  (await db.select({ name: clubsTable.name }).from(clubsTable).where(eq(clubsTable.id, clubId)).limit(1))[0]?.name;

// Tells teammates (not the captain) that they are on a roster. `only` limits it to newly added emails.
async function emailTeammates(event: Event, team: Team, only?: Set<string>): Promise<void> {
  const players = teamPlayers(team);
  const to = players.filter((p) => !p.isCaptain && p.email && (!only || only.has(p.email))).map((p) => p.email!);
  if (to.length === 0) return;
  await sendMlpTeammateEmails(to, {
    eventId: event.id, leagueName: event.name, clubName: (await clubNameOf(event.clubId)) ?? "the club", teamName: team.name,
    captainName: team.captainName ?? "Your captain", players,
    firstDate: event.firstDate, startTime: event.startTime, location: event.location, teamCount: 0,
  });
}

// Every player on a team that leaves a league gets a confirmation, whoever removed it.
async function emailTeamRemoved(event: Event, team: Team, by: "club" | "captain", midSeason: boolean): Promise<void> {
  const to = [...new Set([team.captainEmail, ...teamPlayers(team).map((p) => p.email)].filter((e): e is string => !!e))];
  if (to.length === 0) return;
  await sendMlpTeamRemovedEmail(to, {
    leagueName: event.name, clubName: await clubNameOf(event.clubId), teamName: team.name, by,
    captainName: team.captainName ?? "the captain", midSeason, wasWaiting: team.waitlisted, adminEmails: await clubAdminEmails(event.clubId),
  });
}

async function clubAdminEmails(clubId: string): Promise<string[]> {
  const rows = await db.select({ email: playersTable.email }).from(clubMembersTable)
    .innerJoin(playersTable, eq(clubMembersTable.playerId, playersTable.id))
    .where(and(eq(clubMembersTable.clubId, clubId), eq(clubMembersTable.role, "admin")));
  return rows.map((r) => r.email).filter(Boolean);
}

// Keeps the second matches of championship day in step with the results of the first ones.
async function syncPlayoffs(eventId: string): Promise<void> {
  // A withdrawn team forfeits the second match too, which can in turn decide a later one.
  for (let pass = 0; pass < 4; pass++) {
    await syncPlayoffsOnce(eventId);
    if (!(await forfeitWithdrawn(eventId))) return;
  }
}

async function syncPlayoffsOnce(eventId: string): Promise<void> {
  const ties = await eventTies(eventId);
  const playoff = ties.filter((t) => t.stage !== "regular");
  if (playoff.length === 0) return;
  const { wanted, waiting } = championshipFollowUps(await rankedTeamIds(eventId, ties), playoff);

  const untouched = playoff.filter((t) => waiting.includes(t.stage) && (t.forfeitBy || Object.keys(t.scores ?? {}).length === 0)).map((t) => t.id);
  if (untouched.length > 0) await db.delete(mlpTiesTable).where(inArray(mlpTiesTable.id, untouched));

  for (const w of wanted) {
    const existing = playoff.find((t) => t.stage === w.stage);
    if (!existing) {
      await db.insert(mlpTiesTable).values({ eventId, date: playoff[0].date, ...w });
    } else if (existing.teamAId !== w.teamAId || existing.teamBId !== w.teamBId) {
      await db.update(mlpTiesTable)
        .set({ teamAId: w.teamAId, teamBId: w.teamBId, scores: {}, winnerId: null, forfeitBy: null, updatedAt: new Date() })
        .where(eq(mlpTiesTable.id, existing.id));
      await db.delete(mlpLineupsTable).where(eq(mlpLineupsTable.tieId, existing.id));
    }
  }
}

// ── Players looking for a team ────────────────────────────────────────────────

const MAX_ROSTER = 12;
const firstNameOf = (p: { firstName: string | null; fullName: string }) => p.firstName || p.fullName.split(" ")[0] || "Player";
const lastNameOf = (p: { lastName: string | null; fullName: string }) => p.lastName || p.fullName.split(" ").slice(1).join(" ") || "-";

// Players on the list who are not on any team of the league yet (a team may have added them by hand).
async function openFreeAgents(eventId: string, everyTeam: Team[]) {
  const onTeam = new Set(everyTeam.flatMap((t) => teamPlayers(t).map((p) => p.email)));
  const rows = await db.select({ agent: mlpFreeAgentsTable, player: playersTable }).from(mlpFreeAgentsTable)
    .innerJoin(playersTable, eq(mlpFreeAgentsTable.playerId, playersTable.id))
    .where(eq(mlpFreeAgentsTable.eventId, eventId)).orderBy(asc(mlpFreeAgentsTable.createdAt))
    .catch(() => []);
  return rows.filter((r) => !onTeam.has(r.player.email.toLowerCase()));
}

// Puts a listed player on a team's roster (not paid yet) and takes them off the list.
async function addAgentToTeam(agent: typeof mlpFreeAgentsTable.$inferSelect, player: Player, team: Team): Promise<string | null> {
  const players = teamPlayers(team);
  if (players.length >= MAX_ROSTER) return `${team.name} already has ${MAX_ROSTER} players.`;
  const next = [...players, { firstName: firstNameOf(player), lastName: lastNameOf(player), gender: agent.gender === "M" ? "M" as const : "F" as const, email: player.email.toLowerCase(), paid: false }];
  await db.update(mlpTeamsTable).set({ players: next, paid: false }).where(eq(mlpTeamsTable.id, team.id));
  await db.delete(mlpFreeAgentsTable).where(eq(mlpFreeAgentsTable.id, agent.id));
  return null;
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
    const teamCount = { count: await spotCount(e.id) };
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
  const realPlayer = await optionalPlayer(req);
  const adminViewer = realPlayer ? await isClubAdmin(realPlayer, event.clubId) : false;
  if (!adminViewer && (!event.isActive || club?.status !== "approved")) {
    res.status(404).json({ error: "Event not found" });
    return;
  }
  const teams = await eventTeams(event.id);
  const waiting = await waitingTeams(event.id);
  const ties = await eventTies(event.id);
  const regular = ties.filter((t) => t.stage === "regular");
  // "View as": a club admin can look at the page the way a captain, a teammate or a visitor gets it.
  // It only changes what is shown. Anything the admin does from there is still done as the admin.
  const as = adminViewer && ["captain", "player", "visitor"].includes(String(req.query.as)) ? String(req.query.as) : null;
  const previewTeam = as && as !== "visitor" ? [...teams, ...waiting].find((t) => t.id === String(req.query.team)) : undefined;
  const preview = as === "visitor" || previewTeam ? { as: as!, teamId: previewTeam?.id ?? null } : null;
  const canManage = adminViewer && !preview;
  const player = preview ? null : realPlayer;
  const myEmail = !preview ? realPlayer?.email.toLowerCase()
    : preview.as === "captain" ? previewTeam?.captainEmail ?? undefined
      : preview.as === "player" ? teamPlayers(previewTeam!).find((p) => !p.isCaptain && p.email)?.email ?? undefined
        : undefined;
  const verified = !!preview || !!realPlayer?.emailVerified;
  const isMine = (t: Team) => verified && !!myEmail && t.captainEmail === myEmail;
  const teamView = (t: Team) => ({
    id: t.id, name: t.name, captainName: t.captainName, withdrawn: !!t.withdrawnAt,
    // Emails are for the club only; who has paid is for the club and the team's own captain.
    players: teamPlayers(t).map((p) => (canManage ? p : isMine(t) ? p : { ...p, email: null, paid: undefined })),
    ...(canManage || isMine(t) ? { paid: t.paid, rosterProblem: rosterProblem(teamPlayers(t)) } : {}),
    ...(canManage ? { captainEmail: t.captainEmail } : {}),
  });

  // Blind lineups: a team's lineup is shown to everyone once both teams have sent theirs.
  // Until then only that team's own captain sees it. The club sees who has sent one, not what it is.
  const lineupRows = ties.length === 0 ? [] : await db.select().from(mlpLineupsTable).where(inArray(mlpLineupsTable.tieId, ties.map((t) => t.id)));
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const lineupView = (tie: Tie) => {
    const a = lineupRows.find((l) => l.tieId === tie.id && l.teamId === tie.teamAId);
    const b = lineupRows.find((l) => l.tieId === tie.id && l.teamId === tie.teamBId);
    const revealed = !!a && !!b;
    const show = (row: typeof a, teamId: string) => {
      const team = teamById.get(teamId);
      if (!row || !(revealed || (team && isMine(team)))) return null;
      const withEmail = canManage || (team && isMine(team));
      const names = (list: MlpLineupPlayer[]) => (list ?? []).map((p) => (withEmail ? p : { firstName: p.firstName, lastName: p.lastName }));
      return { wd: names(row.lineup.wd), md: names(row.lineup.md), mx1: names(row.lineup.mx1), mx2: names(row.lineup.mx2) };
    };
    return { revealed, sentA: !!a, sentB: !!b, a: show(a, tie.teamAId), b: show(b, tie.teamBId) };
  };

  const agents = await openFreeAgents(event.id, [...teams, ...waiting]);
  const invites = agents.length === 0 ? [] : await db.select().from(mlpTeamInvitesTable)
    .where(inArray(mlpTeamInvitesTable.freeAgentId, agents.map((a) => a.agent.id))).catch(() => []);
  const captainOf = teams.filter(isMine).map((t) => t.id);
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const mine = player ? agents.find((a) => a.agent.playerId === player.id) : undefined;

  res.json({
    event,
    club: club ? { slug: club.slug, name: club.name } : null,
    canManage,
    adminViewer,
    preview,
    // Players looking for a team. The club sees everything; a captain sees first name, gender and level only.
    freeAgentCount: agents.length,
    freeAgents: canManage
      ? agents.map(({ agent, player: p }) => ({
        id: agent.id, firstName: firstNameOf(p), lastName: lastNameOf(p), email: p.email, gender: agent.gender, level: agent.level, note: agent.note,
        invites: invites.filter((i) => i.freeAgentId === agent.id).map((i) => ({ teamName: teamName.get(i.teamId) ?? "?", status: i.status })),
      }))
      : captainOf.length > 0
        ? agents.filter(({ agent }) => agent.playerId !== player?.id).map(({ agent, player: p }) => ({
          id: agent.id, firstName: firstNameOf(p), gender: agent.gender, level: agent.level,
          myInvite: invites.find((i) => i.freeAgentId === agent.id && captainOf.includes(i.teamId))?.status ?? null,
        }))
        : [],
    myFreeAgent: mine ? {
      gender: mine.agent.gender, level: mine.agent.level, note: mine.agent.note,
      invites: invites.filter((i) => i.freeAgentId === mine.agent.id && i.status === "pending" && teamName.has(i.teamId))
        .map((i) => ({ id: i.id, teamName: teamName.get(i.teamId) })),
    } : null,
    myTeamIds: teams.filter(isMine).map((t) => t.id),
    // Teams I play for (captain included), matched on the email the club entered for me.
    myMemberTeamIds: myEmail ? teams.filter((t) => teamPlayers(t).some((p) => p.email === myEmail)).map((t) => t.id) : [],
    // Emails stay private; only club admins see them.
    teams: teams.map(teamView),
    waitlist: waiting.map(teamView),
    myWaitlistTeamIds: waiting.filter(isMine).map((t) => t.id),
    ties: ties.map((t) => ({ ...t, result: tieResult(t.scores ?? {}), lineups: lineupView(t) })),
    standings: seasonStandings(teams, ties, event.gamePoints),
    regularComplete: regular.length > 0 && regular.every((t) => t.winnerId),
    placings: finalPlacings(Array.isArray(event.playoffSeeds) && event.playoffSeeds.length > 0 ? event.playoffSeeds : rankedActive(teams, ties, event.gamePoints), ties.filter((t) => t.stage !== "regular")),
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
      eq(mlpEventsTable.isActive, true), eq(clubsTable.status, "approved"), eq(mlpTeamsTable.waitlisted, false),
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

// A ready-made league to try the whole flow: hidden from players, 8 made-up teams, no email is sent.
const DEMO_TEAMS = ["The Dinkers", "Kitchen Crew", "Net Gains", "Paddle Royale", "Lob Stars", "Drop Shots", "Third Shot Heroes", "Volley Llamas"];
const DEMO_WOMEN = ["Alice", "Bianca", "Chloe", "Dana", "Elena", "Fiona", "Grace", "Hannah", "Iris", "Julia", "Kara", "Lena", "Maya", "Nora", "Olivia", "Paula"];
const DEMO_MEN = ["Adam", "Ben", "Carlos", "David", "Ethan", "Felix", "Gabe", "Henry", "Ivan", "Jack", "Kevin", "Liam", "Marco", "Nate", "Oscar", "Paul"];
const DEMO_LAST = ["Archer", "Brooks", "Castillo", "Dalton", "Ellis", "Foster", "Grant", "Hayes"];

router.post("/mlp-events/demo", requireAuth, async (req, res): Promise<void> => {
  const clubId = clean(req.body.clubId);
  if (!clubId || !(await isClubAdmin((req as any).player, clubId))) { res.status(403).json({ error: "Not an admin of this club" }); return; }
  const [event] = await db.insert(mlpEventsTable).values({
    clubId, name: "Demo league (test)", description: "A practice league with made-up teams. Hidden from players. Delete it in Settings when you are done.",
    gamePoints: 21, firstDate: "2027-01-23", regularWeeks: 7, maxTeams: 8, skipDates: ["2027-02-13"],
    startTime: "12:00 PM", isActive: false, signupOpen: false,
  }).returning();
  const tag = event.id.slice(0, 6);
  const person = (first: string, team: number, gender: "F" | "M", extra: Partial<MlpPlayer> = {}): MlpPlayer => ({
    firstName: first, lastName: DEMO_LAST[team], gender, paid: true,
    // ".test" addresses can never receive mail.
    email: `${first.toLowerCase()}.${DEMO_LAST[team].toLowerCase()}.${tag}@demo.test`, ...extra,
  });
  await db.insert(mlpTeamsTable).values(DEMO_TEAMS.map((name, i) => {
    const last = i === DEMO_TEAMS.length - 1; // the last team has one unpaid player, to show the payment check
    const players = [
      person(DEMO_WOMEN[i * 2], i, "F", { isCaptain: true }), person(DEMO_MEN[i * 2], i, "M"),
      person(DEMO_WOMEN[i * 2 + 1], i, "F"), person(DEMO_MEN[i * 2 + 1], i, "M", { paid: !last }),
    ];
    return {
      eventId: event.id, name, players, paid: !last,
      captainName: `${players[0].firstName} ${players[0].lastName}`, captainEmail: players[0].email,
      createdAt: new Date(Date.now() + i * 1000),
    };
  }));
  res.status(201).json(event);
});

// The club sends every player their team's schedule and the address. Can be sent again after a change.
router.post("/mlp-events/:id/notify-schedule", requireAuth, oneAtATime((req) => `mlp:${req.params.id}`), async (req, res): Promise<void> => {
  const event = await loadManagedEvent(req, res, param(req, "id"));
  if (!event) return;
  const ties = await eventTies(event.id);
  const regular = ties.filter((t) => t.stage === "regular");
  if (regular.length === 0) { res.status(409).json({ error: "Create the schedule first" }); return; }
  const teams = (await eventTeams(event.id)).filter((t) => !t.withdrawnAt);
  const nameOf = new Map(teams.map((t) => [t.id, t.name]));
  const [club] = await db.select().from(clubsTable).where(eq(clubsTable.id, event.clubId)).limit(1);
  const cityLine = [[club?.city, club?.state].filter(Boolean).join(", "), club?.zip].filter(Boolean).join(" ");
  const place = [event.location, club?.address, cityLine].filter((v): v is string => !!v);
  const weeks = [...new Set(regular.map((t) => t.round))].sort((a, b) => a - b);
  const playoff = ties.find((t) => t.stage !== "regular");
  const lastDate = regular.filter((t) => t.round === weeks[weeks.length - 1])[0]?.date;
  const championshipDate = playoff?.date ?? (lastDate ? nextPlayDate(lastDate, event.skipDates ?? []) : null);

  const jobs = teams.map((team) => {
    const to = [...new Set([team.captainEmail, ...teamPlayers(team).map((p) => p.email)].filter((e): e is string => !!e && !/\.test$/i.test(e)))];
    const rows = weeks.map((w) => {
      const week = regular.filter((t) => t.round === w);
      const mine = week.find((t) => t.teamAId === team.id || t.teamBId === team.id);
      return { label: `Week ${w}`, date: week[0]?.date, opponent: mine ? nameOf.get(mine.teamAId === team.id ? mine.teamBId : mine.teamAId) ?? "To be confirmed" : null };
    });
    return { to, info: { eventId: event.id, leagueName: event.name, clubName: club?.name, teamName: team.name, startTime: event.startTime, place, rows, championshipDate } };
  });
  const [updated] = await db.update(mlpEventsTable).set({ scheduleNotifiedAt: new Date() }).where(eq(mlpEventsTable.id, event.id)).returning();
  res.json({ players: jobs.reduce((n, j) => n + j.to.length, 0), teams: jobs.filter((j) => j.to.length > 0).length, scheduleNotifiedAt: updated.scheduleNotifiedAt, hasAddress: !!club?.address });
  (async () => { for (const j of jobs) await sendMlpScheduleEmail(j.to, j.info); })().catch(() => {});
});

const isDemo = (event: Event) => event.name.startsWith("Demo league");

// Demo leagues only: made-up scores for every match that has none, so the whole season can be looked at in one click.
router.post("/mlp-events/:id/demo-scores", requireAuth, async (req, res): Promise<void> => {
  const event = await loadManagedEvent(req, res, param(req, "id"));
  if (!event) return;
  if (!isDemo(event)) { res.status(409).json({ error: "Made-up scores are only for demo leagues" }); return; }
  const open = (await eventTies(event.id)).filter((t) => !t.winnerId);
  if (open.length === 0) { res.status(409).json({ error: "Every match already has a result" }); return; }
  const rnd = (n: number) => Math.floor(Math.random() * n);
  const game = (to: number): [number, number] => {
    const loser = Math.max(0, to - 2 - rnd(Math.min(12, to - 1)));
    return rnd(2) ? [to, loser] : [loser, to];
  };
  for (const tie of open) {
    const scores: Scores = { wd: game(event.gamePoints), md: game(event.gamePoints), mx1: game(event.gamePoints), mx2: game(event.gamePoints) };
    if (tieResult(scores).needsDreambreaker) scores.db = game(21);
    const result = tieResult(scores);
    await db.update(mlpTiesTable)
      .set({ scores, winnerId: result.winner === "A" ? tie.teamAId : tie.teamBId, forfeitBy: null, updatedAt: new Date() })
      .where(eq(mlpTiesTable.id, tie.id));
  }
  if (open.some((t) => t.stage !== "regular")) await syncPlayoffs(event.id);
  res.json({ filled: open.length });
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
      const count = await spotCount(event.id);
      if (count > v) { res.status(400).json({ error: `There are already ${count} teams. Remove a team first or choose a higher maximum.` }); return; }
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
    // Only weeks still on their automatic date move. A week (or championship day) that was
    // moved by hand, and any week that already has a result, stays where it is.
    const ties = await eventTies(event.id);
    const regular = ties.filter((t) => t.stage === "regular");
    const weeks = Math.max(0, ...regular.map((t) => t.round));
    const before = event.firstDate ? scheduleDates(event.firstDate, weeks, event.skipDates ?? []) : [];
    const dates = scheduleDates(updated.firstDate, weeks, updated.skipDates ?? []);
    const now: (string | null)[] = [];
    for (let i = 0; i < weeks; i++) {
      const week = regular.filter((t) => t.round === i + 1);
      const current = week[0]?.date ?? null;
      const automatic = week.every((t) => t.date === before[i]) && !week.some((t) => t.winnerId);
      if (automatic && current !== dates[i]) {
        await db.update(mlpTiesTable).set({ date: dates[i] })
          .where(and(eq(mlpTiesTable.eventId, event.id), eq(mlpTiesTable.stage, "regular"), eq(mlpTiesTable.round, i + 1)));
      }
      now.push(automatic ? dates[i] : current);
    }
    const playoff = ties.filter((t) => t.stage !== "regular");
    const last = now.filter(Boolean).sort().pop();
    if (weeks > 0 && last && playoff.length > 0 && before[weeks - 1]
      && playoff.every((t) => t.date === nextPlayDate(before[weeks - 1], event.skipDates ?? []) && !t.winnerId)) {
      await db.update(mlpTiesTable).set({ date: nextPlayDate(last, updated.skipDates ?? []) })
        .where(and(eq(mlpTiesTable.eventId, event.id), ne(mlpTiesTable.stage, "regular")));
    }
  }
  if (updates.maxTeams !== undefined) await fillFromWaitlist(updated);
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
// A player (matched on email) plays for one team per league, waiting list included.
// Returns a message naming the players already on another team, otherwise null.
async function alreadyOnAnotherTeam(eventId: string, players: MlpPlayer[], exceptTeamId?: string): Promise<string | null> {
  const others = [...await eventTeams(eventId), ...await waitingTeams(eventId)].filter((t) => t.id !== exceptTeamId);
  const where = new Map<string, string>();
  for (const t of others) for (const p of teamPlayers(t)) if (p.email) where.set(p.email, t.name);
  const taken = players.filter((p) => p.email && where.has(p.email));
  if (taken.length === 0) return null;
  const list = taken.map((p) => `${p.firstName} ${p.lastName} (${where.get(p.email!)})`).join(", ");
  return `Already on another team in this league: ${list}. A player can only be on one team per league.`;
}

const isFull = async (event: Event) => event.maxTeams != null && (await spotCount(event.id)) >= event.maxTeams;

// Returns an error message when a club admin cannot add a team, otherwise null.
async function cannotAddTeam(event: Event): Promise<string | null> {
  if (await hasSchedule(event.id)) return "The schedule is already made. Reset it in Settings to add a team.";
  if (await isFull(event)) return `This league is full (${event.maxTeams} teams). Raise the maximum in Settings to add one.`;
  return null;
}

// When spots are free and no schedule exists yet, the first teams of the waiting list move in.
async function fillFromWaitlist(event: Event): Promise<void> {
  if (await hasSchedule(event.id)) return;
  for (const team of await waitingTeams(event.id)) {
    if (await isFull(event)) return;
    await db.update(mlpTeamsTable).set({ waitlisted: false }).where(eq(mlpTeamsTable.id, team.id));
    const [club] = await db.select({ name: clubsTable.name }).from(clubsTable).where(eq(clubsTable.id, event.clubId)).limit(1);
    const info = { eventId: event.id, leagueName: event.name, clubName: club?.name ?? "the club", teamName: team.name, captainName: team.captainName ?? "the captain" };
    if (team.captainEmail) sendMlpSpotOpenedEmail(team.captainEmail, info).catch(() => {});
    emailTeammates(event, team).catch(() => {});
    clubAdminEmails(event.clubId).then((to) => sendMlpSpotFilledAdminEmail(to, info)).catch(() => {});
  }
}

router.post("/mlp-events/:id/teams", requireAuth, oneAtATime((req) => `mlp:${req.params.id}`), async (req, res): Promise<void> => {
  const event = await loadManagedEvent(req, res, param(req, "id"));
  if (!event) return;
  const blocked = await cannotAddTeam(event);
  if (blocked) { res.status(409).json({ error: blocked }); return; }
  const parsed = teamInput(req.body);
  if ("error" in parsed) { res.status(400).json({ error: parsed.error }); return; }
  const taken = await alreadyOnAnotherTeam(event.id, parsed.values.players);
  if (taken) { res.status(409).json({ error: taken }); return; }
  const [team] = await db.insert(mlpTeamsTable).values({ eventId: event.id, ...parsed.values }).returning();
  res.status(201).json(team);

  // The captain is told their team is in, with the roster the club entered.
  const [club] = await db.select({ name: clubsTable.name }).from(clubsTable).where(eq(clubsTable.id, event.clubId)).limit(1);
  sendMlpSignupConfirmationEmail(parsed.values.captainEmail, {
    eventId: event.id, leagueName: event.name, clubName: club?.name ?? "the club", teamName: team.name,
    captainName: parsed.values.captainName, players: parsed.values.players,
    firstDate: event.firstDate, startTime: event.startTime, location: event.location,
    teamCount: 0, maxTeams: event.maxTeams, addedByClub: true,
  }).catch(() => {});
  emailTeammates(event, team).catch(() => {});
});

// A captain registers their own team. The captain is always the logged-in account.
router.post("/mlp-events/:id/signup", requireAuth, oneAtATime((req) => `mlp:${req.params.id}`), async (req, res): Promise<void> => {
  const player = (req as any).player as Player;
  const event = await loadEvent(param(req, "id"), res);
  if (!event) return;
  const [club] = await db.select({ status: clubsTable.status, name: clubsTable.name }).from(clubsTable).where(eq(clubsTable.id, event.clubId)).limit(1);
  if (!event.isActive || club?.status !== "approved") { res.status(404).json({ error: "Event not found" }); return; }
  if (!event.signupOpen) { res.status(403).json({ error: "Sign-up is not open for this league." }); return; }
  if (!player.emailVerified) { res.status(403).json({ error: "Please verify your email first (see the banner at the top of the page)." }); return; }
  if (await hasSchedule(event.id)) { res.status(409).json({ error: "Sign-up is closed: the schedule is already made." }); return; }

  const email = player.email.toLowerCase();
  const parsed = teamInput({ ...req.body, captain: { ...req.body.captain, email } });
  if ("error" in parsed) { res.status(400).json({ error: parsed.error }); return; }
  const teams = await eventTeams(event.id);
  const waiting = await waitingTeams(event.id);
  const everyone = [...teams, ...waiting];
  // Full league: the team goes on the waiting list. It also queues behind any team already waiting.
  const waitlisted = waiting.length > 0 || (await isFull(event));
  if (everyone.some((t) => t.captainEmail === email)) { res.status(409).json({ error: "You have already signed up a team in this league." }); return; }
  if (everyone.some((t) => t.name.toLowerCase() === parsed.values.name.toLowerCase())) { res.status(409).json({ error: "That team name is already taken in this league." }); return; }
  const short = rosterProblem(parsed.values.players);
  if (short) { res.status(400).json({ error: short }); return; }
  const taken = await alreadyOnAnotherTeam(event.id, parsed.values.players);
  if (taken) { res.status(409).json({ error: taken }); return; }
  const [team] = await db.insert(mlpTeamsTable).values({ eventId: event.id, ...parsed.values, waitlisted }).returning();
  res.status(201).json(team);

  // Emails go out after the answer; a mail problem never blocks a sign-up.
  const info = {
    eventId: event.id, leagueName: event.name, clubName: club?.name ?? "the club", teamName: team.name,
    captainName: parsed.values.captainName, players: parsed.values.players,
    firstDate: event.firstDate, startTime: event.startTime, location: event.location,
    teamCount: teams.length + (waitlisted ? 0 : 1), maxTeams: event.maxTeams,
    waitlistPosition: waitlisted ? waiting.length + 1 : null,
  };
  sendMlpSignupConfirmationEmail(email, info).catch(() => {});
  if (!waitlisted) emailTeammates(event, team).catch(() => {});
  clubAdminEmails(event.clubId).then((to) => sendMlpSignupAdminEmail(to, info)).catch(() => {});
});

// The team plus what the caller may do with it: a club admin always, the team's captain until the schedule is made.
async function loadEditableTeam(req: Request, res: Response) {
  const player = (req as any).player as Player;
  const [team] = await db.select().from(mlpTeamsTable).where(eq(mlpTeamsTable.id, param(req, "teamId"))).limit(1);
  if (!team) { res.status(404).json({ error: "Team not found" }); return null; }
  const event = await loadEvent(team.eventId, res);
  if (!event) return null;
  const admin = await isClubAdmin(player, event.clubId);
  const captain = !!player.emailVerified && !!team.captainEmail && team.captainEmail === player.email.toLowerCase();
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
  // Captains must keep a playable roster; a club admin may save an incomplete one and finish it later.
  const short = ctx.admin ? null : rosterProblem(parsed.values.players);
  if (short) { res.status(400).json({ error: short }); return; }
  const taken = await alreadyOnAnotherTeam(ctx.event.id, parsed.values.players, ctx.team.id);
  if (taken) { res.status(409).json({ error: taken }); return; }
  // Paid ticks follow each player (matched on email); a new player starts as not paid.
  const wasPaid = new Set(teamPlayers(ctx.team).filter((p) => p.paid && p.email).map((p) => p.email));
  const players = parsed.values.players.map((p) => ({ ...p, paid: !!p.email && wasPaid.has(p.email) }));
  const [team] = await db.update(mlpTeamsTable).set({ ...parsed.values, players, paid: allPaid(players) }).where(eq(mlpTeamsTable.id, ctx.team.id)).returning();
  res.json(team);
  // Players added by this change are told they are on the team (not while it is on the waiting list).
  const before = new Set(teamPlayers(ctx.team).map((p) => p.email));
  const added = new Set(players.map((p) => p.email).filter((e): e is string => !!e && !before.has(e)));
  if (added.size > 0 && !team.waitlisted) emailTeammates(ctx.event, team, added).catch(() => {});
});

router.delete("/mlp-teams/:teamId", requireAuth, async (req, res): Promise<void> => {
  const ctx = await loadEditableTeam(req, res);
  if (!ctx) return;
  if (ctx.scheduled) { res.status(409).json({ error: "The schedule is already made. Withdraw the team instead: its remaining matches become forfeits." }); return; }
  await db.delete(mlpTeamsTable).where(eq(mlpTeamsTable.id, ctx.team.id));
  if (!ctx.team.waitlisted) await fillFromWaitlist(ctx.event);
  res.json({ success: true });
  emailTeamRemoved(ctx.event, ctx.team, ctx.admin ? "club" : "captain", false).catch(() => {});
  if (!ctx.admin && !ctx.team.waitlisted) {
    clubAdminEmails(ctx.event.clubId).then(async (to) => sendMlpTeamLeftAdminEmail(to, {
      clubName: await clubNameOf(ctx.event.clubId), eventId: ctx.event.id, leagueName: ctx.event.name, teamName: ctx.team.name, captainName: ctx.team.captainName ?? "The captain",
    })).catch(() => {});
  }
});

async function loadAdminTeam(req: Request, res: Response) {
  const [team] = await db.select().from(mlpTeamsTable).where(eq(mlpTeamsTable.id, param(req, "teamId"))).limit(1);
  if (!team) { res.status(404).json({ error: "Team not found" }); return null; }
  const event = await loadManagedEvent(req, res, team.eventId);
  return event ? { team, event } : null;
}

// The club ticks players as paid: one player (by email) or, without an email, the whole team.
// Payment itself happens outside the site. The team counts as paid when every player is ticked.
router.put("/mlp-teams/:teamId/paid", requireAuth, oneAtATime((req) => `mlpteam:${req.params.teamId}`), async (req, res): Promise<void> => {
  const ctx = await loadAdminTeam(req, res);
  if (!ctx) return;
  const paid = !!req.body?.paid;
  const email = clean(req.body?.email)?.toLowerCase() ?? null;
  const current = teamPlayers(ctx.team);
  if (email && !current.some((p) => p.email === email)) { res.status(404).json({ error: "That player is not on this team" }); return; }
  const players = current.map((p) => (!email || p.email === email ? { ...p, paid } : p));
  const [team] = await db.update(mlpTeamsTable).set({ players, paid: allPaid(players) }).where(eq(mlpTeamsTable.id, ctx.team.id)).returning();
  res.json({ id: team.id, paid: team.paid });
});

// A team leaves mid-season: results so far stay, every match still to play becomes a forfeit.
router.post("/mlp-teams/:teamId/withdraw", requireAuth, async (req, res): Promise<void> => {
  const ctx = await loadAdminTeam(req, res);
  if (!ctx) return;
  if (!(await hasSchedule(ctx.event.id))) { res.status(409).json({ error: "There is no schedule yet. Remove the team instead." }); return; }
  if (ctx.team.withdrawnAt) { res.json({ success: true }); return; }
  await db.update(mlpTeamsTable).set({ withdrawnAt: new Date() }).where(eq(mlpTeamsTable.id, ctx.team.id));
  await forfeitWithdrawn(ctx.event.id);
  await syncPlayoffs(ctx.event.id);
  res.json({ success: true });
  emailTeamRemoved(ctx.event, ctx.team, "club", true).catch(() => {});
});

router.post("/mlp-teams/:teamId/reinstate", requireAuth, async (req, res): Promise<void> => {
  const ctx = await loadAdminTeam(req, res);
  if (!ctx) return;
  if (!ctx.team.withdrawnAt) { res.json({ success: true }); return; }
  const [playoff] = await db.select({ id: mlpTiesTable.id }).from(mlpTiesTable)
    .where(and(eq(mlpTiesTable.eventId, ctx.event.id), ne(mlpTiesTable.stage, "regular"))).limit(1);
  if (playoff) { res.status(409).json({ error: "Championship day is already set up. Reset it in Settings before bringing a team back." }); return; }
  await db.update(mlpTeamsTable).set({ withdrawnAt: null }).where(eq(mlpTeamsTable.id, ctx.team.id));
  // Its forfeited matches are open again (a match against another withdrawn team stays a forfeit).
  await db.update(mlpTiesTable).set({ forfeitBy: null, winnerId: null, updatedAt: new Date() })
    .where(and(eq(mlpTiesTable.eventId, ctx.event.id), eq(mlpTiesTable.forfeitBy, ctx.team.id), gte(mlpTiesTable.updatedAt, ctx.team.withdrawnAt)));
  await forfeitWithdrawn(ctx.event.id);
  res.json({ success: true });
});

// ── Club admin: schedule and playoffs ─────────────────────────────────────────

router.post("/mlp-events/:id/schedule", requireAuth, oneAtATime((req) => `mlp:${req.params.id}`), async (req, res): Promise<void> => {
  const event = await loadManagedEvent(req, res, param(req, "id"));
  if (!event) return;
  const teams = (await eventTeams(event.id)).filter((t) => !t.withdrawnAt);
  if (teams.length < 2) { res.status(400).json({ error: "Add at least two teams first" }); return; }
  const unpaid = teams.filter((t) => !t.paid).map((t) => `${t.name} (${unpaidCount(t)} not paid)`);
  if (unpaid.length > 0) {
    res.status(409).json({ error: `Players not marked as paid: ${unpaid.join(", ")}. Tick them as paid in the Teams tab, or remove the team, before creating the schedule.` });
    return;
  }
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
  await db.update(mlpEventsTable).set({ scheduleNotifiedAt: null, playoffSeeds: null }).where(eq(mlpEventsTable.id, event.id));
  await fillFromWaitlist(event);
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

router.post("/mlp-events/:id/playoffs", requireAuth, oneAtATime((req) => `mlp:${req.params.id}`), async (req, res): Promise<void> => {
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
  const ranked = rankedActive(teams, ties, event.gamePoints);
  const lastDate = regular.map((t) => t.date).filter(Boolean).sort().pop();
  const date = isDate(req.body?.date) ? req.body.date : lastDate ? nextPlayDate(lastDate, event.skipDates ?? []) : null;
  const openers = championshipOpeners(ranked);
  if (openers.length === 0) { res.status(400).json({ error: "At least two teams are needed" }); return; }
  await db.insert(mlpTiesTable).values(openers.map((o) => ({ eventId: event.id, date, ...o })));
  await db.update(mlpEventsTable).set({ playoffSeeds: ranked }).where(eq(mlpEventsTable.id, event.id));
  res.status(201).json({ success: true });
});

router.delete("/mlp-events/:id/playoffs", requireAuth, async (req, res): Promise<void> => {
  const event = await loadManagedEvent(req, res, param(req, "id"));
  if (!event) return;
  await db.delete(mlpTiesTable).where(and(eq(mlpTiesTable.eventId, event.id), ne(mlpTiesTable.stage, "regular")));
  await db.update(mlpEventsTable).set({ playoffSeeds: null }).where(eq(mlpEventsTable.id, event.id));
  res.json({ success: true });
});

// ── Scores: either captain or a club admin. One entry is final, no dispute step. ──

router.put("/mlp-ties/:tieId/score", requireAuth, oneAtATime((req) => `mlptie:${req.params.tieId}`), async (req, res): Promise<void> => {
  const player = (req as any).player as Player;
  const [tie] = await db.select().from(mlpTiesTable).where(eq(mlpTiesTable.id, param(req, "tieId"))).limit(1);
  if (!tie) { res.status(404).json({ error: "Match not found" }); return; }
  const event = await loadEvent(tie.eventId, res);
  if (!event) return;

  const admin = await isClubAdmin(player, event.clubId);
  if (!admin) {
    const sides = await db.select({ captainEmail: mlpTeamsTable.captainEmail }).from(mlpTeamsTable)
      .where(inArray(mlpTeamsTable.id, [tie.teamAId, tie.teamBId]));
    if (!player.emailVerified || !sides.some((s) => s.captainEmail && s.captainEmail === player.email.toLowerCase())) {
      res.status(403).json({ error: "Only the two captains or a club admin can enter this score" });
      return;
    }
    if (tie.forfeitBy) { res.status(409).json({ error: "This match was recorded as a forfeit. Ask a club admin to change it." }); return; }
    if (tie.stage === "regular") {
      const [playoff] = await db.select({ id: mlpTiesTable.id }).from(mlpTiesTable)
        .where(and(eq(mlpTiesTable.eventId, event.id), ne(mlpTiesTable.stage, "regular"))).limit(1);
      if (playoff) { res.status(409).json({ error: "Championship week has started. Ask a club admin to correct this score." }); return; }
    }
  }

  const parsed = cleanScores(req.body.scores, event.gamePoints);
  if ("error" in parsed) { res.status(400).json({ error: parsed.error }); return; }
  const result = tieResult(parsed.scores);
  const winnerId = result.winner === "A" ? tie.teamAId : result.winner === "B" ? tie.teamBId : null;
  const [updated] = await db.update(mlpTiesTable)
    .set({ scores: parsed.scores, winnerId, forfeitBy: null, updatedAt: new Date() })
    .where(eq(mlpTiesTable.id, tie.id)).returning();
  if (tie.stage !== "regular") await syncPlayoffs(event.id);
  res.json({ ...updated, result });

  // Once the match has a result, the captain(s) who did not enter it get the score by email.
  if (!result.complete) return;
  (async () => {
    const sides = await db.select().from(mlpTeamsTable).where(inArray(mlpTeamsTable.id, [tie.teamAId, tie.teamBId]));
    const teamA = sides.find((t) => t.id === tie.teamAId), teamB = sides.find((t) => t.id === tie.teamBId);
    if (!teamA || !teamB) return;
    const me = player.email.toLowerCase();
    const to = [...new Set([teamA.captainEmail, teamB.captainEmail].filter((e): e is string => !!e && e !== me))];
    if (to.length === 0) return;
    const names: Record<string, string> = { wd: "Women's doubles", md: "Men's doubles", mx1: "Mixed doubles 1", mx2: "Mixed doubles 2", db: "Dreambreaker" };
    const games = (["wd", "md", "mx1", "mx2", "db"] as const).filter((k) => parsed.scores[k])
      .map((k) => ({ label: names[k], a: parsed.scores[k]![0], b: parsed.scores[k]![1] }));
    const captainOf = [teamA, teamB].find((t) => t.captainEmail === me);
    await sendMlpScoreEnteredEmail(to, {
      eventId: event.id, leagueName: event.name, clubName: await clubNameOf(event.clubId),
      label: tie.stage === "regular" ? `week ${tie.round}` : "championship day", date: tie.date,
      teamA: teamA.name, teamB: teamB.name, changed: !!tie.winnerId,
      enteredBy: captainOf ? `${captainOf.captainName ?? "The captain"} (captain of ${captainOf.name})` : "The club",
      games, gamesA: result.gamesA, gamesB: result.gamesB, winner: result.winner === "A" ? teamA.name : teamB.name,
      adminEmails: await clubAdminEmails(event.clubId),
    });
  })().catch(() => {});
});

// ── Blind lineups ─────────────────────────────────────────────────────────────
// Each captain chooses who plays the four games of a match. Nobody sees the other team's
// lineup until both are in; from then on both are shown and only a club admin can change one.

const LINEUP_GAMES = ["wd", "md", "mx1", "mx2"] as const;
const LINEUP_LABEL: Record<(typeof LINEUP_GAMES)[number], string> = { wd: "Women's doubles", md: "Men's doubles", mx1: "Mixed 1", mx2: "Mixed 2" };

function cleanLineup(input: any, roster: MlpPlayer[]): { error: string } | { lineup: MlpLineup } {
  if (!input || typeof input !== "object") return { error: "The lineup is missing" };
  const byEmail = new Map(roster.filter((p) => p.email).map((p) => [p.email!.toLowerCase(), p]));
  const out = {} as MlpLineup;
  for (const g of LINEUP_GAMES) {
    const picks = Array.isArray(input[g]) ? input[g].map((e: unknown) => String(e ?? "").trim().toLowerCase()) : [];
    if (picks.length !== 2 || picks.some((e: string) => !e)) return { error: `${LINEUP_LABEL[g]}: choose two players` };
    if (picks[0] === picks[1]) return { error: `${LINEUP_LABEL[g]}: choose two different players` };
    const people = picks.map((e: string) => byEmail.get(e));
    if (people.some((p: MlpPlayer | undefined) => !p)) return { error: `${LINEUP_LABEL[g]}: every player must be on the team's roster` };
    const women = people.filter((p: MlpPlayer) => p.gender === "F").length;
    if (g === "wd" && women !== 2) return { error: "Women's doubles needs two women" };
    if (g === "md" && women !== 0) return { error: "Men's doubles needs two men" };
    if ((g === "mx1" || g === "mx2") && women !== 1) return { error: `${LINEUP_LABEL[g]} needs one woman and one man` };
    // In a mixed game the woman is listed first.
    const ordered = g === "mx1" || g === "mx2" ? [...people].sort((x: MlpPlayer, y: MlpPlayer) => (x.gender === "F" ? -1 : 1) - (y.gender === "F" ? -1 : 1)) : people;
    out[g] = ordered.map((p: MlpPlayer) => ({ email: p.email!.toLowerCase(), firstName: p.firstName, lastName: p.lastName }));
  }
  const mixed = [...out.mx1, ...out.mx2].map((p) => p.email);
  if (new Set(mixed).size !== mixed.length) return { error: "A player can only be in one of the two mixed games" };
  const doubles = [...out.wd, ...out.md].map((p) => p.email);
  if (new Set(doubles).size !== doubles.length) return { error: "A player cannot be in both doubles games" };
  return { lineup: out };
}

// The match, the team and what the caller may do with that team's lineup.
async function loadLineupContext(req: Request, res: Response) {
  const player = (req as any).player as Player;
  const [tie] = await db.select().from(mlpTiesTable).where(eq(mlpTiesTable.id, param(req, "tieId"))).limit(1);
  if (!tie) { res.status(404).json({ error: "Match not found" }); return null; }
  const event = await loadEvent(tie.eventId, res);
  if (!event) return null;
  const teamId = String(req.body?.teamId ?? req.query.teamId ?? "");
  if (teamId !== tie.teamAId && teamId !== tie.teamBId) { res.status(400).json({ error: "Choose one of the two teams of this match" }); return null; }
  const [team] = await db.select().from(mlpTeamsTable).where(eq(mlpTeamsTable.id, teamId)).limit(1);
  if (!team) { res.status(404).json({ error: "Team not found" }); return null; }
  const admin = await isClubAdmin(player, event.clubId);
  const captain = !!player.emailVerified && !!team.captainEmail && team.captainEmail === player.email.toLowerCase();
  if (!admin && !captain) { res.status(403).json({ error: "Only the team's captain or a club admin can set this lineup" }); return null; }
  const rows = await db.select().from(mlpLineupsTable).where(eq(mlpLineupsTable.tieId, tie.id));
  const revealed = rows.some((r) => r.teamId === tie.teamAId) && rows.some((r) => r.teamId === tie.teamBId);
  if (!admin) {
    if (team.withdrawnAt) { res.status(409).json({ error: "This team has left the league." }); return null; }
    if (tie.forfeitBy || tie.winnerId) { res.status(409).json({ error: "This match already has a result." }); return null; }
    if (revealed) { res.status(409).json({ error: "Both lineups are in and locked. Ask a club admin to change yours." }); return null; }
  }
  return { tie, event, team, admin, rows, revealed, player };
}

router.put("/mlp-ties/:tieId/lineup", requireAuth, oneAtATime((req) => `mlptie:${req.params.tieId}`), async (req, res): Promise<void> => {
  const ctx = await loadLineupContext(req, res);
  if (!ctx) return;
  const parsed = cleanLineup(req.body?.lineup, teamPlayers(ctx.team));
  if ("error" in parsed) { res.status(400).json({ error: parsed.error }); return; }
  const had = ctx.rows.some((r) => r.teamId === ctx.team.id);
  await db.insert(mlpLineupsTable).values({ tieId: ctx.tie.id, teamId: ctx.team.id, lineup: parsed.lineup, submittedBy: ctx.player.email.toLowerCase() })
    .onConflictDoUpdate({ target: [mlpLineupsTable.tieId, mlpLineupsTable.teamId], set: { lineup: parsed.lineup, submittedBy: ctx.player.email.toLowerCase(), updatedAt: new Date() } });
  const otherId = ctx.team.id === ctx.tie.teamAId ? ctx.tie.teamBId : ctx.tie.teamAId;
  const otherRow = ctx.rows.find((r) => r.teamId === otherId);
  const nowRevealed = !!otherRow;
  res.json({ success: true, revealed: nowRevealed });

  // Emails: both lineups to both captains the moment the second one arrives; a nudge to the other captain after the first.
  if (had) return;
  (async () => {
    const [other] = await db.select().from(mlpTeamsTable).where(eq(mlpTeamsTable.id, otherId)).limit(1);
    if (!other) return;
    const ref = { clubName: await clubNameOf(ctx.event.clubId), eventId: ctx.event.id, leagueName: ctx.event.name, label: ctx.tie.stage === "regular" ? `Week ${ctx.tie.round}` : "Championship day", date: ctx.tie.date };
    const names = (l: MlpLineup) => Object.fromEntries(LINEUP_GAMES.map((g) => [g, l[g].map((p) => `${p.firstName} ${p.lastName}`.trim())])) as Record<(typeof LINEUP_GAMES)[number], string[]>;
    if (nowRevealed) {
      const mine = names(parsed.lineup), theirs = names(otherRow!.lineup);
      const aIsMine = ctx.team.id === ctx.tie.teamAId;
      const to = [ctx.team.captainEmail, other.captainEmail].filter((e): e is string => !!e);
      const teamA = aIsMine ? ctx.team.name : other.name, teamB = aIsMine ? other.name : ctx.team.name;
      await sendMlpLineupsRevealedEmail([...new Set(to)], { ...ref, teamA, teamB, lineupA: aIsMine ? mine : theirs, lineupB: aIsMine ? theirs : mine });
    } else if (other.captainEmail && !other.withdrawnAt) {
      await sendMlpLineupWaitingEmail(other.captainEmail, { ...ref, myTeam: other.name, otherTeam: ctx.team.name });
    }
  })().catch(() => {});
});

router.delete("/mlp-ties/:tieId/lineup", requireAuth, oneAtATime((req) => `mlptie:${req.params.tieId}`), async (req, res): Promise<void> => {
  const ctx = await loadLineupContext(req, res);
  if (!ctx) return;
  await db.delete(mlpLineupsTable).where(and(eq(mlpLineupsTable.tieId, ctx.tie.id), eq(mlpLineupsTable.teamId, ctx.team.id)));
  res.json({ success: true });
});

// A team did not show up: the other team wins without a score. Club admins only. `teamId: null` undoes it.
router.put("/mlp-ties/:tieId/forfeit", requireAuth, async (req, res): Promise<void> => {
  const [tie] = await db.select().from(mlpTiesTable).where(eq(mlpTiesTable.id, param(req, "tieId"))).limit(1);
  if (!tie) { res.status(404).json({ error: "Match not found" }); return; }
  const event = await loadManagedEvent(req, res, tie.eventId);
  if (!event) return;
  const teamId = req.body?.teamId ?? null;
  if (teamId === null) {
    if (!tie.forfeitBy) { res.json(tie); return; }
    const [side] = await db.select({ withdrawnAt: mlpTeamsTable.withdrawnAt }).from(mlpTeamsTable).where(eq(mlpTeamsTable.id, tie.forfeitBy)).limit(1);
    if (side?.withdrawnAt) { res.status(409).json({ error: "This team has withdrawn from the league. Bring the team back first (Teams tab)." }); return; }
    await db.update(mlpTiesTable).set({ forfeitBy: null, winnerId: null, updatedAt: new Date() }).where(eq(mlpTiesTable.id, tie.id));
  } else {
    if (teamId !== tie.teamAId && teamId !== tie.teamBId) { res.status(400).json({ error: "Choose one of the two teams of this match" }); return; }
    await db.update(mlpTiesTable)
      .set({ scores: {}, forfeitBy: teamId, winnerId: teamId === tie.teamAId ? tie.teamBId : tie.teamAId, updatedAt: new Date() })
      .where(eq(mlpTiesTable.id, tie.id));
  }
  if (tie.stage !== "regular") await syncPlayoffs(event.id);
  res.json({ success: true });
});

// ── Players looking for a team: routes ────────────────────────────────────────

const openForPlayers = async (event: Event) => {
  const [club] = await db.select({ status: clubsTable.status, name: clubsTable.name }).from(clubsTable).where(eq(clubsTable.id, event.clubId)).limit(1);
  return event.isActive && club?.status === "approved" ? club : null;
};

// A player without a team puts themselves on the list (or updates their entry).
router.post("/mlp-events/:id/free-agents", requireAuth, async (req, res): Promise<void> => {
  const player = (req as any).player as Player;
  const event = await loadEvent(param(req, "id"), res);
  if (!event) return;
  const club = await openForPlayers(event);
  if (!club) { res.status(404).json({ error: "Event not found" }); return; }
  if (!event.signupOpen) { res.status(403).json({ error: "Sign-up is not open for this league." }); return; }
  if (!player.emailVerified) { res.status(403).json({ error: "Please verify your email first (see the banner at the top of the page)." }); return; }
  const gender = req.body?.gender, level = clean(req.body?.level)?.slice(0, 40), note = clean(req.body?.note)?.slice(0, 300) ?? null;
  if (gender !== "F" && gender !== "M") { res.status(400).json({ error: "Choose woman or man" }); return; }
  if (!level) { res.status(400).json({ error: "Tell us your level" }); return; }
  const everyTeam = [...await eventTeams(event.id), ...await waitingTeams(event.id)];
  const email = player.email.toLowerCase();
  if (everyTeam.some((t) => teamPlayers(t).some((p) => p.email === email))) { res.status(409).json({ error: "You are already on a team in this league." }); return; }
  const [existing] = await db.select().from(mlpFreeAgentsTable)
    .where(and(eq(mlpFreeAgentsTable.eventId, event.id), eq(mlpFreeAgentsTable.playerId, player.id))).limit(1);
  if (existing) {
    await db.update(mlpFreeAgentsTable).set({ gender, level, note }).where(eq(mlpFreeAgentsTable.id, existing.id));
    res.json({ success: true });
    return;
  }
  await db.insert(mlpFreeAgentsTable).values({ eventId: event.id, playerId: player.id, gender, level, note });
  res.status(201).json({ success: true });
  clubAdminEmails(event.clubId).then((to) => sendMlpFreeAgentAdminEmail(to, {
    clubName: club.name, eventId: event.id, leagueName: event.name, playerName: player.fullName, gender, level, note,
  })).catch(() => {});
});

router.delete("/mlp-events/:id/free-agents/me", requireAuth, async (req, res): Promise<void> => {
  const player = (req as any).player as Player;
  const event = await loadEvent(param(req, "id"), res);
  if (!event) return;
  await db.delete(mlpFreeAgentsTable).where(and(eq(mlpFreeAgentsTable.eventId, event.id), eq(mlpFreeAgentsTable.playerId, player.id)));
  res.json({ success: true });
});

async function loadAgent(req: Request, res: Response) {
  const id = param(req, "agentId");
  const [row] = /^[0-9a-f-]{36}$/i.test(id)
    ? await db.select({ agent: mlpFreeAgentsTable, player: playersTable }).from(mlpFreeAgentsTable)
      .innerJoin(playersTable, eq(mlpFreeAgentsTable.playerId, playersTable.id)).where(eq(mlpFreeAgentsTable.id, id)).limit(1)
    : [];
  if (!row) { res.status(404).json({ error: "This player is no longer on the list" }); return null; }
  const event = await loadEvent(row.agent.eventId, res);
  return event ? { ...row, event } : null;
}

// A captain invites a listed player to their team. Captains never see the player's email.
router.post("/mlp-free-agents/:agentId/invite", requireAuth, async (req, res): Promise<void> => {
  const me = (req as any).player as Player;
  const ctx = await loadAgent(req, res);
  if (!ctx) return;
  const [team] = me.emailVerified ? (await eventTeams(ctx.event.id)).filter((t) => t.captainEmail === me.email.toLowerCase() && !t.withdrawnAt) : [];
  if (!team) { res.status(403).json({ error: "Only the captain of a team in this league can invite a player" }); return; }
  if (await hasSchedule(ctx.event.id)) { res.status(409).json({ error: "The schedule is made. Ask a club admin to add a player to your team." }); return; }
  if (teamPlayers(team).length >= MAX_ROSTER) { res.status(409).json({ error: `Your team already has ${MAX_ROSTER} players.` }); return; }
  const [existing] = await db.select().from(mlpTeamInvitesTable)
    .where(and(eq(mlpTeamInvitesTable.freeAgentId, ctx.agent.id), eq(mlpTeamInvitesTable.teamId, team.id))).limit(1);
  if (existing) { res.status(409).json({ error: existing.status === "declined" ? "This player declined your invitation." : "You already invited this player." }); return; }
  await db.insert(mlpTeamInvitesTable).values({ freeAgentId: ctx.agent.id, teamId: team.id });
  res.status(201).json({ success: true });
  sendMlpTeamInviteEmail(ctx.player.email, { clubName: await clubNameOf(ctx.event.clubId), eventId: ctx.event.id, leagueName: ctx.event.name, teamName: team.name, captainName: team.captainName ?? "The captain" }).catch(() => {});
});

// The invited player answers.
router.post("/mlp-invites/:inviteId/:answer", requireAuth, async (req, res): Promise<void> => {
  const me = (req as any).player as Player;
  const answer = param(req, "answer"), id = param(req, "inviteId");
  if (answer !== "accept" && answer !== "decline") { res.status(404).json({ error: "Not found" }); return; }
  const [row] = /^[0-9a-f-]{36}$/i.test(id)
    ? await db.select({ invite: mlpTeamInvitesTable, agent: mlpFreeAgentsTable, team: mlpTeamsTable }).from(mlpTeamInvitesTable)
      .innerJoin(mlpFreeAgentsTable, eq(mlpTeamInvitesTable.freeAgentId, mlpFreeAgentsTable.id))
      .innerJoin(mlpTeamsTable, eq(mlpTeamInvitesTable.teamId, mlpTeamsTable.id))
      .where(eq(mlpTeamInvitesTable.id, id)).limit(1)
    : [];
  if (!row || row.agent.playerId !== me.id || row.invite.status !== "pending") { res.status(404).json({ error: "This invitation is no longer open" }); return; }
  const [event] = await db.select().from(mlpEventsTable).where(eq(mlpEventsTable.id, row.agent.eventId)).limit(1);
  if (answer === "accept") {
    if (row.team.withdrawnAt) { res.status(409).json({ error: "This team has left the league." }); return; }
    if (await hasSchedule(row.agent.eventId)) { res.status(409).json({ error: "The schedule is made. Ask a club admin to add you to the team." }); return; }
    const taken = await alreadyOnAnotherTeam(row.agent.eventId, [{ firstName: "", lastName: "", gender: "F", email: me.email.toLowerCase() } as MlpPlayer], row.team.id);
    if (taken) { res.status(409).json({ error: "You are already on a team in this league." }); return; }
    const problem = await addAgentToTeam(row.agent, me, row.team);
    if (problem) { res.status(409).json({ error: problem }); return; }
  } else {
    await db.update(mlpTeamInvitesTable).set({ status: "declined" }).where(eq(mlpTeamInvitesTable.id, row.invite.id));
  }
  res.json({ success: true });
  if (row.team.captainEmail && event) {
    sendMlpInviteAnswerEmail(row.team.captainEmail, { clubName: await clubNameOf(event.clubId), eventId: event.id, leagueName: event.name, teamName: row.team.name, playerFirstName: firstNameOf(me), accepted: answer === "accept" }).catch(() => {});
  }
});

// The club places a listed player: on an existing team, or as captain of a new team.
router.post("/mlp-free-agents/:agentId/place", requireAuth, async (req, res): Promise<void> => {
  const ctx = await loadAgent(req, res);
  if (!ctx) return;
  if (!(await isClubAdmin((req as any).player, ctx.event.clubId))) { res.status(403).json({ error: "Not an admin of this club" }); return; }
  const newTeamName = clean(req.body?.newTeamName);
  let placedOn: string;
  if (newTeamName) {
    const blocked = await cannotAddTeam(ctx.event);
    if (blocked) { res.status(409).json({ error: blocked }); return; }
    const everyTeam = [...await eventTeams(ctx.event.id), ...await waitingTeams(ctx.event.id)];
    if (everyTeam.some((t) => t.name.toLowerCase() === newTeamName.toLowerCase())) { res.status(409).json({ error: "That team name is already taken in this league." }); return; }
    const email = ctx.player.email.toLowerCase();
    const captain: MlpPlayer = { firstName: firstNameOf(ctx.player), lastName: lastNameOf(ctx.player), gender: ctx.agent.gender === "M" ? "M" : "F", email, isCaptain: true, paid: false };
    await db.insert(mlpTeamsTable).values({ eventId: ctx.event.id, name: newTeamName, players: [captain], captainName: `${captain.firstName} ${captain.lastName}`, captainEmail: email });
    await db.delete(mlpFreeAgentsTable).where(eq(mlpFreeAgentsTable.id, ctx.agent.id));
    placedOn = newTeamName;
  } else {
    const [team] = await db.select().from(mlpTeamsTable)
      .where(and(eq(mlpTeamsTable.id, String(req.body?.teamId ?? "")), eq(mlpTeamsTable.eventId, ctx.event.id))).limit(1).catch(() => []);
    if (!team) { res.status(400).json({ error: "Choose a team" }); return; }
    const problem = await addAgentToTeam(ctx.agent, ctx.player, team);
    if (problem) { res.status(409).json({ error: problem }); return; }
    placedOn = team.name;
  }
  res.json({ success: true });
  sendMlpPlacedEmail(ctx.player.email, { clubName: await clubNameOf(ctx.event.clubId), eventId: ctx.event.id, leagueName: ctx.event.name, teamName: placedOn, isNewTeam: !!newTeamName }).catch(() => {});
});

router.delete("/mlp-free-agents/:agentId", requireAuth, async (req, res): Promise<void> => {
  const ctx = await loadAgent(req, res);
  if (!ctx) return;
  if (!(await isClubAdmin((req as any).player, ctx.event.clubId))) { res.status(403).json({ error: "Not an admin of this club" }); return; }
  await db.delete(mlpFreeAgentsTable).where(eq(mlpFreeAgentsTable.id, ctx.agent.id));
  res.json({ success: true });
});

export default router;
