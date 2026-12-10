import { pgTable, text, uuid, timestamp, unique } from "drizzle-orm/pg-core";
import { mlpEventsTable, mlpTeamsTable } from "./mlpEvents";
import { playersTable } from "./players";

// A player without a team who wants to be placed on one in this league.
export const mlpFreeAgentsTable = pgTable("mlp_free_agents", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id").notNull().references(() => mlpEventsTable.id, { onDelete: "cascade" }),
  playerId: uuid("player_id").notNull().references(() => playersTable.id, { onDelete: "cascade" }),
  gender: text("gender").notNull(), // F | M
  level: text("level").notNull(),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [unique("mlp_free_agents_event_player").on(t.eventId, t.playerId)]);

// A captain asks a free player to join their team; the player accepts or declines.
export const mlpTeamInvitesTable = pgTable("mlp_team_invites", {
  id: uuid("id").primaryKey().defaultRandom(),
  freeAgentId: uuid("free_agent_id").notNull().references(() => mlpFreeAgentsTable.id, { onDelete: "cascade" }),
  teamId: uuid("team_id").notNull().references(() => mlpTeamsTable.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("pending"), // pending | declined
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [unique("mlp_team_invites_agent_team").on(t.freeAgentId, t.teamId)]);
