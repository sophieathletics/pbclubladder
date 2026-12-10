import { Router, type IRouter } from "express";
import { db, laddersTable, seasonsTable, teamsTable, challengesTable, inactivityDropsTable, teamInvitationsTable, clubsTable, playersTable, ladderStandingsTable } from "@workspace/db";
import { eq, and, or, asc, sql, inArray, isNull } from "drizzle-orm";
import { validateLadderGenderRule } from "./invitations";
import { requireAuth, isClubAdmin } from "../lib/auth";

const router: IRouter = Router();

export async function enrichLadder(ladder: any) {
  const [activeSeason] = await db.select().from(seasonsTable)
    .where(and(eq(seasonsTable.ladderId, ladder.id), eq(seasonsTable.isActive, true)))
    .limit(1);

  let teamCount = 0;
  if (activeSeason) {
    const [c] = await db.select({ count: sql<number>`count(*)::int` })
      .from(teamsTable)
      .where(eq(teamsTable.seasonId, activeSeason.id));
    teamCount = c?.count ?? 0;
  }

  return { ...ladder, activeSeason: activeSeason ?? null, teamCount };
}

router.get("/ladders", async (req, res): Promise<void> => {
  const activeOnly = req.query.active_only === "true";
  let ladders = await db.select().from(laddersTable).orderBy(asc(laddersTable.sortOrder), asc(laddersTable.createdAt));
  if (activeOnly) ladders = ladders.filter(l => l.isActive);
  const enriched = await Promise.all(ladders.map(enrichLadder));
  res.json(enriched);
});

router.get("/ladders/:id", async (req, res): Promise<void> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const [ladder] = await db.select().from(laddersTable).where(eq(laddersTable.id, id)).limit(1);
  if (!ladder) {
    res.status(404).json({ error: "Ladder not found" });
    return;
  }
  res.json(await enrichLadder(ladder));
});

const ALLOWED_CATEGORIES = ["men", "women", "mixed", "coed"] as const;

function validateFee(v: any): { ok: boolean; value?: number | null; error?: string } {
  if (v === undefined || v === null || v === "") return { ok: true, value: null };
  const n = typeof v === "number" ? v : parseInt(String(v), 10);
  if (!Number.isFinite(n) || n < 0 || n > 100000000) {
    return { ok: false, error: "entryFeeCents must be a non-negative integer (cents)" };
  }
  return { ok: true, value: n };
}

