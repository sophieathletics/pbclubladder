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
