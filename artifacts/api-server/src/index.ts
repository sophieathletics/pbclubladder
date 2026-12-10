import app from "./app";
import { logger } from "./lib/logger";
import { pool } from "@workspace/db";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// Additive schema steps that are safe to repeat. They only run if the MLP tables already exist.
async function ensureSchema(): Promise<void> {
  try {
    await pool.query(`ALTER TABLE IF EXISTS mlp_events ADD COLUMN IF NOT EXISTS skip_dates jsonb NOT NULL DEFAULT '[]'::jsonb`);
    await pool.query(`ALTER TABLE IF EXISTS mlp_events ADD COLUMN IF NOT EXISTS signup_open boolean NOT NULL DEFAULT false`);
    await pool.query(`ALTER TABLE IF EXISTS mlp_teams ADD COLUMN IF NOT EXISTS withdrawn_at timestamptz`);
    await pool.query(`ALTER TABLE IF EXISTS mlp_ties ADD COLUMN IF NOT EXISTS forfeit_by uuid`);
    await pool.query(`ALTER TABLE IF EXISTS mlp_teams ADD COLUMN IF NOT EXISTS paid boolean NOT NULL DEFAULT false`);
    await pool.query(`ALTER TABLE IF EXISTS mlp_teams ADD COLUMN IF NOT EXISTS waitlisted boolean NOT NULL DEFAULT false`);
  } catch (err) {
    logger.error({ err }, "Schema check failed");
  }
}
await ensureSchema();

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");

  // Keep-alive: ping every 10 minutes to prevent Railway cold starts
  setInterval(() => {
    fetch(`http://localhost:${port}/api/health`).catch(() => {});
  }, 10 * 60 * 1000);
});
