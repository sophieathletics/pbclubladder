import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

// Logins that were logged out before they expired. Rows can go once expires_at has passed.
export const revokedTokensTable = pgTable("revoked_tokens", {
  signature: text("signature").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
