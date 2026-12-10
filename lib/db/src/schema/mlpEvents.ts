import { pgTable, text, uuid, timestamp, boolean, integer, date, jsonb } from "drizzle-orm/pg-core";
import { clubsTable } from "./clubs";

// MLP-style team events: teams of four or more play "ties" of four games
// (women's doubles, men's doubles, two mixed), with a singles dreambreaker at 2-2.
export const mlpEventsTable = pgTable("mlp_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  clubId: uuid("club_id").notNull().references(() => clubsTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  location: text("location"),
  startTime: text("start_time"),
  format: text("format").notNull().default("league"), // league (tournament to come)
  gamePoints: integer("game_points").notNull().default(15), // rally scoring to 15 or 21
  firstDate: date("first_date"),
  regularWeeks: integer("regular_weeks"), // round-robin weeks before the championship week; null = each pair meets once
  maxTeams: integer("max_teams"), // null = no cap
  signupOpen: boolean("signup_open").notNull().default(false), // captains can register their own team on the site
  skipDates: jsonb("skip_dates").$type<string[]>().notNull().default([]), // no-play dates; later weeks move back
  isActive: boolean("is_active").notNull().default(true),
  // When the club last emailed the schedule to the players.
  scheduleNotifiedAt: timestamp("schedule_notified_at", { withTimezone: true }),
  // Standings order frozen when championship day is set up, so later changes cannot re-pair the bracket.
  playoffSeeds: jsonb("playoff_seeds").$type<string[]>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export interface MlpPlayer {
  firstName: string;
  lastName: string;
  gender: "F" | "M";
  email: string | null;
  isCaptain?: boolean;
  paid?: boolean; // ticked by the club, per player
}

// Teams are entered by the club admin. Captain and players are matched to accounts by email.
// The captain is also the first entry of `players`; captainName and captainEmail mirror it.
export const mlpTeamsTable = pgTable("mlp_teams", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id").notNull().references(() => mlpEventsTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  players: jsonb("players").$type<MlpPlayer[]>().notNull().default([]),
  captainName: text("captain_name"),
  captainEmail: text("captain_email"),
  paid: boolean("paid").notNull().default(false), // true when every player is ticked as paid; payment itself happens outside the site
  waitlisted: boolean("waitlisted").notNull().default(false), // signed up after the league was full
  withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }), // left the league mid-season; past results stay
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type MlpGameKey = "wd" | "md" | "mx1" | "mx2" | "db";
export type MlpScores = Partial<Record<MlpGameKey, [number, number] | null>>;

export const mlpTiesTable = pgTable("mlp_ties", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id").notNull().references(() => mlpEventsTable.id, { onDelete: "cascade" }),
  stage: text("stage").notNull().default("regular"), // regular | semi | final | bronze
  round: integer("round").notNull().default(1),
  date: date("date"),
  teamAId: uuid("team_a_id").notNull().references(() => mlpTeamsTable.id, { onDelete: "cascade" }),
  teamBId: uuid("team_b_id").notNull().references(() => mlpTeamsTable.id, { onDelete: "cascade" }),
  scores: jsonb("scores").$type<MlpScores>().notNull().default({}),
  winnerId: uuid("winner_id"),
  forfeitBy: uuid("forfeit_by"), // team that did not play; the other team is the winner, no scores
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
