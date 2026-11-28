import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { emailOTP } from "better-auth/plugins";
import { after } from "next/server";
import { AUTH_CONFIG } from "./auth-config";
import { getDb } from "./db";
import { identifierKind, normalizeUid, normalizeUsername, usernameProblem } from "./identity";
import { sendAccountCreated } from "./mail/account-created";
import {
  sendExistingAccount,
  sendPasswordChanged,
  sendPasswordReset,
  sendVerifyAccount,
} from "./mail/codes";
import { hashOtp, otpMatches } from "./otp";
import { isAdminEmail } from "./roles";
import { recordSession } from "./session-history";
import { authUrl, trustedOrigins } from "./urls";

// Sign-in for CAVALRY. Better Auth is the engine; the rules follow Rubayet's
// Ru'sAuth (github.com/rubayet-off/Ru-sAuth): email verification by 6-digit
// code, password reset by code, keyed-hash codes with expiry, attempt limits
// and a resend cooldown, Google sign-in, 10-day sessions. See ADR 0020.

const DAY = 60 * 60 * 24;

// Endpoints we don't offer: sign-in or email change by code, and changing the
// password with the old one (passwords change by emailed code instead, on the
// account page).
const CLOSED_PATHS = new Set([
  "/sign-in/email-otp",
  "/forget-password/email-otp",
  "/email-otp/request-email-change",
  "/email-otp/change-email",
  "/change-password",
]);

/** Run after the response if possible; otherwise now. Never throws. */
function later(task: () => Promise<unknown>) {
  const safe = () => task().catch((e) => console.error("[auth] background task failed:", e));
  try {
    after(safe);
  } catch {
    void safe();
  }
}

/** Seconds until another code of this type may be sent to this email. */
async function codeCooldown(type: string, email: string) {
  const row = await getDb().verification.findFirst({
    where: { identifier: `${type}-otp-${email}` },
    orderBy: { updatedAt: "desc" },
    select: { createdAt: true, updatedAt: true },
  });
  if (!row) return 0;
  const sent = Math.max(row.createdAt.getTime(), row.updatedAt.getTime());
  const left = AUTH_CONFIG.otpResendCooldownSeconds - Math.floor((Date.now() - sent) / 1000);
  return Math.max(0, left);
}

function tooSoon(seconds: number) {
  return new APIError("TOO_MANY_REQUESTS", {
    code: "OTP_COOLDOWN",
    message: `Please wait ${seconds} second${seconds === 1 ? "" : "s"} before asking for another code.`,
    retryAfter: seconds,
  });
}

function hasPassword(accounts: { providerId: string; password: string | null }[]) {
  return accounts.some((a) => a.providerId === "credential" && Boolean(a.password));
}

