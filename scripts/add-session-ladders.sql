\restrict GKsz7bNa3WsbpbIblRzL2NsggC3cCKxhNCbAAEwg16G46a3hpe52jWuqvl1NFYi
CREATE TABLE IF NOT EXISTS public.ladder_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ladder_id uuid NOT NULL,
    session_number integer NOT NULL,
    date date NOT NULL,
    status text DEFAULT 'scheduled'::text NOT NULL,
    attendance jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.session_games (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    round_id uuid NOT NULL,
    session_id uuid NOT NULL,
    ladder_id uuid NOT NULL,
    court integer NOT NULL,
    game_number integer DEFAULT 1 NOT NULL,
    side_a jsonb NOT NULL,
    side_b jsonb NOT NULL,
    score_a integer,
    score_b integer,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.session_ladder_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ladder_id uuid NOT NULL,
    name text NOT NULL,
    player1_id uuid,
    player2_id uuid,
    seed integer DEFAULT 0 NOT NULL,
    withdrawn_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.session_ladders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    club_id uuid NOT NULL,
    name text NOT NULL,
    description text,
    location text,
    start_time text,
    partner_mode text DEFAULT 'rotating'::text NOT NULL,
    court_mode text DEFAULT 'updown'::text NOT NULL,
    courts integer DEFAULT 4 NOT NULL,
    game_points integer DEFAULT 11 NOT NULL,
    signup_open boolean DEFAULT true NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS public.session_rounds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id uuid NOT NULL,
    round_number integer NOT NULL,
    "order" jsonb DEFAULT '[]'::jsonb NOT NULL,
    byes jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE ONLY public.ladder_sessions
    ADD CONSTRAINT ladder_sessions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.session_games
    ADD CONSTRAINT session_games_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.session_ladder_entries
    ADD CONSTRAINT session_ladder_entries_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.session_ladders
    ADD CONSTRAINT session_ladders_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.session_rounds
    ADD CONSTRAINT session_rounds_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.ladder_sessions
    ADD CONSTRAINT ladder_sessions_ladder_id_session_ladders_id_fk FOREIGN KEY (ladder_id) REFERENCES public.session_ladders(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.session_games
    ADD CONSTRAINT session_games_ladder_id_session_ladders_id_fk FOREIGN KEY (ladder_id) REFERENCES public.session_ladders(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.session_games
    ADD CONSTRAINT session_games_round_id_session_rounds_id_fk FOREIGN KEY (round_id) REFERENCES public.session_rounds(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.session_games
    ADD CONSTRAINT session_games_session_id_ladder_sessions_id_fk FOREIGN KEY (session_id) REFERENCES public.ladder_sessions(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.session_ladder_entries
    ADD CONSTRAINT session_ladder_entries_ladder_id_session_ladders_id_fk FOREIGN KEY (ladder_id) REFERENCES public.session_ladders(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.session_ladder_entries
    ADD CONSTRAINT session_ladder_entries_player1_id_players_id_fk FOREIGN KEY (player1_id) REFERENCES public.players(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.session_ladder_entries
    ADD CONSTRAINT session_ladder_entries_player2_id_players_id_fk FOREIGN KEY (player2_id) REFERENCES public.players(id) ON DELETE SET NULL;
ALTER TABLE ONLY public.session_ladders
    ADD CONSTRAINT session_ladders_club_id_clubs_id_fk FOREIGN KEY (club_id) REFERENCES public.clubs(id) ON DELETE CASCADE;
ALTER TABLE ONLY public.session_rounds
    ADD CONSTRAINT session_rounds_session_id_ladder_sessions_id_fk FOREIGN KEY (session_id) REFERENCES public.ladder_sessions(id) ON DELETE CASCADE;
\unrestrict GKsz7bNa3WsbpbIblRzL2NsggC3cCKxhNCbAAEwg16G46a3hpe52jWuqvl1NFYi
