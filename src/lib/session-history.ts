import "server-only";
import { userAgentFromString } from "next/server";
import { getDb } from "./db";

// Sign-in history (Ru'sAuth's session history): one row per sign-in, written
// when Better Auth creates a session, kept after the session ends.

const HISTORY_LIMIT = 50;

export type HistoryEntry = {
  id: string;
  browser: string;
  os: string;
  device: "mobile" | "desktop";
  ip: string;
  startedAt: string;
  current: boolean;
  /** Signed out, revoked or expired. */
  ended: boolean;
};

export async function recordSession(session: {
  id: string;
  userId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}) {
  const ua = userAgentFromString(session.userAgent ?? "");
  await getDb().sessionHistory.upsert({
    where: { sessionId: session.id },
    create: {
      sessionId: session.id,
      userId: session.userId,
      browser: ua.browser.name ?? null,
      os: ua.os.name ?? null,
      device: ua.device.type ?? "desktop",
      ipAddress: session.ipAddress ?? null,
    },
    update: {},
  });
}

/** The last sign-ins for a user, newest first, marking the current one. */
export async function getSessionHistory(
  userId: string,
  currentSessionId: string,
): Promise<HistoryEntry[]> {
  const db = getDb();
  const [rows, live] = await Promise.all([
    db.sessionHistory.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: HISTORY_LIMIT,
    }),
    db.session.findMany({ where: { userId }, select: { id: true, expiresAt: true } }),
  ]);
  const now = Date.now();
  const active = new Set(live.filter((s) => s.expiresAt.getTime() > now).map((s) => s.id));
  return rows.map((r) => ({
    id: r.id,
    browser: r.browser ?? "Unknown browser",
    os: r.os ?? "Unknown system",
    device: r.device === "mobile" || r.device === "tablet" ? "mobile" : "desktop",
    ip: r.ipAddress ?? "Unknown IP",
    startedAt: r.createdAt.toISOString(),
    current: r.sessionId === currentSessionId,
    ended: r.endedAt !== null || !active.has(r.sessionId),
  }));
}

/** When the person last signed in (their newest sign-in), or null. */
export async function getLastLogin(userId: string) {
  const row = await getDb().sessionHistory.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  return row?.createdAt.toISOString() ?? null;
}

/** End sessions (by their `session` ids) and mark them in the history. */
export async function endSessions(userId: string, sessionIds: string[]) {
  if (sessionIds.length === 0) return 0;
  const db = getDb();
  const { count } = await db.session.deleteMany({ where: { userId, id: { in: sessionIds } } });
  await db.sessionHistory.updateMany({
    where: { userId, sessionId: { in: sessionIds }, endedAt: null },
    data: { endedAt: new Date() },
  });
  return count;
}

/** End every session of a user except `keepSessionId`; returns how many ended. */
export async function endOtherSessions(userId: string, keepSessionId: string | null) {
  const others = await getDb().session.findMany({
    where: { userId, ...(keepSessionId ? { id: { not: keepSessionId } } : {}) },
    select: { id: true },
  });
  return endSessions(
    userId,
    others.map((s) => s.id),
  );
}