function createAuth() {
  const google =
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? {
          google: {
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          },
        }
      : undefined;

  const secret = process.env.BETTER_AUTH_SECRET;
  if (process.env.VERCEL_ENV && (!secret || secret.length < 32)) {
    throw new Error("BETTER_AUTH_SECRET must be set (32+ characters) on Vercel.");
  }

  return betterAuth({
    secret,
    baseURL: authUrl(),
    trustedOrigins: trustedOrigins(),
    // Ru'sAuth allows 20 requests per 20 minutes per visitor on sign-in and
    // sign-up; the email-code endpoints have their own limits below.
    rateLimit: {
      storage: "database",
      customRules: {
        "/sign-in/email": { window: 20 * 60, max: 20 },
        "/sign-up/email": { window: 20 * 60, max: 20 },
      },
    },
    database: prismaAdapter(getDb(), { provider: "postgresql" }),
    session: {
      // Stay signed in for 10 days, renewed while in use (Ru'sAuth's refresh).
      expiresIn: AUTH_CONFIG.sessionDays * DAY,
      updateAge: DAY,
    },
    emailAndPassword: {
      enabled: true,
      // Same limits as Ru'sAuth: at least 8 characters, at most 72.
      minPasswordLength: 8,
      maxPasswordLength: 72,
      // A new account must confirm its email with a code before it can sign in.
      requireEmailVerification: true,
      // A reset signs out every device and sends a notice.
      revokeSessionsOnPasswordReset: true,
      onPasswordReset: async ({ user }) => {
        await sendPasswordChanged({ name: user.name, email: user.email }, "reset");
      },
      // Someone signed up with an email that already has an account. The page
      // answers as if it worked (so it can't be used to look up accounts) and
      // the owner gets an email instead.
      onExistingUserSignUp: async ({ user }) => {
        if (user.emailVerified) await sendExistingAccount(user);
      },
    },
    emailVerification: {
      // Entering the code signs the person in, as in Ru'sAuth.
      autoSignInAfterVerification: true,
      afterEmailVerification: async (user) => {
        later(async () => {
          const row = await getDb().user.findUnique({
            where: { id: user.id },
            select: { name: true, email: true, uid: true },
          });
          if (row) await sendAccountCreated(row);
        });
      },
    },
    socialProviders: google,
    account: {
      accountLinking: {
        enabled: true,
        trustedProviders: ["google"],
        // Google may sign in to an account whose email was never confirmed;
        // the password set by whoever made that account is then removed
        // (see account.create.before below), as Ru'sAuth does.
        requireLocalEmailVerified: false,
      },
    },
    user: {
      additionalFields: {
        role: { type: "string", defaultValue: "user", input: false, required: false },
        // Given by the database at sign-up; never set from forms.
        uid: { type: "string", input: false, required: false },
        // Chosen at sign-up (checked in the before hook) or on the account page.
        username: { type: "string", input: true, required: false },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const body = (ctx.body ?? {}) as Record<string, unknown>;

        if (CLOSED_PATHS.has(ctx.path)) {
          throw new APIError("NOT_FOUND", { message: "Not found." });
        }

        // Codes are sent for verifying an email or resetting a password only,
        // and not more than once a minute per email and purpose.
        if (ctx.path === "/email-otp/send-verification-otp") {
          if (body.type !== "email-verification") {
            throw new APIError("BAD_REQUEST", { message: "Not supported." });
          }
          const wait = await codeCooldown(
            "email-verification",
            String(body.email ?? "").toLowerCase(),
          );
          if (wait > 0) throw tooSoon(wait);
          return;
        }
        if (ctx.path === "/email-otp/request-password-reset") {
          const wait = await codeCooldown(
            "forget-password",
            String(body.email ?? "").toLowerCase(),
          );
          if (wait > 0) throw tooSoon(wait);
          return;
        }
        if (ctx.path === "/email-otp/check-verification-otp" && body.type !== "forget-password") {
          throw new APIError("BAD_REQUEST", { message: "Not supported." });
        }

        // Reset: the new password must differ from the current one (checked
        // only once the code is known to be right, so it reveals nothing).
        if (ctx.path === "/email-otp/reset-password") {
          const email = String(body.email ?? "").toLowerCase();
          const otp = String(body.otp ?? "");
          const password = String(body.password ?? "");
          const row = await getDb().verification.findFirst({
            where: { identifier: `forget-password-otp-${email}` },
            orderBy: { createdAt: "desc" },
          });
          if (!row || row.expiresAt.getTime() <= Date.now()) return;
          const cut = row.value.lastIndexOf(":");
          const stored = cut === -1 ? row.value : row.value.slice(0, cut);
          const attempts = cut === -1 ? 0 : Number(row.value.slice(cut + 1)) || 0;
          if (attempts >= AUTH_CONFIG.maxOtpAttempts || !otpMatches(otp, stored, "email-otp"))
            return;
          const user = await getDb().user.findUnique({
            where: { email },
            select: { accounts: { select: { providerId: true, password: true } } },
          });
          const current = user?.accounts.find((a) => a.providerId === "credential")?.password;
          if (current && (await ctx.context.password.verify({ hash: current, password }))) {
            throw new APIError("BAD_REQUEST", {
              code: "SAME_PASSWORD",
              message: "Choose a password different from your current password.",
            });
          }
          return;
        }

        // Sign-up: check the username, and replace an earlier sign-up for this
        // email that was never verified (Ru'sAuth does the same), so nobody
        // can hold an address or a username they don't own.
        if (ctx.path === "/sign-up/email") {
          const email = String(body.email ?? "")
            .trim()
            .toLowerCase();
          const db = getDb();
          const stale = new Date(Date.now() - AUTH_CONFIG.unverifiedUserTtlMinutes * 60_000);

          const existing = email
            ? await db.user.findUnique({
                where: { email },
                select: { id: true, emailVerified: true },
              })
            : null;
          if (existing && !existing.emailVerified) {
            const wait = await codeCooldown("email-verification", email);
            if (wait > 0) throw tooSoon(wait);
            await db.user.delete({ where: { id: existing.id } });
          }

          if (body.username === undefined || body.username === "") return;
          const username = normalizeUsername(String(body.username));
          const problem = usernameProblem(username);
          if (problem) throw new APIError("BAD_REQUEST", { message: `Username: ${problem}` });
          const holder = await db.user.findUnique({
            where: { username },
            select: { id: true, emailVerified: true, createdAt: true },
          });
          if (holder) {
            if (!holder.emailVerified && holder.createdAt < stale) {
              await db.user.delete({ where: { id: holder.id } });
            } else {
              throw new APIError("BAD_REQUEST", {
                message: "That username is taken. Try another.",
              });
            }
          }
          return { context: { body: { ...body, username } } };
        }

        // The username is changed only on the account page, which checks it.
        // (Hook results are merged into the request, so refuse rather than strip.)
        if (ctx.path === "/update-user" && body.username !== undefined) {
          throw new APIError("BAD_REQUEST", {
            message: "Change your username on the account page.",
          });
        }

        if (ctx.path !== "/sign-in/email") return;

        // The sign-in form takes an email, a username or a UID. Swap a username
        // or UID for the account's email; unknown names become an address that
        // matches nobody, so the reply is the same as a wrong password.
        const typed = String(body.email ?? "").trim();
        const kind = identifierKind(typed);
        let email = typed.toLowerCase();
        if (typed && kind !== "email") {
          const where =
            kind === "uid" ? { uid: normalizeUid(typed) } : { username: normalizeUsername(typed) };
          const found = await getDb().user.findUnique({ where, select: { email: true } });
          email = found?.email ?? "no-account@invalid.invalid";
        }

        // An account that only uses Google has no password (Ru'sAuth's message).
        const owner = await getDb().user.findUnique({
          where: { email },
          select: { accounts: { select: { providerId: true, password: true } } },
        });
        if (
          owner &&
          !hasPassword(owner.accounts) &&
          owner.accounts.some((a) => a.providerId === "google")
        ) {
          throw new APIError("FORBIDDEN", {
            code: "USE_GOOGLE",
            message: "This account uses Google sign-in. Please continue with Google.",
          });
        }

        if (email !== typed) return { context: { body: { ...body, email } } };
      }),
      after: createAuthMiddleware(async (ctx) => {
        // Right password, unverified email: tell the page which email to send
        // the code to (the person typed a username or ID, perhaps). Only
        // reached after the password was checked.
        if (ctx.path !== "/sign-in/email") return;
        const returned = ctx.context.returned as { body?: { code?: string } } | undefined;
        if (returned instanceof APIError && returned.body?.code === "EMAIL_NOT_VERIFIED") {
          const email = String((ctx.body as { email?: unknown })?.email ?? "").toLowerCase();
          throw new APIError("FORBIDDEN", {
            code: "EMAIL_NOT_VERIFIED",
            message: "Please verify your email to finish signing in.",
            email,
          });
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (user.emailVerified && isAdminEmail(user.email)) {
              return { data: { ...user, role: "admin" } };
            }
          },
          // Google accounts are verified straight away, so they get the
          // "account created" email now; email sign-ups get it after the code.
          after: async (user) => {
            if (!user.emailVerified) return;
            later(async () => {
              const row = await getDb().user.findUnique({
                where: { id: user.id },
                select: { name: true, email: true, uid: true },
              });
              if (row) await sendAccountCreated(row);
            });
          },
        },
        update: {
          // Founders listed in ADMIN_EMAILS become admins once their email is
          // confirmed (by code, by Google or by a password reset).
          after: async (user) => {
            const u = user as { id: string; email: string; emailVerified: boolean; role?: string };
            if (u.emailVerified && u.role !== "admin" && isAdminEmail(u.email)) {
              await getDb().user.update({ where: { id: u.id }, data: { role: "admin" } });
            }
          },
        },
      },
      account: {
        create: {
          // Google signing in to an account whose email was never confirmed:
          // the email's real owner takes it over, and the password chosen by
          // whoever made the account is removed (Ru'sAuth's "takeover").
          before: async (account) => {
            if (account.providerId !== "google") return;
            const db = getDb();
            const user = await db.user.findUnique({
              where: { id: account.userId },
              select: { emailVerified: true, email: true },
            });
            if (user && !user.emailVerified) {
              await db.account.deleteMany({
                where: { userId: account.userId, providerId: "credential" },
              });
              await db.verification.deleteMany({
                where: { identifier: { endsWith: `-otp-${user.email}` } },
              });
            }
          },
        },
      },
      session: {
        create: {
          // Sign-in history for the account page.
          after: async (session) => {
            try {
              await recordSession(session);
            } catch (e) {
              console.error("[auth] could not record session history:", e);
            }
          },
        },
      },
    },
    plugins: [
      // 6-digit codes by email, for verifying a new account and for resetting
      // a password. Stored as a keyed hash; 5 minutes; 5 tries.
      emailOTP({
        otpLength: 6,
        expiresIn: AUTH_CONFIG.otpExpiryMinutes * 60,
        allowedAttempts: AUTH_CONFIG.maxOtpAttempts,
        storeOTP: { hash: async (otp) => hashOtp(otp, "email-otp") },
        disableSignUp: true,
        overrideDefaultEmailVerification: true,
        rateLimit: { window: 60, max: 5 },
        async sendVerificationOTP({ email, otp, type }) {
          if (type === "email-verification") {
            await sendVerifyAccount(email, otp);
            return;
          }
          if (type === "forget-password") {
            // Only accounts with a password can reset it; a Google-only
            // account adds one from its account page instead. The page's
            // reply is the same either way.
            const user = await getDb().user.findUnique({
              where: { email },
              select: { accounts: { select: { providerId: true, password: true } } },
            });
            if (user && hasPassword(user.accounts)) await sendPasswordReset(email, otp);
          }
        },
      }),
      nextCookies(),
    ],
  });
}

type Auth = ReturnType<typeof createAuth>;
const globalForAuth = globalThis as unknown as { __cavalryAuth?: Auth };

/** Lazily created so modules can import it without opening a database connection. */
export function getAuth(): Auth {
  if (!globalForAuth.__cavalryAuth) globalForAuth.__cavalryAuth = createAuth();
  return globalForAuth.__cavalryAuth;
}

export const googleSignInEnabled = Boolean(
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
);
