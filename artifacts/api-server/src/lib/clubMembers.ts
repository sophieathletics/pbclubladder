import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

// Anyone with an account who takes part in a club's event is a member of that club.
// Add-only and safe to run as often as needed: existing members and admins are left alone.
const SOURCES = [
  // Weekly ladders
  sql`select sl.club_id, e.player1_id as player_id from session_ladder_entries e join session_ladders sl on sl.id = e.ladder_id where e.player1_id is not null
      union select sl.club_id, e.player2_id from session_ladder_entries e join session_ladders sl on sl.id = e.ladder_id where e.player2_id is not null`,
  // Challenge ladders
  sql`select l.club_id, t.player1_id as player_id from teams t join seasons s on s.id = t.season_id join ladders l on l.id = s.ladder_id where l.club_id is not null
      union select l.club_id, t.player2_id from teams t join seasons s on s.id = t.season_id join ladders l on l.id = s.ladder_id where l.club_id is not null`,
  // MLP leagues: rosters hold emails, matched to accounts
  sql`select ev.club_id, p.id as player_id from mlp_teams t join mlp_events ev on ev.id = t.event_id
        cross join lateral jsonb_array_elements(coalesce(t.players, '[]'::jsonb)) pl
        join players p on lower(p.email) = lower(pl->>'email')
      union select ev.club_id, p.id from mlp_teams t join mlp_events ev on ev.id = t.event_id join players p on lower(p.email) = lower(t.captain_email)`,
];

export async function syncClubMembers(): Promise<void> {
  for (const source of SOURCES) {
    // Each source on its own, so a table missing on a fresh database does not stop the others.
    await db.execute(sql`insert into club_members (club_id, player_id, role)
      select distinct x.club_id, x.player_id, 'member' from (${source}) x
      on conflict (club_id, player_id) do nothing`).catch(() => {});
  }
}
