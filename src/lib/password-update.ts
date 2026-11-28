import "server-only";
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { getAuth } from "./auth";
import { AUTH_CONFIG } from "./auth-config";
import { getDb } from "./db";
import { sendPasswordChanged, sendPasswordUpdateCode } from "./mail/codes";
import { generateOtp, hashOtp, otpMatches } from "./otp";
import { endOtherSessions } from "./session-history";
import { getPasswordError } from "./validation";

// Add or change a password while signed in, confirmed by an emailed code
// (Ru'sAuth's password-otp, otp-verification and password routes):
//   1. start: a 6-digit code goes to the account's email;
//   2. verify: the right code gives a short-lived grant, tied to this session;
//   3. set: the new password is saved, every other device is signed out and
//      a notice is emailed. This device stays signed in.
// Codes and grants live in the `verification` table, keyed by user.

export type PasswordAction = "add" | "change";
export type Result =
  { ok: true; message: string } | { ok: false; message: string; restart?: boolean };

const GRANT_COOKIE = "cavalry_pw_grant";
const codeId = (userId: string) => `password-update-otp-${userId}`;
const grantId = (userId: string) => `password-update-grant-${userId}`;

type CodeRecord = { hash: string; attempts: number; sessionId: string; action: PasswordAction };
type GrantRecord = { hash: string; sessionId: string; action: PasswordAction };

async function hasPassword(userId: string) {
  const account = await getDb().account.findFirst({
    where: { userId, providerId: "credential", password: { not: null } },
    select: { id: true },
  });
  return Boolean(account);
}

/** "add" for accounts without a password (Google only), otherwise "change". */
export async function passwordActionFor(userId: string): Promise<PasswordAction> {
  return (await hasPassword(userId)) ? "change" : "add";
}

async function readRecord<T>(
  identifier: string,
): Promise<{ id: string; value: T; expiresAt: Date; updatedAt: Date } | null> {
  const row = await getDb().verification.findFirst({
    where: { identifier },
    orderBy: { createdAt: "desc" },
  });
  if (!row) return null;
  try {
    return {
      id: row.id,
      value: JSON.parse(row.value) as T,
      expiresAt: row.expiresAt,
      updatedAt: row.updatedAt,
    };
  } catch {
    return null;
  }
}

async function writeRecord(identifier: string, value: unknown, minutes: number) {
  const db = getDb();
  await db.verification.deleteMany({ where: { identifier } });
  await db.verification.create({
    data: {
      id: randomBytes(16).toString("hex"),
      identifier,
      value: JSON.stringify(value),
      expiresAt: new Date(Date.now() + minutes * 60_000),
    },
  });
}

/** Step 1: email a code. Returns how long to wait if one was sent very recently. */
export async function startPasswordUpdate(user: {
  id: string;
  email: string;
  sessionId: string;
}): Promise<Result & { action?: PasswordAction }> {
  const action = await passwordActionFor(user.id);
  const existing = await readRecord<CodeRecord>(codeId(user.id));
  if (existing && existing.value.sessionId === user.sessionId && existing.value.action === action) {
    const age = Math.floor((Date.now() - existing.updatedAt.getTime()) / 1000);
    if (age < AUTH_CONFIG.otpResendCooldownSeconds && existing.expiresAt.getTime() > Date.now()) {
      return {
        ok: true,
        action,
        message: "A code was sent recently. Check your email, or resend it after the cooldown.",
      };
    }
  }
  const otp = generateOtp();
  await writeRecord(
    codeId(user.id),
    {
      hash: hashOtp(otp, `pw-${user.id}`),
      attempts: 0,
      sessionId: user.sessionId,
      action,
    } satisfies CodeRecord,
    AUTH_CONFIG.otpExpiryMinutes,
  );
  const sent = await sendPasswordUpdateCode(user.email, otp, action);
  if (!sent) {
    await getDb().verification.deleteMany({ where: { identifier: codeId(user.id) } });
    return { ok: false, message: "We could not send the verification email. Please try again." };
  }
  return { ok: true, action, message: "A verification code has been sent to your email." };
}

/** Seconds until another code may be sent (0 when allowed). */
export async function resendWait(userId: string) {
  const existing = await readRecord<CodeRecord>(codeId(userId));
  if (!existing) return 0;
  const age = Math.floor((Date.now() - existing.updatedAt.getTime()) / 1000);
  return Math.max(0, AUTH_CONFIG.otpResendCooldownSeconds - age);
}

