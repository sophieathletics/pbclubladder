import { Router, type IRouter } from "express";
import {
  db, clubsTable, playersTable, laddersTable, seasonsTable, teamsTable, ladderStandingsTable,
  sessionLaddersTable, sessionLadderEntriesTable, ladderSessionsTable, sessionRoundsTable, sessionGamesTable,
  mlpEventsTable, mlpTeamsTable, mlpTiesTable,
} from "@workspace/db";
import { eq, and, or, asc, desc, isNull, inArray, sql } from "drizzle-orm";
import { requireAuth } from "../lib/auth";

const router: IRouter = Router();

// Everything the logged-in player takes part in, across the three formats.
router.get("/my-events", requireAuth, async (req, res): Promise<void> => {
  const player = (req as any).player as typeof playersTable.$inferSelect;
  const email = player.email.toLowerCase();

  // ── Challenge ladders: my team in each active season ──
  const teamRows = await db.select({ team: teamsTable, season: seasonsTable, ladder: laddersTable })
    .from(teamsTable)
    .innerJoin(seasonsTable, eq(teamsTable.seasonId, seasonsTable.id))
    .innerJoin(laddersTable, eq(seasonsTable.ladderId, laddersTable.id))
    .where(and(
      eq(seasonsTable.isActive, true), isNull(teamsTable.withdrawnAt),
      or(eq(teamsTable.player1Id, player.id), eq(teamsTable.player2Id, player.id)),
    ));
  const challenge = await Promise.all(teamRows.map(async ({ team, season, ladder }) => {
    const partnerId = team.player1Id === player.id ? team.player2Id : team.player1Id;
    const [partner] = partnerId !== player.id
      ? await db.select({ fullName: playersTable.fullName }).from(playersTable).where(eq(playersTable.id, partnerId)).limit(1)
      : [];
    const [standing] = await db.select().from(ladderStandingsTable)
      .where(and(eq(ladderStandingsTable.seasonId, season.id), eq(ladderStandingsTable.teamId, team.id))).limit(1);
    const [teamCount] = await db.select({ count: sql<number>`count(*)::int` }).from(ladderStandingsTable)
      .where(eq(ladderStandingsTable.seasonId, season.id));
    const [club] = ladder.clubId
      ? await db.select({ name: clubsTable.name, slug: clubsTable.slug }).from(clubsTable).where(eq(clubsTable.id, ladder.clubId)).limit(1)
      : [];
    return {
      ladderId: ladder.id, name: ladder.name, club: club ?? null,
      seasonId: season.id, endDate: season.endDate,
      teamId: team.id, teamName: team.teamName, teamStatus: team.status, paymentStatus: team.paymentStatus,
      partnerName: partner?.fullName ?? null,
      position: standing?.position ?? null, wins: standing?.wins ?? 0, losses: standing?.losses ?? 0,
      teamCount: teamCount?.count ?? 0,
    };
  }));

  // ── Weekly ladders: entries linked to my account ──
  const entryRows = await db.select({ entry: sessionLadderEntriesTable, ladder: sessionLaddersTable, club: clubsTable })
    .from(sessionLadderEntriesTable)
    .innerJoin(sessionLaddersTable, eq(sessionLadderEntriesTable.ladderId, sessionLaddersTable.id))
    .innerJoin(clubsTable, eq(sessionLaddersTable.clubId, clubsTable.id))
    .where(and(
      isNull(sessionLadderEntriesTable.withdrawnAt), eq(sessionLaddersTable.isActive, true), eq(clubsTable.status, "approved"),
      or(eq(sessionLadderEntriesTable.player1Id, player.id), eq(sessionLadderEntriesTable.player2Id, player.id)),
    ));
  const weekly = await Promise.all(entryRows.map(async ({ entry, ladder, club }) => {
    const sessions = await db.select().from(ladderSessionsTable)
      .where(eq(ladderSessionsTable.ladderId, ladder.id)).orderBy(asc(ladderSessionsTable.sessionNumber));
    const live = sessions.find((s) => s.status === "live");
    const next = sessions.find((s) => s.status === "scheduled");
    let court: number | null = null, sittingOut = false, roundNumber: number | null = null;
    if (live) {
      const [round] = await db.select().from(sessionRoundsTable)
        .where(eq(sessionRoundsTable.sessionId, live.id)).orderBy(desc(sessionRoundsTable.roundNumber)).limit(1);
      if (round) {
        roundNumber = round.roundNumber;
        const games = await db.select().from(sessionGamesTable).where(eq(sessionGamesTable.roundId, round.id));
        const mine = games.find((g) => g.sideA.includes(entry.id) || g.sideB.includes(entry.id));
        court = mine?.court ?? null;
        sittingOut = !mine;
      }
    }
    return {
      id: ladder.id, name: ladder.name, club: { name: club.name, slug: club.slug },
      entryName: entry.name, waitlisted: entry.waitlisted, partnerMode: ladder.partnerMode, startTime: ladder.startTime, location: ladder.location,
      sessionCount: sessions.length, sessionsDone: sessions.filter((s) => s.status === "done").length,
      live: live ? { date: live.date, roundNumber, court, sittingOut } : null,
      nextDate: next?.date ?? null,
    };
  }));

  // ── MLP leagues: teams that list my email (as captain or player) ──
  // Tolerates the MLP tables not existing yet.
  const mlpTeams = await db.select({ team: mlpTeamsTable, event: mlpEventsTable, club: clubsTable })
    .from(mlpTeamsTable)
    .innerJoin(mlpEventsTable, eq(mlpTeamsTable.eventId, mlpEventsTable.id))
    .innerJoin(clubsTable, eq(mlpEventsTable.clubId, clubsTable.id))
    .where(and(
      eq(mlpEventsTable.isActive, true), eq(clubsTable.status, "approved"),
      sql`(${mlpTeamsTable.captainEmail} = ${email} or ${mlpTeamsTable.players} @> ${JSON.stringify([{ email }])}::jsonb)`,
    ))
    .catch(() => []);
  const mlp = await Promise.all(mlpTeams.map(async ({ team, event, club }) => {
    const ties = await db.select().from(mlpTiesTable)
      .where(and(eq(mlpTiesTable.eventId, event.id), or(eq(mlpTiesTable.teamAId, team.id), eq(mlpTiesTable.teamBId, team.id))));
    const order = (t: typeof ties[number]) => (t.stage === "regular" ? t.round : 1000 + t.round);
    const next = ties.filter((t) => !t.winnerId).sort((a, b) => order(a) - order(b))[0];
    let opponent: string | null = null;
    if (next) {
      const otherId = next.teamAId === team.id ? next.teamBId : next.teamAId;
      const [o] = await db.select({ name: mlpTeamsTable.name }).from(mlpTeamsTable).where(eq(mlpTeamsTable.id, otherId)).limit(1);
      opponent = o?.name ?? null;
    }
    const regular = ties.filter((t) => t.stage === "regular" && t.winnerId);
    return {
      id: event.id, name: event.name, club: { name: club.name, slug: club.slug },
      teamName: team.name, isCaptain: team.captainEmail === email,
      startTime: event.startTime, location: event.location, firstDate: event.firstDate,
      scheduled: ties.length > 0, waitlisted: team.waitlisted, withdrawn: !!team.withdrawnAt,
      won: regular.filter((t) => t.winnerId === team.id).length, lost: regular.filter((t) => t.winnerId !== team.id).length,
      next: next ? { opponent, date: next.date, stage: next.stage, week: next.round } : null,
    };
  }));

  res.json({ challenge, weekly, mlp });
});

export default router;
