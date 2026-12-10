-- Safe to run more than once. Creates the three tables for MLP leagues.

CREATE TABLE IF NOT EXISTS mlp_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    club_id uuid NOT NULL CONSTRAINT mlp_events_club_id_clubs_id_fk REFERENCES clubs(id) ON DELETE CASCADE,
    name text NOT NULL,
    description text,
    location text,
    start_time text,
    format text NOT NULL DEFAULT 'league',
    game_points integer NOT NULL DEFAULT 15,
    first_date date,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mlp_teams (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid NOT NULL CONSTRAINT mlp_teams_event_id_mlp_events_id_fk REFERENCES mlp_events(id) ON DELETE CASCADE,
    name text NOT NULL,
    players jsonb NOT NULL DEFAULT '[]'::jsonb,
    captain_name text,
    captain_email text,
    created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mlp_ties (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid NOT NULL CONSTRAINT mlp_ties_event_id_mlp_events_id_fk REFERENCES mlp_events(id) ON DELETE CASCADE,
    stage text NOT NULL DEFAULT 'regular',
    round integer NOT NULL DEFAULT 1,
    date date,
    team_a_id uuid NOT NULL CONSTRAINT mlp_ties_team_a_id_mlp_teams_id_fk REFERENCES mlp_teams(id) ON DELETE CASCADE,
    team_b_id uuid NOT NULL CONSTRAINT mlp_ties_team_b_id_mlp_teams_id_fk REFERENCES mlp_teams(id) ON DELETE CASCADE,
    scores jsonb NOT NULL DEFAULT '{}'::jsonb,
    winner_id uuid,
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- Number of round-robin weeks and maximum number of teams (added after the first version).
ALTER TABLE mlp_events ADD COLUMN IF NOT EXISTS regular_weeks integer;
ALTER TABLE mlp_events ADD COLUMN IF NOT EXISTS max_teams integer;

-- No-play dates (the server also adds this column by itself when it starts).
ALTER TABLE mlp_events ADD COLUMN IF NOT EXISTS skip_dates jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Team sign-up on the site (the server also adds this column by itself when it starts).
ALTER TABLE mlp_events ADD COLUMN IF NOT EXISTS signup_open boolean NOT NULL DEFAULT false;

-- Team withdrawals and forfeits (the server also adds these columns by itself when it starts).
ALTER TABLE mlp_teams ADD COLUMN IF NOT EXISTS withdrawn_at timestamptz;
ALTER TABLE mlp_ties ADD COLUMN IF NOT EXISTS forfeit_by uuid;

-- Paid tick and waiting list (the server also adds these columns by itself when it starts).
ALTER TABLE mlp_teams ADD COLUMN IF NOT EXISTS paid boolean NOT NULL DEFAULT false;
ALTER TABLE mlp_teams ADD COLUMN IF NOT EXISTS waitlisted boolean NOT NULL DEFAULT false;

-- Players looking for a team (the server also creates these tables by itself when it starts).
CREATE TABLE IF NOT EXISTS mlp_free_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES mlp_events(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  gender text NOT NULL,
  level text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mlp_free_agents_event_player UNIQUE (event_id, player_id)
);
CREATE TABLE IF NOT EXISTS mlp_team_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  free_agent_id uuid NOT NULL REFERENCES mlp_free_agents(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES mlp_teams(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mlp_team_invites_agent_team UNIQUE (free_agent_id, team_id)
);

-- Club address, uploaded logos, schedule email date (safe to run more than once).
ALTER TABLE IF EXISTS clubs ADD COLUMN IF NOT EXISTS address text;
ALTER TABLE IF EXISTS clubs ADD COLUMN IF NOT EXISTS zip text;
ALTER TABLE IF EXISTS mlp_events ADD COLUMN IF NOT EXISTS schedule_notified_at timestamptz;
CREATE TABLE IF NOT EXISTS club_logos (club_id uuid PRIMARY KEY REFERENCES clubs(id) ON DELETE CASCADE, mime text NOT NULL, data text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());

-- 2026-12-10: login security, frozen championship seeding, blind lineups
ALTER TABLE IF EXISTS players ADD COLUMN IF NOT EXISTS sessions_valid_from timestamptz;
ALTER TABLE IF EXISTS mlp_events ADD COLUMN IF NOT EXISTS playoff_seeds jsonb;
CREATE TABLE IF NOT EXISTS revoked_tokens (signature text PRIMARY KEY, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS mlp_lineups (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tie_id uuid NOT NULL REFERENCES mlp_ties(id) ON DELETE CASCADE, team_id uuid NOT NULL REFERENCES mlp_teams(id) ON DELETE CASCADE, lineup jsonb NOT NULL, submitted_by text, updated_at timestamptz NOT NULL DEFAULT now(), CONSTRAINT mlp_lineups_tie_team UNIQUE (tie_id, team_id));