/** Step 2: check the code; on success, set a grant cookie for this session. */
export async function verifyPasswordCode(
  user: { id: string; sessionId: string },
  otp: string,
): Promise<Result> {
  const record = await readRecord<CodeRecord>(codeId(user.id));
  const restart = { ok: false as const, restart: true };
  if (!record || record.value.sessionId !== user.sessionId) {
    return {
      ...restart,
      message: "The code is invalid or expired. Request a new code and try again.",
    };
  }
  if (record.expiresAt.getTime() <= Date.now()) {
    await getDb()
      .verification.delete({ where: { id: record.id } })
      .catch(() => {});
    return { ok: false, message: "The code has expired. Request a new code." };
  }
  if (record.value.action !== (await passwordActionFor(user.id))) {
    await getDb()
      .verification.delete({ where: { id: record.id } })
      .catch(() => {});
    return { ...restart, message: "This request is no longer valid. Please start again." };
  }
  if (record.value.attempts >= AUTH_CONFIG.maxOtpAttempts) {
    return { ok: false, message: "Too many incorrect attempts. Request a new code." };
  }
  if (!otpMatches(otp, record.value.hash, `pw-${user.id}`)) {
    const attempts = record.value.attempts + 1;
    await getDb().verification.update({
      where: { id: record.id },
      data: { value: JSON.stringify({ ...record.value, attempts }) },
    });
    const left = AUTH_CONFIG.maxOtpAttempts - attempts;
    return {
      ok: false,
      message:
        left <= 0
          ? "Too many incorrect attempts. Request a new code."
          : `Incorrect code. ${left} attempt${left === 1 ? "" : "s"} remaining.`,
    };
  }

  // Right code: use it up and hand out a grant for this session only.
  await getDb().verification.delete({ where: { id: record.id } });
  const token = randomBytes(32).toString("base64url");
  await writeRecord(
    grantId(user.id),
    {
      hash: hashOtp(token, `grant-${user.id}`),
      sessionId: user.sessionId,
      action: record.value.action,
    } satisfies GrantRecord,
    AUTH_CONFIG.passwordUpdateMinutes,
  );
  (await cookies()).set(GRANT_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: AUTH_CONFIG.passwordUpdateMinutes * 60,
  });
  return { ok: true, message: "Code verified. You can now set your password." };
}

/** Whether this session holds a valid grant (for showing the set page). */
export async function grantFor(user: {
  id: string;
  sessionId: string;
}): Promise<PasswordAction | null> {
  const token = (await cookies()).get(GRANT_COOKIE)?.value;
  if (!token) return null;
  const grant = await readRecord<GrantRecord>(grantId(user.id));
  if (
    !grant ||
    grant.expiresAt.getTime() <= Date.now() ||
    grant.value.sessionId !== user.sessionId ||
    !otpMatches(token, grant.value.hash, `grant-${user.id}`)
  ) {
    return null;
  }
  return grant.value.action;
}

/** Step 3: save the new password. Other devices are signed out; this one stays. */
export async function setPasswordWithGrant(
  user: { id: string; name: string; email: string; sessionId: string },
  newPassword: string,
  confirmPassword: string,
): Promise<Result & { signedOut?: number }> {
  if (!newPassword || !confirmPassword)
    return { ok: false, message: "Both password fields are required." };
  const problem = getPasswordError(newPassword);
  if (problem) return { ok: false, message: problem };
  if (newPassword !== confirmPassword) return { ok: false, message: "The passwords do not match." };

  const action = await grantFor(user);
  if (!action) {
    return {
      ok: false,
      restart: true,
      message: "Your verification has expired or was already used. Start again.",
    };
  }
  if (action !== (await passwordActionFor(user.id))) {
    return {
      ok: false,
      restart: true,
      message: "This request is no longer valid. Please start again.",
    };
  }

  const ctx = await getAuth().$context;
  const db = getDb();
  if (action === "change") {
    const account = await db.account.findFirst({
      where: { userId: user.id, providerId: "credential" },
      select: { password: true },
    });
    if (
      account?.password &&
      (await ctx.password.verify({ hash: account.password, password: newPassword }))
    ) {
      return { ok: false, message: "Choose a password different from your current password." };
    }
  }

  const hash = await ctx.password.hash(newPassword);
  if (action === "add") {
    // Google-only accounts get a password sign-in alongside Google.
    await db.account.deleteMany({ where: { userId: user.id, providerId: "credential" } });
    await ctx.internalAdapter.linkAccount({
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: hash,
    });
  } else {
    await ctx.internalAdapter.updatePassword(user.id, hash);
  }

  await db.verification.deleteMany({
    where: {
      identifier: { in: [grantId(user.id), codeId(user.id), `forget-password-otp-${user.email}`] },
    },
  });
  (await cookies()).delete(GRANT_COOKIE);

  // A new password locks out anyone holding another session.
  const signedOut = await endOtherSessions(user.id, user.sessionId);
  await sendPasswordChanged(
    { name: user.name, email: user.email },
    action === "add" ? "added" : "changed",
  );

  return {
    ok: true,
    signedOut,
    message:
      (action === "add" ? "Password added successfully." : "Password changed successfully.") +
      (signedOut > 0
        ? ` Signed out of ${signedOut} other session${signedOut === 1 ? "" : "s"}.`
        : ""),
  };
}
