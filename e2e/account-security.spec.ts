import { expect, type BrowserContext, type Page } from "@playwright/test";
import pg from "pg";
import {
  PASSWORD,
  codeFromMail,
  mailTo,
  openProject,
  signedInContext,
  test,
  uniqueEmail,
  visitorHeaders,
} from "./helpers";

// Account security from Ru'sAuth (ADR 0020): add or change a password by
// emailed code, session history and revoking, logout, permanent deletion,
// the admin security page and 10-day sessions.

let pool: pg.Pool | undefined;
function sql(text: string, values: unknown[] = []) {
  pool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  return pool.query(text, values);
}

const NEW_PASSWORD = "fresh-password-2026";

/** Log in to an existing account from a fresh context (another "device"). */
async function anotherDevice(
  browser: import("@playwright/test").Browser,
  email: string,
  password = PASSWORD,
) {
  const context = await browser.newContext({ extraHTTPHeaders: visitorHeaders() });
  const res = await context.request.post("/api/auth/sign-in/email", {
    data: { email, password },
    headers: { origin: process.env.BETTER_AUTH_URL ?? "http://localhost:3100" },
  });
  expect(res.ok()).toBe(true);
  return context;
}

async function startPasswordFlow(page: Page, label: "Change password" | "Add password") {
  await page.goto("/account");
  await page.getByRole("button", { name: label }).click();
  const dialog = page.getByRole("dialog", { name: label });
  await expect(dialog).toContainText("We will send a code to your email");
  await dialog.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL((u) => u.pathname === "/account/password/verify");
}

async function signedOut(context: BrowserContext) {
  const res = await context.request.get("/api/auth/get-session");
  return (await res.json()) === null;
}

test.describe("change or add a password by code", () => {
  test("changing the password needs the emailed code and signs out other devices only", async ({
    browser,
  }) => {
    const { context, email } = await signedInContext(browser, "user");
    const other = await anotherDevice(browser, email);
    const page = await context.newPage();

    await startPasswordFlow(page, "Change password");
    const code = await codeFromMail(email, "Confirm your CAVALRY password change");
    await page.getByLabel("Confirmation code").fill(code === "000000" ? "111111" : "000000");
    await page.getByRole("button", { name: "Verify code" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "Incorrect code. 4 attempts remaining." }),
    ).toBeVisible();
    await page.getByLabel("Confirmation code").fill(code);
    await page.getByRole("button", { name: "Verify code" }).click();
    await page.waitForURL((u) => u.pathname === "/account/password/set");

    // Must differ from the current password.
    await page.getByLabel("New password", { exact: true }).fill(PASSWORD);
    await page.getByLabel("Confirm new password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "different from your current password" }),
    ).toBeVisible();

    await page.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
    await page.getByLabel("Confirm new password", { exact: true }).fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Change password" }).click();
    await page.waitForURL((u) => u.pathname === "/account");
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Password changed successfully. Signed out of 1 other session." }),
    ).toBeVisible();

    // This device stays signed in; the other one was signed out.
    expect(await signedOut(context)).toBe(false);
    expect(await signedOut(other)).toBe(true);
    await expect
      .poll(async () => (await mailTo(email, { wait: 0 })).map((m) => m.subject))
      .toContain("Your CAVALRY password was changed");

    // The grant is used up: the set page asks to start again.
    await page.goto("/account/password/set");
    await expect(page.getByText("Your confirmation has expired or was already used")).toBeVisible();

    // The new password works.
    const check = await anotherDevice(browser, email, NEW_PASSWORD);
    await check.close();
    await other.close();
    await context.close();
  });

  test("an account that only uses Google can add a password", async ({ browser }) => {
    const { context, email } = await signedInContext(browser, "user");
    await sql(`DELETE FROM account WHERE user_id = (SELECT id FROM "user" WHERE email = $1)`, [
      email,
    ]);
    await sql(
      `INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at)
       SELECT gen_random_uuid()::text, 'google-' || id, 'google', id, now(), now() FROM "user" WHERE email = $1`,
      [email],
    );
    const page = await context.newPage();
    await page.goto("/account");
    await expect(page.getByTestId("sign-in-methods")).toHaveText("Google");

    await startPasswordFlow(page, "Add password");
    const code = await codeFromMail(email, "Confirm adding a password to CAVALRY");
    await page.getByLabel("Confirmation code").fill(code);
    await page.getByRole("button", { name: "Verify code" }).click();
    await page.waitForURL((u) => u.pathname === "/account/password/set");
    await page.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
    await page.getByLabel("Confirm new password", { exact: true }).fill(NEW_PASSWORD);
    await page.getByRole("button", { name: "Add password" }).click();
    await page.waitForURL((u) => u.pathname === "/account");
    await expect(
      page.getByRole("status").filter({ hasText: "Password added successfully." }),
    ).toBeVisible();
    await expect(page.getByTestId("sign-in-methods")).toHaveText("Email and password · Google");
    await expect(page.getByRole("button", { name: "Change password" })).toBeVisible();
    await expect
      .poll(async () => (await mailTo(email, { wait: 0 })).map((m) => m.subject))
      .toContain("A password was added to your CAVALRY account");

    const check = await anotherDevice(browser, email, NEW_PASSWORD);
    await check.close();
    await context.close();
  });

  test("the code is tied to the session that asked for it", async ({ browser }) => {
    const { context, email } = await signedInContext(browser, "user");
    const page = await context.newPage();
    await startPasswordFlow(page, "Change password");
    const code = await codeFromMail(email, "Confirm your CAVALRY password change");

    // Another device of the same account can't use it.
    const other = await anotherDevice(browser, email);
    const op = await other.newPage();
    await op.goto("/account/password/verify");
    await op.getByLabel("Confirmation code").fill(code);
    await op.getByRole("button", { name: "Verify code" }).click();
    await expect(op.getByRole("alert").filter({ hasText: "invalid or expired" })).toBeVisible();
    await other.close();
    await context.close();
  });
});

