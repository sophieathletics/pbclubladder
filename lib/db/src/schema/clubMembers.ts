import { pgTable, uuid, text, timestamp, unique } from "drizzle-orm/pg-core";
import { clubsTable } from "./clubs";
import { playersTable } from "./players";

export const clubMembersTable = pgTable("club_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  clubId: uuid("club_id").notNull().references(() => clubsTable.id, { onDelete: "cascade" }),
  playerId: uuid("player_id").notNull().references(() => playersTable.id, { onDelete: "cascade" }),
  role: text("role").notNull().default("member"), // member | admin
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [unique().on(t.clubId, t.playerId)]);

export type ClubMember = typeof clubMembersTable.$inferSelect;
