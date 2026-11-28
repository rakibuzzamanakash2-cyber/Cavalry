"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { AUTH_CONFIG } from "@/lib/auth-config";
import { getDb } from "@/lib/db";
import { endSessions } from "@/lib/session-history";
import { getCurrentUser } from "@/lib/session";

export type AdminResult = { ok: boolean; message: string };

async function admin() {
  const user = await getCurrentUser();
  return user?.role === "admin" ? user : null;
}

/**
 * Ru'sAuth's admin "data cleanup": remove sign-ups that never confirmed their
 * email (older than 30 minutes), expired codes and grants, old rate-limit
 * counters and sign-in history older than 90 days.
 */
export async function cleanUpData(): Promise<AdminResult> {
  if (!(await admin())) return { ok: false, message: "Admins only." };
  const db = getDb();
  const now = new Date();
  const staleUsers = new Date(now.getTime() - AUTH_CONFIG.unverifiedUserTtlMinutes * 60_000);
  const dayAgo = BigInt(now.getTime() - 24 * 60 * 60 * 1000);
  const oldHistory = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);

  const [users, codes, limits, history, sessions] = await db.$transaction([
    db.user.deleteMany({ where: { emailVerified: false, createdAt: { lt: staleUsers } } }),
    db.verification.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.rateLimit.deleteMany({ where: { lastRequest: { lt: dayAgo } } }),
    db.sessionHistory.deleteMany({ where: { createdAt: { lt: oldHistory } } }),
    db.session.deleteMany({ where: { expiresAt: { lt: now } } }),
  ]);
  const other = codes.count + limits.count + history.count + sessions.count;
  refresh();
  return {
    ok: true,
    message:
      users.count === 0 && other === 0
        ? "Nothing to clean up. The database is already tidy."
        : `Cleanup complete: removed ${users.count} unverified account${users.count === 1 ? "" : "s"} and ${other} expired record${other === 1 ? "" : "s"}.`,
  };
}

/** Sign one session out, for any account. */
export async function adminRevokeSession(historyId: string): Promise<AdminResult> {
  const me = await admin();
  if (!me) return { ok: false, message: "Admins only." };
  const id = z.uuid().safeParse(historyId);
  if (!id.success) return { ok: false, message: "Could not revoke this session." };
  const row = await getDb().sessionHistory.findUnique({
    where: { id: id.data },
    select: { userId: true, sessionId: true },
  });
  if (!row) return { ok: false, message: "Could not revoke this session." };
  if (row.sessionId === me.sessionId)
    return { ok: false, message: "To end your own session, use Logout." };
  await endSessions(row.userId, [row.sessionId]);
  refresh();
  return { ok: true, message: "Session revoked successfully." };
}