test.describe("sessions", () => {
  test("lists every device and can revoke one or all others", async ({ browser }) => {
    const { context, email } = await signedInContext(browser, "user");
    const second = await anotherDevice(browser, email);
    const third = await anotherDevice(browser, email);
    const page = await context.newPage();
    await page.goto("/account");

    const list = page.getByTestId("session-list").getByRole("listitem");
    await expect(list).toHaveCount(3);
    await expect(list.filter({ hasText: "Current session" })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Revoke all others (2)" })).toBeEnabled();

    // Revoke one.
    await list
      .filter({ hasNotText: "Current session" })
      .first()
      .getByRole("button", { name: /^Revoke/ })
      .click();
    await expect(
      page.getByRole("status").filter({ hasText: "Session revoked successfully." }),
    ).toBeVisible();
    await expect(list.filter({ hasText: "Revoked / expired" })).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Revoke all others (1)" })).toBeEnabled();

    // Revoke the rest.
    await page.getByRole("button", { name: "Revoke all others (1)" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Signed out of 1 other session." }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Revoke all others (0)" })).toBeDisabled();
    expect(await signedOut(second)).toBe(true);
    expect(await signedOut(third)).toBe(true);
    expect(await signedOut(context)).toBe(false);
    await second.close();
    await third.close();
    await context.close();
  });

  test("a revoked device notices and signs itself out", async ({ browser }) => {
    const { context, email } = await signedInContext(browser, "user");
    const other = await anotherDevice(browser, email);
    const victim = await other.newPage();
    await victim.goto("/account");

    const page = await context.newPage();
    await page.goto("/account");
    await page
      .getByTestId("session-list")
      .getByRole("listitem")
      .filter({ hasNotText: "Current session" })
      .first()
      .getByRole("button", { name: /^Revoke/ })
      .click();
    await expect(page.getByRole("status").filter({ hasText: "Session revoked" })).toBeVisible();

    // Coming back to the tab triggers a check.
    await victim.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(
      victim.getByRole("alert").filter({ hasText: "this session is no longer active" }),
    ).toBeVisible();
    await victim.waitForURL((u) => u.pathname === "/");
    await other.close();
    await context.close();
  });

  test("stay signed in for 10 days", async ({ browser }) => {
    const { context } = await signedInContext(browser, "user");
    const cookie = (await context.cookies()).find((c) => c.name.endsWith("session_token"));
    expect(cookie).toBeTruthy();
    const days = (cookie!.expires - Date.now() / 1000) / 86400;
    expect(days).toBeGreaterThan(9.9);
    expect(days).toBeLessThanOrEqual(10.01);
    await context.close();
  });
});

