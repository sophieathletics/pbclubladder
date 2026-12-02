/**
 * One-time script: wipe all test data, keeping only the admin account.
 *
 * Usage:
 *   DATABASE_URL="<neon-connection-string>" npx tsx scripts/wipe-test-data.ts
 *
 * What it does:
 *   - Deletes every table's rows in dependency order (FK-safe)
 *   - Keeps the player row for sophie@sophieathletics.com (admin)
 */
import pg from "pg";

const { Client } = pg;

const KEEP_EMAIL = "sophie@sophieathletics.com";

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error("DATABASE_URL is required");
    process.exit(1);
  }

  const client = new Client({ connectionString });
  await client.connect();
  console.log("Connected to database");

  // Look up the admin player id so we can preserve their row
  const { rows: adminRows } = await client.query(
    `SELECT id FROM players WHERE email = $1 LIMIT 1`,
    [KEEP_EMAIL]
  );
  if (adminRows.length === 0) {
    console.error(`Admin account ${KEEP_EMAIL} not found — aborting`);
    await client.end();
    process.exit(1);
  }
  const adminId: string = adminRows[0].id;
  console.log(`Admin id: ${adminId} — will be preserved`);

  // Delete in FK-safe order (children before parents)
  const steps: Array<{ table: string; condition?: string }> = [
    { table: "match_attendance" },
    { table: "match_scores" },
    { table: "match_results" },
    { table: "inactivity_drops" },
    { table: "availability" },
    { table: "notifications" },
    { table: "password_reset_tokens" },
    { table: "matches" },
    { table: "challenges" },
    { table: "ladder_standings" },
    { table: "team_invitations" },
    { table: "teams" },
    { table: "seasons" },
    { table: "ladders" },
    // Players last — keep the admin
    { table: "players", condition: `WHERE id != '${adminId}'` },
  ];

  for (const { table, condition } of steps) {
    const sql = `DELETE FROM ${table} ${condition ?? ""}`.trim();
    const result = await client.query(sql);
    console.log(`  ${table}: deleted ${result.rowCount} rows`);
  }

  // Reset admin role to admin just in case
  await client.query(`UPDATE players SET role = 'admin' WHERE id = $1`, [adminId]);
  console.log(`\nAdmin account ${KEEP_EMAIL} preserved with role=admin`);
  console.log("Done!");
  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
