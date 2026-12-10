import { Router, type IRouter } from "express";
import express from "express";
import { db, clubLogosTable, clubsTable, clubMembersTable, laddersTable, seasonsTable, teamsTable, playersTable, sessionLaddersTable, mlpEventsTable } from "@workspace/db";
import { eq, and, asc, sql, inArray } from "drizzle-orm";
import { requireAuth, requireAdmin, isClubAdmin } from "../lib/auth";
import { enrichLadder } from "./ladders";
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
    const [weeklyCount] = await db.select({ count: sql<number>`count(*)::int` })
      .from(sessionLaddersTable)
      .where(and(eq(sessionLaddersTable.clubId, club.id), eq(sessionLaddersTable.isActive, true)));
    // Tolerates the MLP tables not existing yet, so the clubs list never breaks on a fresh database.
    const [mlpCount] = await db.select({ count: sql<number>`count(*)::int` })
      .from(mlpEventsTable)
      .where(and(eq(mlpEventsTable.clubId, club.id), eq(mlpEventsTable.isActive, true)))
      .catch(() => [{ count: 0 }]);
    const ladders = ladderCount?.count ?? 0;
    const eventCount = ladders + (weeklyCount?.count ?? 0) + (mlpCount?.count ?? 0);
    return { ...publicClub(club), ladderCount: ladders, eventCount, memberCount: memberCount?.count ?? 0 };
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

// ── Platform admin: create a club directly (approved at once, no admin attached) ──

router.post("/admin/clubs", requireAdmin, express.json(), async (req, res): Promise<void> => {
  const me = (req as any).player;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const name = str(req.body.name);
  if (!name) { res.status(400).json({ error: "Club name is required" }); return; }
  const slugClean = (str(req.body.slug) ?? name).toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  if (!slugClean) { res.status(400).json({ error: "Club URL is required" }); return; }
  const existing = await db.select({ id: clubsTable.id }).from(clubsTable).where(eq(clubsTable.slug, slugClean)).limit(1);
  if (existing.length > 0) { res.status(409).json({ error: "That club URL is already taken. Please choose another." }); return; }
  const [club] = await db.insert(clubsTable).values({
    name, slug: slugClean, city: str(req.body.city), state: str(req.body.state), description: str(req.body.description),
    contactName: me.fullName, contactEmail: me.email, status: "approved", approvedAt: new Date(),
  }).returning();
  res.status(201).json(club);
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
  const [other] = (await db.execute(sql`select (select count(*) from mlp_events where club_id = ${id})::int as leagues, (select count(*) from session_ladders where club_id = ${id})::int as weekly`)).rows as any[];
  if ((other?.leagues ?? 0) > 0 || (other?.weekly ?? 0) > 0) {
    res.status(409).json({ error: `This club still has ${other.leagues} MLP league(s) and ${other.weekly} weekly ladder(s). Delete them first.` });
    return;
  }
  const [club] = await db.delete(clubsTable).where(eq(clubsTable.id, id)).returning();
  if (!club) { res.status(404).json({ error: "Club not found" }); return; }
  res.json({ success: true });
});

// ── Club admin: manage their own club ────────────────────────────────────────

async function loadManagedClub(req: any, res: any) {
  const [club] = await db.select().from(clubsTable).where(eq(clubsTable.slug, req.params.slug)).limit(1);
  if (!club) { res.status(404).json({ error: "Club not found" }); return null; }
  if (!(await isClubAdmin(req.player, club.id))) { res.status(403).json({ error: "Not an admin of this club" }); return null; }
  return club;
}

// ── Club logo: uploaded PNG or JPG, stored in the database and served from here ──

const MAX_LOGO_BYTES = 400 * 1024;

router.get("/clubs/:slug/logo", async (req, res): Promise<void> => {
  const [row] = await db.select({ mime: clubLogosTable.mime, data: clubLogosTable.data }).from(clubLogosTable)
    .innerJoin(clubsTable, eq(clubLogosTable.clubId, clubsTable.id)).where(eq(clubsTable.slug, String(req.params.slug))).limit(1);
  if (!row) { res.status(404).end(); return; }
  res.setHeader("Content-Type", row.mime);
  // The link carries a version number that changes with every upload, so the image can be cached for good.
  // A link without the version number must always show the current logo.
  res.setHeader("Cache-Control", req.query.v ? "public, max-age=31536000, immutable" : "no-cache");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(Buffer.from(row.data, "base64"));
});

