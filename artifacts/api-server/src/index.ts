import app from "./app";
import { logger } from "./lib/logger";
import { pool } from "@workspace/db";
import { syncClubMembers } from "./lib/clubMembers";
import { loadRevokedTokens } from "./lib/auth";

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
    await pool.query(`ALTER TABLE IF EXISTS session_ladders ADD COLUMN IF NOT EXISTS max_players integer`);
    await pool.query(`ALTER TABLE IF EXISTS clubs ADD COLUMN IF NOT EXISTS address text`);
    await pool.query(`ALTER TABLE IF EXISTS clubs ADD COLUMN IF NOT EXISTS zip text`);
    await pool.query(`ALTER TABLE IF EXISTS mlp_events ADD COLUMN IF NOT EXISTS schedule_notified_at timestamptz`);
    await pool.query(`ALTER TABLE IF EXISTS players ADD COLUMN IF NOT EXISTS sessions_valid_from timestamptz`);
    await pool.query(`ALTER TABLE IF EXISTS mlp_events ADD COLUMN IF NOT EXISTS playoff_seeds jsonb`);
    await pool.query(`CREATE TABLE IF NOT EXISTS revoked_tokens (signature text PRIMARY KEY, expires_at timestamptz NOT NULL)`);
    await pool.query(`CREATE TABLE IF NOT EXISTS mlp_lineups (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tie_id uuid NOT NULL REFERENCES mlp_ties(id) ON DELETE CASCADE, team_id uuid NOT NULL REFERENCES mlp_teams(id) ON DELETE CASCADE, lineup jsonb NOT NULL, submitted_by text, updated_at timestamptz NOT NULL DEFAULT now(), CONSTRAINT mlp_lineups_tie_team UNIQUE (tie_id, team_id))`);
    await pool.query(`CREATE TABLE IF NOT EXISTS club_logos (club_id uuid PRIMARY KEY REFERENCES clubs(id) ON DELETE CASCADE, mime text NOT NULL, data text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`);
    await pool.query(`ALTER TABLE IF EXISTS session_ladder_entries ADD COLUMN IF NOT EXISTS waitlisted boolean NOT NULL DEFAULT false`);
    // Players looking for a team. Only created once the MLP tables themselves exist.
    const { rows } = await pool.query(`SELECT to_regclass('public.mlp_teams') IS NOT NULL AS ready`);
    if (rows[0]?.ready) {
      await pool.query(`CREATE TABLE IF NOT EXISTS mlp_free_agents (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        event_id uuid NOT NULL REFERENCES mlp_events(id) ON DELETE CASCADE,
        player_id uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        gender text NOT NULL, level text NOT NULL, note text,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT mlp_free_agents_event_player UNIQUE (event_id, player_id))`);
      await pool.query(`CREATE TABLE IF NOT EXISTS mlp_team_invites (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        free_agent_id uuid NOT NULL REFERENCES mlp_free_agents(id) ON DELETE CASCADE,
        team_id uuid NOT NULL REFERENCES mlp_teams(id) ON DELETE CASCADE,
        status text NOT NULL DEFAULT 'pending',
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT mlp_team_invites_agent_team UNIQUE (free_agent_id, team_id))`);
    }
  } catch (err) {
    logger.error({ err }, "Schema check failed");
  }
}
await ensureSchema();
// Existing event participants become club members (add-only).
syncClubMembers().catch(() => {});
loadRevokedTokens().catch(() => {});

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
