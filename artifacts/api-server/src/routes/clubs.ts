import { Router, type IRouter } from "express";
import express from "express";
import { db, clubsTable, clubMembersTable, laddersTable, seasonsTable, teamsTable, playersTable } from "@workspace/db";
import { eq, and, asc, sql } from "drizzle-orm";
import { requireAuth, requireAdmin } from "../lib/auth";
import { sendClubApplicationReceivedEmail, sendClubApprovedEmail, sendClubRejectedEmail } from "../lib/email";

const router: IRouter = Router();

function publicClub(club: typeof clubsTable.$inferSelect) {
  const { contactEmail, contactName, stripeCustomerId, stripeSubscriptionId, ...rest } = club;
  return rest;
}

// ── Public: browse approved clubs ─────────────────────────────────────────────

router.get("/clubs", async (req, res): Promise<void> => {
  const clubs = await db.select().from(clubsTable)
    .where(eq(clubsTable.status, "approved"))
    .orderBy(asc(clubsTable.name));

  // Enrich with ladder + member count
  const enriched = await Promise.all(clubs.map(async (club) => {
    const [ladderCount] = await db.select({ count: sql<number>`count(*)::int` })
      .from(laddersTable)
      .where(and(eq(laddersTable.clubId, club.id), eq(laddersTable.isActive, true)));
    const [memberCount] = await db.select({ count: sql<number>`count(*)::int` })
      .from(clubMembersTable)
      .where(eq(clubMembersTable.clubId, club.id));
    return { ...publicClub(club), ladderCount: ladderCount?.count ?? 0, memberCount: memberCount?.count ?? 0 };
  }));

  res.json(enriched);
});

// ── Public: get one club by slug ──────────────────────────────────────────────

router.get("/clubs/:slug", async (req, res): Promise<void> => {
  const { slug } = req.params;
  const [club] = await db.select().from(clubsTable)
    .where(and(eq(clubsTable.slug, slug), eq(clubsTable.status, "approved")))
    .limit(1);

  if (!club) { res.status(404).json({ error: "Club not found" }); return; }

  // Active ladders for this club
  const ladders = await db.select().from(laddersTable)
    .where(and(eq(laddersTable.clubId, club.id), eq(laddersTable.isActive, true)))
    .orderBy(asc(laddersTable.name));

  const enrichedLadders = await Promise.all(ladders.map(async (ladder) => {
    const [activeSeason] = await db.select().from(seasonsTable)
      .where(and(eq(seasonsTable.ladderId, ladder.id), eq(seasonsTable.isActive, true)))
      .limit(1);
    let teamCount = 0;
    if (activeSeason) {
      const [c] = await db.select({ count: sql<number>`count(*)::int` })
        .from(teamsTable).where(eq(teamsTable.seasonId, activeSeason.id));
      teamCount = c?.count ?? 0;
    }
    return { ...ladder, activeSeason: activeSeason ?? null, teamCount };
  }));

  const [memberCount] = await db.select({ count: sql<number>`count(*)::int` })
    .from(clubMembersTable).where(eq(clubMembersTable.clubId, club.id));

  res.json({ ...publicClub(club), ladders: enrichedLadders, memberCount: memberCount?.count ?? 0 });
});

// ── Public: apply to create a club ───────────────────────────────────────────

router.post("/clubs/apply", express.json(), async (req, res): Promise<void> => {
  const { name, slug, city, state, description, contactName, contactEmail } = req.body;

  if (!name || !slug || !contactName || !contactEmail) {
    res.status(400).json({ error: "name, slug, contactName and contactEmail are required" });
    return;
  }

  const slugClean = slug.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  const existing = await db.select({ id: clubsTable.id }).from(clubsTable).where(eq(clubsTable.slug, slugClean)).limit(1);
  if (existing.length > 0) {
    res.status(409).json({ error: "That club URL is already taken. Please choose another." });
    return;
  }

  const [club] = await db.insert(clubsTable).values({
    name, slug: slugClean, city: city ?? null, state: state ?? null,
    description: description ?? null, contactName, contactEmail,
    status: "pending",
  }).returning();

  try { sendClubApplicationReceivedEmail(club); } catch (e) { /* non-fatal */ }

  res.status(201).json({ success: true, slug: club.slug });
});

