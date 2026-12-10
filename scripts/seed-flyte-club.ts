import { db, clubsTable, clubMembersTable, laddersTable, playersTable } from "../lib/db/src/index";
import { eq, isNull } from "drizzle-orm";

async function main() {
  // Create the Flyte club
  const [existing] = await db.select().from(clubsTable).where(eq(clubsTable.slug, "flyte")).limit(1);

  let club = existing;
  if (!club) {
    [club] = await db.insert(clubsTable).values({
      slug: "flyte",
      name: "Flyte Members-Only",
      description: "Competitive pickleball ladder for Flyte members.",
      contactName: "Sophie Stevens",
      contactEmail: "sophie@sophieathletics.com",
      status: "approved",
      approvedAt: new Date(),
    }).returning();
    console.log("✅ Created Flyte club:", club.id);
  } else {
    console.log("ℹ️  Flyte club already exists:", club.id);
  }

  // Link all ladders that have no clubId to Flyte
  const result = await db.update(laddersTable)
    .set({ clubId: club.id })
    .where(isNull(laddersTable.clubId))
    .returning({ id: laddersTable.id, name: laddersTable.name });

  console.log(`✅ Linked ${result.length} ladders to Flyte:`, result.map(l => l.name));

  // Add Sophie as club admin member
  const [sophie] = await db.select().from(playersTable)
    .where(eq(playersTable.email, "sophie@sophieathletics.com")).limit(1);

  if (sophie) {
    const [existingMember] = await db.select().from(clubMembersTable)
      .where(eq(clubMembersTable.clubId, club.id)).limit(1);
    if (!existingMember) {
      await db.insert(clubMembersTable).values({ clubId: club.id, playerId: sophie.id, role: "admin" });
      console.log("✅ Added Sophie as Flyte club admin");
    } else {
      console.log("ℹ️  Sophie already a member");
    }
  } else {
    console.log("⚠️  Sophie's player account not found — add manually after login");
  }

  console.log("\n🎉 Done! Visit /clubs/flyte to see the club page.");
  process.exit(0);
}

main().catch(err => { console.error(err); process.exit(1); });
