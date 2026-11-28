"use server";

import { headers } from "next/headers";
import { refresh } from "next/cache";
import { z } from "zod";
import { getAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { allowFormSubmission } from "@/lib/form-rate-limit";
import { startPasswordUpdate } from "@/lib/password-update";
import { endOtherSessions, endSessions } from "@/lib/session-history";
import { getCurrentUser } from "@/lib/session";

// Account security actions (Ru'sAuth's sessions, password-otp and
// delete-account routes). Each one re-checks who is signed in.

export type ActionResult = { ok: boolean; message: string; redirect?: string };

const SESSION_ENDED = "Your session has expired. Please log in again.";

/** Sign one of your other devices out. */
export async function revokeSession(historyId: string): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: SESSION_ENDED };
  const id = z.uuid().safeParse(historyId);
  if (!id.success) return { ok: false, message: "Could not revoke this session." };
  const row = await getDb().sessionHistory.findFirst({
    where: { id: id.data, userId: user.id },
    select: { sessionId: true },
  });
  if (!row) return { ok: false, message: "Could not revoke this session." };
  if (row.sessionId === user.sessionId) {
    return { ok: false, message: "To end this session, use Logout." };
  }
  await endSessions(user.id, [row.sessionId]);
  refresh();
  return { ok: true, message: "Session revoked successfully." };
}

/** Sign every other device out; this one stays signed in. */
export async function revokeOtherSessions(): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: SESSION_ENDED };
  const count = await endOtherSessions(user.id, user.sessionId);
  refresh();
  return {
    ok: true,
    message:
      count === 0
        ? "No other sessions were active."
        : `Signed out of ${count} other session${count === 1 ? "" : "s"}.`,
  };
}

/** Email a code to add or change the password (step 1 of 3). */
export async function beginPasswordUpdate(): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: SESSION_ENDED };
  if (!(await allowFormSubmission("password-update", 20, 20 * 60))) {
    return { ok: false, message: "Too many requests. Please wait a few minutes and try again." };
  }
  const result = await startPasswordUpdate(user);
  return result.ok
    ? { ok: true, message: result.message, redirect: "/account/password/verify" }
    : { ok: false, message: result.message };
}

/**
 * Permanently delete the account (Ru'sAuth's delete-account route). Every
 * session, application and project membership goes with it. Refused while the
 * person leads a project (the project would lose its leader) or is the only
 * admin (nobody could run the site).
 */
export async function deleteAccount(confirm: boolean): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: SESSION_ENDED };
  if (confirm !== true) return { ok: false, message: "Please confirm the account deletion." };

  const db = getDb();
  const led = await db.project.findMany({
    where: { leaderId: user.id },
    select: { number: true },
    orderBy: { number: "asc" },
  });
  if (led.length > 0) {
    const list = led.map((p) => `Programme ${p.number}`).join(", ");
    return {
      ok: false,
      message: `You lead ${list}. Hand leadership to someone else before deleting your account.`,
    };
  }
  if (user.role === "admin") {
    const admins = await db.user.count({ where: { role: "admin" } });
    if (admins <= 1) {
      return {
        ok: false,
        message: "You're the only admin. Make someone else an admin before deleting your account.",
      };
    }
  }

  // Sign out first (clears this browser's cookie), then remove everything.
  await getAuth()
    .api.signOut({ headers: await headers() })
    .catch(() => {});
  await db.user.delete({ where: { id: user.id } });
  return {
    ok: true,
    message: "Your account and all of its data have been permanently deleted.",
    redirect: "/",
  };
}
