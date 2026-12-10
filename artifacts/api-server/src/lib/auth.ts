import { type Request, type Response, type NextFunction } from "express";
import { db, playersTable, clubMembersTable, revokedTokensTable } from "@workspace/db";
import { eq, and, lt } from "drizzle-orm";
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { logger } from "./logger";

if (!process.env.SESSION_SECRET) {
  throw new Error(
    "SESSION_SECRET environment variable is required. Refusing to start with a default secret because that would let anyone forge auth tokens."
  );
}
const SESSION_SECRET = process.env.SESSION_SECRET;
const TOKEN_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

// Passwords are stored with scrypt. Older accounts still have the previous salted hash:
// it is accepted once more at login and replaced there (see needsRehash).
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt:${salt.toString("hex")}:${hash.toString("hex")}`;
}

export function needsRehash(stored: string): boolean {
  return !stored.startsWith("scrypt:");
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    if (stored.startsWith("scrypt:")) {
      const [, salt, hash] = stored.split(":");
      if (!salt || !hash) return false;
      return timingSafeEqual(Buffer.from(hash, "hex"), scryptSync(password, Buffer.from(salt, "hex"), 64));
    }
    const [salt, hash] = stored.split(":");
    if (!salt || !hash) return false;
    const newHash = createHmac("sha256", salt).update(password).digest("hex");
    return timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(newHash, "hex"));
  } catch {
    return false;
  }
}

export function createToken(playerId: string): string {
  const payload = `${playerId}:${Date.now()}`;
  const sig = createHmac("sha256", SESSION_SECRET).update(payload).digest("hex");
  return Buffer.from(`${payload}:${sig}`).toString("base64url");
}

export function parseToken(token: string): { playerId: string; issuedAt: number; signature: string } | null {
  try {
    const decoded = Buffer.from(token, "base64url").toString("utf-8");
    const lastColon = decoded.lastIndexOf(":");
    const payload = decoded.substring(0, lastColon);
    const sig = decoded.substring(lastColon + 1);
    const expectedSig = createHmac("sha256", SESSION_SECRET).update(payload).digest("hex");
    if (sig.length !== expectedSig.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;
    const parts = payload.split(":");
    if (parts.length < 2) return null;
    const issuedAt = parseInt(parts[parts.length - 1], 10);
    const playerId = parts.slice(0, -1).join(":");
    if (Date.now() - issuedAt > TOKEN_EXPIRY_MS) return null;
    return { playerId, issuedAt, signature: sig };
  } catch {
    return null;
  }
}

// Logged-out logins. Kept in memory as well, so checking one costs no database call.
const revoked = new Set<string>();
export async function loadRevokedTokens(): Promise<void> {
  await db.delete(revokedTokensTable).where(lt(revokedTokensTable.expiresAt, new Date()));
  for (const r of await db.select({ signature: revokedTokensTable.signature }).from(revokedTokensTable)) revoked.add(r.signature);
}
export async function revokeToken(token: string): Promise<void> {
  const parsed = parseToken(token);
  if (!parsed) return;
  revoked.add(parsed.signature);
  await db.insert(revokedTokensTable).values({ signature: parsed.signature, expiresAt: new Date(parsed.issuedAt + TOKEN_EXPIRY_MS) }).onConflictDoNothing();
}

export function tokenFromRequest(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : req.cookies?.auth_token;
}

// The account behind a login, or null when the login is missing, expired, logged out,
// older than the last password change, or the account is deactivated.
export async function playerFromToken(token: string | undefined) {
  const parsed = token ? parseToken(token) : null;
  if (!parsed || revoked.has(parsed.signature)) return null;
  const [player] = await db.select().from(playersTable).where(eq(playersTable.id, parsed.playerId));
  if (!player || !player.isActive) return null;
  if (player.sessionsValidFrom && parsed.issuedAt < player.sessionsValidFrom.getTime()) return null;
  return player;
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = tokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const player = await playerFromToken(token);
  if (!player) {
    res.status(401).json({ error: "Invalid or expired token" });
    return;
  }
  (req as Request & { player: typeof player }).player = player;
  next();
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  await requireAuth(req, res, async () => {
    const player = (req as Request & { player: typeof playersTable.$inferSelect }).player;
    if (player.role !== "admin") {
      res.status(403).json({ error: "Admin access required" });
      return;
    }
    next();
  });
}

// Platform admins manage everything; club admins manage only their own club.
export async function isClubAdmin(player: { id: string; role: string }, clubId: string | null | undefined): Promise<boolean> {
  if (player.role === "admin") return true;
  if (!clubId) return false;
  const [m] = await db.select({ id: clubMembersTable.id }).from(clubMembersTable)
    .where(and(eq(clubMembersTable.clubId, clubId), eq(clubMembersTable.playerId, player.id), eq(clubMembersTable.role, "admin")))
    .limit(1);
  return !!m;
}

export function requireCronSecret(req: Request, res: Response, next: NextFunction): void {
  const secret = req.headers["x-cron-secret"];
  if (!process.env.CRON_SECRET || secret !== process.env.CRON_SECRET) {
    res.status(401).json({ error: "Invalid cron secret" });
    return;
  }
  next();
}