router.post("/ladders", requireAuth, async (req, res): Promise<void> => {
  const player = (req as any).player;
  const clubId: string | null = typeof req.body.clubId === "string" && req.body.clubId ? req.body.clubId : null;
  if (clubId) {
    const [club] = await db.select({ id: clubsTable.id }).from(clubsTable).where(eq(clubsTable.id, clubId)).limit(1);
    if (!club) { res.status(400).json({ error: "Club not found" }); return; }
  }
  if (!(await isClubAdmin(player, clubId))) {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  const { name, description, sortOrder, category, location, address, city, state, level, entryFeeCents, startDate, endDate, signupDeadline } = req.body;
  if (!name) {
    res.status(400).json({ error: "name is required" });
    return;
  }
  const cityTrim = typeof city === "string" ? city.trim() : "";
  const stateTrim = typeof state === "string" ? state.trim().toUpperCase() : "";
  if (!cityTrim) {
    res.status(400).json({ error: "city is required" });
    return;
  }
  if (!/^[A-Z]{2}$/.test(stateTrim)) {
    res.status(400).json({ error: "state is required (2-letter code)" });
    return;
  }
  const cat = category ?? "coed";
  if (!ALLOWED_CATEGORIES.includes(cat)) {
    res.status(400).json({ error: "category must be one of: men, women, mixed, coed" });
    return;
  }
  const fee = validateFee(entryFeeCents);
  if (!fee.ok) { res.status(400).json({ error: fee.error }); return; }
  const [ladder] = await db.insert(laddersTable).values({
    clubId,
    name,
    description: description ?? null,
    category: cat,
    location: location?.trim() || null,
    address: address?.trim() || null,
    city: cityTrim,
    state: stateTrim,
    level: level?.trim() || null,
    entryFeeCents: fee.value ?? null,
    isActive: true,
    sortOrder: sortOrder ?? "0",
  }).returning();

  // Auto-create and activate a season if dates are provided
  if (startDate && endDate) {
    await db.insert(seasonsTable).values({
      ladderId: ladder.id,
      name,
      startDate,
      endDate,
      signupDeadline: signupDeadline || null,
      isActive: true,
    });
  }

  res.status(201).json(await enrichLadder(ladder));
});

router.patch("/ladders/:id", requireAuth, async (req, res): Promise<void> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const [existing] = await db.select().from(laddersTable).where(eq(laddersTable.id, id)).limit(1);
  if (!existing) { res.status(404).json({ error: "Ladder not found" }); return; }
  if (!(await isClubAdmin((req as any).player, existing.clubId))) {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  const { name, description, isActive, sortOrder, category, location, address, city, state, level, entryFeeCents } = req.body;
  const updates: any = {};
  if (name !== undefined) updates.name = name;
  if (description !== undefined) updates.description = description;
  if (isActive !== undefined) updates.isActive = isActive;
  if (sortOrder !== undefined) updates.sortOrder = sortOrder;
  if (location !== undefined) updates.location = (typeof location === "string" && location.trim()) ? location.trim() : null;
  if (address !== undefined) updates.address = (typeof address === "string" && address.trim()) ? address.trim() : null;
  if (city !== undefined) {
    const c = typeof city === "string" ? city.trim() : "";
    if (!c) { res.status(400).json({ error: "city cannot be empty" }); return; }
    updates.city = c;
  }
  if (state !== undefined) {
    const s = typeof state === "string" ? state.trim().toUpperCase() : "";
    if (!/^[A-Z]{2}$/.test(s)) { res.status(400).json({ error: "state must be a 2-letter code" }); return; }
    updates.state = s;
  }
  if (level !== undefined) updates.level = (typeof level === "string" && level.trim()) ? level.trim() : null;
  if (entryFeeCents !== undefined) {
    const fee = validateFee(entryFeeCents);
    if (!fee.ok) { res.status(400).json({ error: fee.error }); return; }
    updates.entryFeeCents = fee.value;
  }
  if (category !== undefined) {
    if (!ALLOWED_CATEGORIES.includes(category)) {
      res.status(400).json({ error: "category must be one of: men, women, mixed, coed" });
      return;
    }
    updates.category = category;
  }
  const [ladder] = await db.update(laddersTable).set(updates).where(eq(laddersTable.id, id)).returning();
  if (!ladder) {
    res.status(404).json({ error: "Ladder not found" });
    return;
  }

  // If season dates were provided, update the active season (or create one if none exists)
  const { startDate, endDate, signupDeadline } = req.body;
  if (startDate || endDate || signupDeadline !== undefined) {
    const [activeSeason] = await db.select().from(seasonsTable)
      .where(and(eq(seasonsTable.ladderId, id), eq(seasonsTable.isActive, true)))
      .limit(1);
    if (activeSeason) {
      await db.update(seasonsTable).set({
        name: startDate || endDate ? ladder.name : activeSeason.name,
        startDate: startDate ?? activeSeason.startDate,
        endDate: endDate ?? activeSeason.endDate,
        signupDeadline: signupDeadline !== undefined ? (signupDeadline || null) : activeSeason.signupDeadline,
      }).where(eq(seasonsTable.id, activeSeason.id));
    } else if (startDate && endDate) {
      // No active season yet — create and activate one
      await db.insert(seasonsTable).values({
        ladderId: id,
        name: ladder.name,
        startDate,
        endDate,
        signupDeadline: signupDeadline || null,
        isActive: true,
      });
    }
  }

  res.json(await enrichLadder(ladder));
});

router.delete("/ladders/:id", requireAuth, async (req, res): Promise<void> => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const [ladder] = await db.select().from(laddersTable).where(eq(laddersTable.id, id)).limit(1);
  if (!ladder) {
    res.status(404).json({ error: "Ladder not found" });
    return;
  }
  const player = (req as any).player;
  if (!(await isClubAdmin(player, ladder.clubId))) {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  // Get all seasons for this ladder so we can clean up child records that lack cascade
  const seasons = await db.select({ id: seasonsTable.id }).from(seasonsTable).where(eq(seasonsTable.ladderId, id));
  if (player.role !== "admin" && seasons.length > 0) {
    const [teamCount] = await db.select({ count: sql<number>`count(*)::int` })
      .from(teamsTable).where(inArray(teamsTable.seasonId, seasons.map(s => s.id)));
    if ((teamCount?.count ?? 0) > 0) {
      res.status(409).json({ error: "This ladder has teams. Set it to inactive instead, or contact support to delete it." });
      return;
    }
  }
  if (seasons.length > 0) {
    const seasonIds = seasons.map(s => s.id);
    await db.delete(challengesTable).where(inArray(challengesTable.seasonId, seasonIds));
    await db.delete(inactivityDropsTable).where(inArray(inactivityDropsTable.seasonId, seasonIds));
    await db.delete(teamInvitationsTable).where(inArray(teamInvitationsTable.seasonId, seasonIds));
  }
  // Cascade handles seasons → teams, standings
  await db.delete(laddersTable).where(eq(laddersTable.id, id));
  res.json({ success: true });
});

// ── Club admin: add a team directly (both players must already have an account) ──

router.post("/ladders/:id/teams", requireAuth, async (req, res): Promise<void> => {
  const ladderId = String(req.params.id);
  const [ladder] = await db.select().from(laddersTable).where(eq(laddersTable.id, ladderId)).limit(1);
  if (!ladder) { res.status(404).json({ error: "Ladder not found" }); return; }
  if (!ladder.clubId || !(await isClubAdmin((req as any).player, ladder.clubId))) {
    res.status(403).json({ error: "Not an admin of this club" });
    return;
  }
  const [season] = await db.select().from(seasonsTable)
    .where(and(eq(seasonsTable.ladderId, ladder.id), eq(seasonsTable.isActive, true))).limit(1);
  if (!season) { res.status(400).json({ error: "This ladder has no active dates yet. Set its dates first." }); return; }

  const teamName = typeof req.body.teamName === "string" ? req.body.teamName.trim() : "";
  const emails = [req.body.player1Email, req.body.player2Email].map((e) => (typeof e === "string" ? e.trim().toLowerCase() : ""));
  if (!teamName) { res.status(400).json({ error: "Team name is required" }); return; }
  if (!emails[0] || !emails[1]) { res.status(400).json({ error: "Enter the email of both players" }); return; }
  if (emails[0] === emails[1]) { res.status(400).json({ error: "The two players must be different people" }); return; }

  const players = [];
  for (const email of emails) {
    const [p] = await db.select().from(playersTable).where(sql`lower(${playersTable.email}) = ${email}`).limit(1);
    if (!p) { res.status(404).json({ error: `No account uses ${email} yet. Ask them to register on the site first.` }); return; }
    const [taken] = await db.select({ id: teamsTable.id }).from(teamsTable).where(and(
      eq(teamsTable.seasonId, season.id), isNull(teamsTable.withdrawnAt),
      or(eq(teamsTable.player1Id, p.id), eq(teamsTable.player2Id, p.id)),
    )).limit(1);
    if (taken) { res.status(409).json({ error: `${p.fullName} is already on a team in this ladder.` }); return; }
    players.push(p);
  }
  const violation = validateLadderGenderRule(ladder.category, players[0].sex, players[1].sex);
  if (violation) { res.status(400).json({ error: violation.replace(" — ", ": ") }); return; }

  try {
    const team = await db.transaction(async (tx) => {
      // Entry fees for teams the club adds itself are handled by the club, outside the site.
      const [created] = await tx.insert(teamsTable).values({
        seasonId: season.id, player1Id: players[0].id, player2Id: players[1].id,
        teamName, status: "active", paymentStatus: "not_required",
      }).returning();
      const [last] = await tx.select({ max: sql<number>`coalesce(max(${ladderStandingsTable.position}), 0)::int` })
        .from(ladderStandingsTable).where(eq(ladderStandingsTable.seasonId, season.id));
      await tx.insert(ladderStandingsTable).values({ seasonId: season.id, teamId: created.id, position: (last?.max ?? 0) + 1, wins: 0, losses: 0 });
      return created;
    });
    res.status(201).json(team);
  } catch {
    res.status(409).json({ error: "Could not add the team. One of the players may have been on this ladder before; ask them to sign up themselves." });
  }
});

export default router;