// ── Auth: join a club ─────────────────────────────────────────────────────────

router.post("/clubs/:slug/join", requireAuth, async (req, res): Promise<void> => {
  const player = (req as any).player;
  const { slug } = req.params;

  const [club] = await db.select().from(clubsTable)
    .where(and(eq(clubsTable.slug, slug), eq(clubsTable.status, "approved"))).limit(1);
  if (!club) { res.status(404).json({ error: "Club not found" }); return; }

  const existing = await db.select().from(clubMembersTable)
    .where(and(eq(clubMembersTable.clubId, club.id), eq(clubMembersTable.playerId, player.id))).limit(1);
  if (existing.length > 0) { res.status(409).json({ error: "Already a member" }); return; }

  await db.insert(clubMembersTable).values({ clubId: club.id, playerId: player.id, role: "member" });
  res.json({ success: true });
});

// ── Auth: get clubs I belong to ───────────────────────────────────────────────

router.get("/my-clubs", requireAuth, async (req, res): Promise<void> => {
  const player = (req as any).player;
  const memberships = await db.select({ club: clubsTable, role: clubMembersTable.role })
    .from(clubMembersTable)
    .innerJoin(clubsTable, eq(clubMembersTable.clubId, clubsTable.id))
    .where(eq(clubMembersTable.playerId, player.id));
  res.json(memberships.map((m) => ({ club: publicClub(m.club), role: m.role })));
});

// ── Platform admin: list all clubs (any status) ───────────────────────────────

router.get("/admin/clubs", requireAdmin, async (_req, res): Promise<void> => {
  const clubs = await db.select().from(clubsTable).orderBy(asc(clubsTable.createdAt));
  const enriched = await Promise.all(clubs.map(async (club) => {
    const [memberCount] = await db.select({ count: sql<number>`count(*)::int` })
      .from(clubMembersTable).where(eq(clubMembersTable.clubId, club.id));
    const [ladderCount] = await db.select({ count: sql<number>`count(*)::int` })
      .from(laddersTable).where(eq(laddersTable.clubId, club.id));
    return { ...club, memberCount: memberCount?.count ?? 0, ladderCount: ladderCount?.count ?? 0 };
  }));
  res.json(enriched);
});

// ── Platform admin: approve a club ───────────────────────────────────────────

router.post("/admin/clubs/:id/approve", requireAdmin, express.json(), async (req, res): Promise<void> => {
  const { id } = req.params;
  const [club] = await db.update(clubsTable)
    .set({ status: "approved", approvedAt: new Date() })
    .where(eq(clubsTable.id, id))
    .returning();
  if (!club) { res.status(404).json({ error: "Club not found" }); return; }

  // Create a player account for the club admin if they don't have one yet
  let adminPlayer = await db.select().from(playersTable)
    .where(eq(playersTable.email, club.contactEmail.toLowerCase())).limit(1).then(r => r[0]);

  if (!adminPlayer) {
    const { randomBytes, createHmac } = await import("crypto");
    const tempPassword = randomBytes(12).toString("hex");
    const salt = randomBytes(16).toString("hex");
    const hash = createHmac("sha256", salt).update(tempPassword).digest("hex");
    const passwordHash = `${salt}:${hash}`;
    [adminPlayer] = await db.insert(playersTable).values({
      fullName: club.contactName,
      firstName: club.contactName.split(" ")[0] ?? club.contactName,
      lastName: club.contactName.split(" ").slice(1).join(" ") || null,
      email: club.contactEmail.toLowerCase(),
      passwordHash,
      role: "club_admin",
      isActive: true,
      emailVerified: false,
      emailVerificationToken: randomBytes(32).toString("hex"),
    }).returning();
    try { sendClubApprovedEmail(club, tempPassword); } catch (e) { /* non-fatal */ }
  } else {
    try { sendClubApprovedEmail(club, null); } catch (e) { /* non-fatal */ }
  }

  // Add them as club admin member
  const existing = await db.select().from(clubMembersTable)
    .where(and(eq(clubMembersTable.clubId, club.id), eq(clubMembersTable.playerId, adminPlayer.id))).limit(1);
  if (existing.length === 0) {
    await db.insert(clubMembersTable).values({ clubId: club.id, playerId: adminPlayer.id, role: "admin" });
  } else {
    await db.update(clubMembersTable).set({ role: "admin" })
      .where(and(eq(clubMembersTable.clubId, club.id), eq(clubMembersTable.playerId, adminPlayer.id)));
  }

  res.json({ success: true, club });
});

