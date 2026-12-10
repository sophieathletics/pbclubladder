import { pgTable, text, uuid, timestamp, boolean, integer, date, jsonb } from "drizzle-orm/pg-core";
import { clubsTable } from "./clubs";
import { playersTable } from "./players";

// A "session ladder": everyone meets on set dates and plays rounds on assigned courts.
export const sessionLaddersTable = pgTable("session_ladders", {
  id: uuid("id").primaryKey().defaultRandom(),
  clubId: uuid("club_id").notNull().references(() => clubsTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  location: text("location"),
  startTime: text("start_time"),
  partnerMode: text("partner_mode").notNull().default("rotating"), // rotating | fixed
  courtMode: text("court_mode").notNull().default("updown"), // updown | mixer
  courts: integer("courts").notNull().default(4),
  // Most players (or pairs, for fixed partners) who can hold a spot. Empty = no limit.
  maxPlayers: integer("max_players"),
  gamePoints: integer("game_points").notNull().default(11),
  signupOpen: boolean("signup_open").notNull().default(true),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// One entry = one player (rotating partners) or one fixed pair. Players need no account.
export const sessionLadderEntriesTable = pgTable("session_ladder_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  ladderId: uuid("ladder_id").notNull().references(() => sessionLaddersTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  player1Id: uuid("player1_id").references(() => playersTable.id, { onDelete: "set null" }),
  player2Id: uuid("player2_id").references(() => playersTable.id, { onDelete: "set null" }),
  seed: integer("seed").notNull().default(0),
  // On the waiting list: holds no spot and plays no games until promoted.
  waitlisted: boolean("waitlisted").notNull().default(false),
  withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type SessionAttendance = Record<string, { status: "absent" | "sub"; subName?: string }>;

export const ladderSessionsTable = pgTable("ladder_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  ladderId: uuid("ladder_id").notNull().references(() => sessionLaddersTable.id, { onDelete: "cascade" }),
  sessionNumber: integer("session_number").notNull(),
  date: date("date").notNull(),
  status: text("status").notNull().default("scheduled"), // scheduled | live | done
  // Entries not listed here are present.
  attendance: jsonb("attendance").$type<SessionAttendance>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessionRoundsTable = pgTable("session_rounds", {
  id: uuid("id").primaryKey().defaultRandom(),
  sessionId: uuid("session_id").notNull().references(() => ladderSessionsTable.id, { onDelete: "cascade" }),
  roundNumber: integer("round_number").notNull(),
  // Ladder order of every entry playing this session, best first, as it stood when the round started.
  order: jsonb("order").$type<string[]>().notNull().default([]),
  byes: jsonb("byes").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessionGamesTable = pgTable("session_games", {
  id: uuid("id").primaryKey().defaultRandom(),
  roundId: uuid("round_id").notNull().references(() => sessionRoundsTable.id, { onDelete: "cascade" }),
  sessionId: uuid("session_id").notNull().references(() => ladderSessionsTable.id, { onDelete: "cascade" }),
  ladderId: uuid("ladder_id").notNull().references(() => sessionLaddersTable.id, { onDelete: "cascade" }),
  court: integer("court").notNull(),
  gameNumber: integer("game_number").notNull().default(1),
  sideA: jsonb("side_a").$type<string[]>().notNull(),
  sideB: jsonb("side_b").$type<string[]>().notNull(),
  scoreA: integer("score_a"),
  scoreB: integer("score_b"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
