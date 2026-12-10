-- Safe to run more than once. Creates the five tables for weekly ladders.

CREATE TABLE IF NOT EXISTS session_ladders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    club_id uuid NOT NULL CONSTRAINT session_ladders_club_id_clubs_id_fk REFERENCES clubs(id) ON DELETE CASCADE,
    name text NOT NULL,
    description text,
    location text,
    start_time text,
    partner_mode text NOT NULL DEFAULT 'rotating',
    court_mode text NOT NULL DEFAULT 'updown',
    courts integer NOT NULL DEFAULT 4,
    game_points integer NOT NULL DEFAULT 11,
    signup_open boolean NOT NULL DEFAULT true,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS session_ladder_entries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    ladder_id uuid NOT NULL CONSTRAINT session_ladder_entries_ladder_id_session_ladders_id_fk REFERENCES session_ladders(id) ON DELETE CASCADE,
    name text NOT NULL,
    player1_id uuid CONSTRAINT session_ladder_entries_player1_id_players_id_fk REFERENCES players(id) ON DELETE SET NULL,
    player2_id uuid CONSTRAINT session_ladder_entries_player2_id_players_id_fk REFERENCES players(id) ON DELETE SET NULL,
    seed integer NOT NULL DEFAULT 0,
    withdrawn_at timestamp with time zone,
    created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ladder_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    ladder_id uuid NOT NULL CONSTRAINT ladder_sessions_ladder_id_session_ladders_id_fk REFERENCES session_ladders(id) ON DELETE CASCADE,
    session_number integer NOT NULL,
    date date NOT NULL,
    status text NOT NULL DEFAULT 'scheduled',
    attendance jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS session_rounds (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL CONSTRAINT session_rounds_session_id_ladder_sessions_id_fk REFERENCES ladder_sessions(id) ON DELETE CASCADE,
    round_number integer NOT NULL,
    "order" jsonb NOT NULL DEFAULT '[]'::jsonb,
    byes jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS session_games (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    round_id uuid NOT NULL CONSTRAINT session_games_round_id_session_rounds_id_fk REFERENCES session_rounds(id) ON DELETE CASCADE,
    session_id uuid NOT NULL CONSTRAINT session_games_session_id_ladder_sessions_id_fk REFERENCES ladder_sessions(id) ON DELETE CASCADE,
    ladder_id uuid NOT NULL CONSTRAINT session_games_ladder_id_session_ladders_id_fk REFERENCES session_ladders(id) ON DELETE CASCADE,
    court integer NOT NULL,
    game_number integer NOT NULL DEFAULT 1,
    side_a jsonb NOT NULL,
    side_b jsonb NOT NULL,
    score_a integer,
    score_b integer,
    updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- Player cap and waiting list for weekly ladders (safe to run more than once).
ALTER TABLE IF EXISTS session_ladders ADD COLUMN IF NOT EXISTS max_players integer;
ALTER TABLE IF EXISTS session_ladder_entries ADD COLUMN IF NOT EXISTS waitlisted boolean NOT NULL DEFAULT false;