// ── Platform admin: reject a club ────────────────────────────────────────────

router.post("/admin/clubs/:id/reject", requireAdmin, express.json(), async (req, res): Promise<void> => {
  const { id } = req.params;
  const [club] = await db.update(clubsTable)
    .set({ status: "rejected" })
    .where(eq(clubsTable.id, id))
    .returning();
  if (!club) { res.status(404).json({ error: "Club not found" }); return; }

  try { sendClubRejectedEmail(club); } catch (e) { /* non-fatal */ }
  res.json({ success: true });
});

// ── Platform admin: suspend / reactivate a club ──────────────────────────────

router.post("/admin/clubs/:id/suspend", requireAdmin, async (req, res): Promise<void> => {
  const [club] = await db.update(clubsTable)
    .set({ status: "suspended" })
    .where(and(eq(clubsTable.id, req.params.id), eq(clubsTable.status, "approved")))
    .returning();
  if (!club) { res.status(404).json({ error: "Approved club not found" }); return; }
  res.json({ success: true });
});

router.post("/admin/clubs/:id/reactivate", requireAdmin, async (req, res): Promise<void> => {
  const [club] = await db.update(clubsTable)
    .set({ status: "approved" })
    .where(and(eq(clubsTable.id, req.params.id), eq(clubsTable.status, "suspended")))
    .returning();
  if (!club) { res.status(404).json({ error: "Suspended club not found" }); return; }
  res.json({ success: true });
});

// ── Platform admin: delete a club (only once it has no ladders) ──────────────

router.delete("/admin/clubs/:id", requireAdmin, async (req, res): Promise<void> => {
  const { id } = req.params;
  const [ladderCount] = await db.select({ count: sql<number>`count(*)::int` })
    .from(laddersTable).where(eq(laddersTable.clubId, id));
  if ((ladderCount?.count ?? 0) > 0) {
    res.status(409).json({ error: "This club still has ladders. Delete or move them first." });
    return;
  }
  const [club] = await db.delete(clubsTable).where(eq(clubsTable.id, id)).returning();
  if (!club) { res.status(404).json({ error: "Club not found" }); return; }
  res.json({ success: true });
});

// ── Club admin: update their own club ────────────────────────────────────────

router.patch("/club/me", requireAuth, express.json(), async (req, res): Promise<void> => {
  const player = (req as any).player;

  const [membership] = await db.select({ clubId: clubMembersTable.clubId })
    .from(clubMembersTable)
    .where(and(eq(clubMembersTable.playerId, player.id), eq(clubMembersTable.role, "admin")))
    .limit(1);
  if (!membership) { res.status(403).json({ error: "Not a club admin" }); return; }

  const { name, description, city, state, logoUrl } = req.body;
  const [updated] = await db.update(clubsTable)
    .set({ name, description, city, state, logoUrl })
    .where(eq(clubsTable.id, membership.clubId))
    .returning();

  res.json(updated);
});

export default router;