router.put("/clubs/:slug/logo", requireAuth, async (req, res): Promise<void> => {
  const club = await loadManagedClub(req, res);
  if (!club) return;
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(typeof req.body?.dataUrl === "string" ? req.body.dataUrl : "");
  if (!m) { res.status(400).json({ error: "The logo must be a PNG or JPG image" }); return; }
  const bytes = Buffer.from(m[2], "base64");
  const isPng = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if ((m[1] === "png" && !isPng) || (m[1] === "jpeg" && !isJpg)) { res.status(400).json({ error: "That file is not a valid PNG or JPG image" }); return; }
  if (bytes.length > MAX_LOGO_BYTES) { res.status(400).json({ error: "The logo is too large. Use an image under 400 KB." }); return; }
  const mime = `image/${m[1]}`;
  await db.insert(clubLogosTable).values({ clubId: club.id, mime, data: m[2] })
    .onConflictDoUpdate({ target: clubLogosTable.clubId, set: { mime, data: m[2], updatedAt: new Date() } });
  const logoUrl = `${req.protocol}://${req.get("host")}/api/clubs/${club.slug}/logo?v=${Date.now()}`;
  const [updated] = await db.update(clubsTable).set({ logoUrl }).where(eq(clubsTable.id, club.id)).returning();
  res.json(updated);
});

router.delete("/clubs/:slug/logo", requireAuth, async (req, res): Promise<void> => {
  const club = await loadManagedClub(req, res);
  if (!club) return;
  await db.delete(clubLogosTable).where(eq(clubLogosTable.clubId, club.id));
  const [updated] = await db.update(clubsTable).set({ logoUrl: null }).where(eq(clubsTable.id, club.id)).returning();
  res.json(updated);
});

router.get("/clubs/:slug/manage", requireAuth, async (req, res): Promise<void> => {
  const club = await loadManagedClub(req, res);
  if (!club) return;

  const ladders = await db.select().from(laddersTable)
    .where(eq(laddersTable.clubId, club.id)).orderBy(asc(laddersTable.name));
  const enrichedLadders = await Promise.all(ladders.map(enrichLadder));

  // The phone number is only passed on for members who agreed to share their contact details.
  const members = (await db.select({
    id: playersTable.id, fullName: playersTable.fullName, email: playersTable.email,
    phone: playersTable.phone, shareContact: playersTable.shareContact,
    role: clubMembersTable.role, joinedAt: clubMembersTable.joinedAt,
  }).from(clubMembersTable)
    .innerJoin(playersTable, eq(clubMembersTable.playerId, playersTable.id))
    .where(eq(clubMembersTable.clubId, club.id))
    .orderBy(asc(playersTable.fullName)))
    .map(({ shareContact, phone, ...m }) => ({ ...m, phone: shareContact ? phone : null }));

  const seasonToLadder = new Map<string, string>();
  for (const l of enrichedLadders) if (l.activeSeason) seasonToLadder.set(l.activeSeason.id, l.id);
  const seasonIds = Array.from(seasonToLadder.keys());
  const teamRows = seasonIds.length > 0
    ? await db.select().from(teamsTable).where(inArray(teamsTable.seasonId, seasonIds)).orderBy(asc(teamsTable.teamName))
    : [];
  const playerIds = Array.from(new Set(teamRows.flatMap(t => [t.player1Id, t.player2Id])));
  const teamPlayers = playerIds.length > 0
    ? await db.select({ id: playersTable.id, fullName: playersTable.fullName, email: playersTable.email })
        .from(playersTable).where(inArray(playersTable.id, playerIds))
    : [];
  const playerMap = new Map(teamPlayers.map(p => [p.id, p]));
  const teams = teamRows.map(t => ({
    id: t.id, ladderId: seasonToLadder.get(t.seasonId), teamName: t.teamName,
    status: t.status, paymentStatus: t.paymentStatus,
    player1: playerMap.get(t.player1Id) ?? null, player2: playerMap.get(t.player2Id) ?? null,
  }));

  res.json({ club, ladders: enrichedLadders, members, teams });
});

