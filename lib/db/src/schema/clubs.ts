import { pgTable, text, uuid, timestamp, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const clubsTable = pgTable("clubs", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  city: text("city"),
  state: text("state"),
  address: text("address"), // street address
  zip: text("zip"),
  logoUrl: text("logo_url"),
  contactEmail: text("contact_email").notNull(),
  contactName: text("contact_name").notNull(),
  status: text("status").notNull().default("pending"), // pending | approved | rejected
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
});

// Uploaded logo, kept apart from the club row so it never travels in club lists.
export const clubLogosTable = pgTable("club_logos", {
  clubId: uuid("club_id").primaryKey().references(() => clubsTable.id, { onDelete: "cascade" }),
  mime: text("mime").notNull(),
  data: text("data").notNull(), // base64
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertClubSchema = createInsertSchema(clubsTable).omit({ id: true, createdAt: true, approvedAt: true });
export type InsertClub = z.infer<typeof insertClubSchema>;
export type Club = typeof clubsTable.$inferSelect;