test.describe("logout and deletion", () => {
  test("Logout on the account page signs out this tab and the others", async ({ browser }) => {
    const { context } = await signedInContext(browser, "user");
    const other = await context.newPage();
    await other.goto("/account");
    const page = await context.newPage();
    await page.goto("/account");
    await page.getByRole("button", { name: "Logout", exact: true }).click();
    await page.waitForURL((u) => u.pathname === "/");
    await expect(
      page.getByRole("status").filter({ hasText: "You have been logged out." }),
    ).toBeVisible();
    await expect(
      other.getByRole("alert").filter({ hasText: "You were signed out in another tab." }),
    ).toBeVisible();
    await other.waitForURL((u) => u.pathname === "/");
    expect(await signedOut(context)).toBe(true);
    await context.close();
  });

  test("Delete account asks first, then erases the account for good", async ({ browser }) => {
    const { context, email } = await signedInContext(browser, "user");
    const page = await context.newPage();
    await page.goto("/account");

    await page.getByRole("button", { name: "Delete account" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Delete account" });
    await expect(dialog).toContainText("Are you sure you want to delete this account?");
    await dialog.getByRole("button", { name: "No" }).click();
    await expect(dialog).toBeHidden();

    await page.getByRole("button", { name: "Delete account" }).click();
    await dialog.getByRole("button", { name: "Yes, delete" }).click();
    await page.waitForURL((u) => u.pathname === "/");
    await expect(page.getByRole("status").filter({ hasText: "permanently deleted" })).toBeVisible();
    expect(await signedOut(context)).toBe(true);
    expect((await sql(`SELECT 1 FROM "user" WHERE email = $1`, [email])).rowCount).toBe(0);

    const visitor = await browser.newContext({ extraHTTPHeaders: visitorHeaders() });
    const res = await visitor.request.post("/api/auth/sign-in/email", {
      data: { email, password: PASSWORD },
      headers: { origin: process.env.BETTER_AUTH_URL ?? "http://localhost:3100" },
    });
    expect(res.status()).toBe(401);
    await visitor.close();
    await context.close();
  });

  test("a project leader can't delete their account until they hand over", async ({ browser }) => {
    const { context } = await signedInContext(browser, "member");
    const page = await context.newPage();
    await openProject(page, `Leader keeps ${Date.now()}`);
    await page.goto("/account");
    await page.getByRole("button", { name: "Delete account" }).click();
    await page
      .getByRole("alertdialog", { name: "Delete account" })
      .getByRole("button", { name: "Yes, delete" })
      .click();
    await expect(
      page.getByRole("alert").filter({ hasText: /You lead Programme \d+/ }),
    ).toBeVisible();
    expect(await signedOut(context)).toBe(false);
    await context.close();
  });
});

test.describe("admin security", () => {
  test("admins see sign-ins, can revoke one, and can clean up stale data", async ({ browser }) => {
    const {
      context: userContext,
      email,
      name,
    } = await signedInContext(browser, "user", {}, `Signer ${Date.now()}`);
    // A sign-up that never confirmed its email, an hour old.
    const stale = uniqueEmail("stale");
    await sql(
      `INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at)
       VALUES (gen_random_uuid()::text, 'Stale Person', $1, FALSE, now() - interval '1 hour', now())`,
      [stale],
    );

    const { context } = await signedInContext(browser, "admin");
    const page = await context.newPage();
    await page.goto("/admin/security");
    await expect(page.getByRole("heading", { level: 1, name: "Security" })).toBeVisible();
    const row = page
      .getByTestId("recent-sign-ins")
      .getByRole("listitem")
      .filter({ hasText: name })
      .first();
    await expect(row).toContainText(email);
    await row.getByRole("button", { name: /^Revoke/ }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Session revoked successfully." }),
    ).toBeVisible();
    expect(await signedOut(userContext)).toBe(true);

    await page.getByRole("button", { name: "Clean up data" }).click();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: /Cleanup complete: removed \d+ unverified account/ }),
    ).toBeVisible();
    expect((await sql(`SELECT 1 FROM "user" WHERE email = $1`, [stale])).rowCount).toBe(0);
    await userContext.close();
    await context.close();
  });

  test("the security page is for admins only", async ({ browser }) => {
    const { context } = await signedInContext(browser, "member");
    const page = await context.newPage();
    await page.goto("/admin/security");
    await page.waitForURL((u) => u.pathname === "/members-only");
    await context.close();
  });
});