router.patch("/clubs/:slug/manage", requireAuth, express.json(), async (req, res): Promise<void> => {
  const club = await loadManagedClub(req, res);
  if (!club) return;

  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const { name, description, city, state, logoUrl, address, zip } = req.body;
  const updates: Partial<typeof clubsTable.$inferInsert> = {};
  if (name !== undefined) {
    if (!text(name)) { res.status(400).json({ error: "Club name cannot be empty" }); return; }
    updates.name = text(name)!;
  }
  if (description !== undefined) updates.description = text(description);
  if (city !== undefined) updates.city = text(city);
  if (state !== undefined) updates.state = text(state);
  if (address !== undefined) updates.address = text(address)?.slice(0, 200) ?? null;
  if (zip !== undefined) updates.zip = text(zip)?.slice(0, 20) ?? null;
  if (logoUrl !== undefined) {
    const url = text(logoUrl);
    if (url && !/^https:\/\//i.test(url)) { res.status(400).json({ error: "Logo must be an https:// link" }); return; }
    updates.logoUrl = url;
  }
  if (Object.keys(updates).length === 0) { res.json(club); return; }
  const [updated] = await db.update(clubsTable).set(updates).where(eq(clubsTable.id, club.id)).returning();
  res.json(updated);
});

// ── Club admin: manage who administers the club ──────────────────────────────

async function countClubAdmins(clubId: string): Promise<number> {
  const [c] = await db.select({ count: sql<number>`count(*)::int` }).from(clubMembersTable)
    .where(and(eq(clubMembersTable.clubId, clubId), eq(clubMembersTable.role, "admin")));
  return c?.count ?? 0;
}

// A club must keep at least one admin, unless the platform admin (who can always manage it) is the one acting.
async function wouldLeaveClubWithoutAdmin(req: any, clubId: string, playerId: string): Promise<boolean> {
  if (req.player.role === "admin") return false;
  const [m] = await db.select().from(clubMembersTable)
    .where(and(eq(clubMembersTable.clubId, clubId), eq(clubMembersTable.playerId, playerId))).limit(1);
  return m?.role === "admin" && (await countClubAdmins(clubId)) <= 1;
}

router.post("/clubs/:slug/admins", requireAuth, express.json(), async (req, res): Promise<void> => {
  const club = await loadManagedClub(req, res);
  if (!club) return;
  const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
  if (!email) { res.status(400).json({ error: "Enter the person's email address" }); return; }
  const [target] = await db.select({ id: playersTable.id, fullName: playersTable.fullName }).from(playersTable)
    .where(sql`lower(${playersTable.email}) = ${email}`).limit(1);
  if (!target) {
    res.status(404).json({ error: "No account uses that email yet. Ask them to register on the site first, then add them here." });
    return;
  }
  await db.insert(clubMembersTable).values({ clubId: club.id, playerId: target.id, role: "admin" })
    .onConflictDoUpdate({ target: [clubMembersTable.clubId, clubMembersTable.playerId], set: { role: "admin" } });
  res.json({ success: true, fullName: target.fullName });
});

router.delete("/clubs/:slug/admins/:playerId", requireAuth, async (req, res): Promise<void> => {
  const club = await loadManagedClub(req, res);
  if (!club) return;
  const playerId = String(req.params.playerId);
  if (await wouldLeaveClubWithoutAdmin(req, club.id, playerId)) {
    res.status(409).json({ error: "A club needs at least one admin. Add another admin first." });
    return;
  }
  await db.update(clubMembersTable).set({ role: "member" })
    .where(and(eq(clubMembersTable.clubId, club.id), eq(clubMembersTable.playerId, playerId)));
  res.json({ success: true });
});

router.delete("/clubs/:slug/members/:playerId", requireAuth, async (req, res): Promise<void> => {
  const club = await loadManagedClub(req, res);
  if (!club) return;
  const playerId = String(req.params.playerId);
  if (await wouldLeaveClubWithoutAdmin(req, club.id, playerId)) {
    res.status(409).json({ error: "A club needs at least one admin. Add another admin first." });
    return;
  }
  await db.delete(clubMembersTable)
    .where(and(eq(clubMembersTable.clubId, club.id), eq(clubMembersTable.playerId, playerId)));
  res.json({ success: true });
});

export default router;
