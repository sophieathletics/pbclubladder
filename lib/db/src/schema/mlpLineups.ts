import { pgTable, text, uuid, timestamp, jsonb, unique } from "drizzle-orm/pg-core";
import { mlpTiesTable, mlpTeamsTable } from "./mlpEvents";

export type MlpLineupPlayer = { email: string; firstName: string; lastName: string };
// Who plays each of the four games. The dreambreaker has no lineup: everyone rotates in.
export type MlpLineup = { wd: MlpLineupPlayer[]; md: MlpLineupPlayer[]; mx1: MlpLineupPlayer[]; mx2: MlpLineupPlayer[] };

// One team's lineup for one match. Blind: the other team sees it only once both are in.
export const mlpLineupsTable = pgTable("mlp_lineups", {
  id: uuid("id").primaryKey().defaultRandom(),
  tieId: uuid("tie_id").notNull().references(() => mlpTiesTable.id, { onDelete: "cascade" }),
  teamId: uuid("team_id").notNull().references(() => mlpTeamsTable.id, { onDelete: "cascade" }),
  lineup: jsonb("lineup").$type<MlpLineup>().notNull(),
  submittedBy: text("submitted_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [unique("mlp_lineups_tie_team").on(t.tieId, t.teamId)]);
