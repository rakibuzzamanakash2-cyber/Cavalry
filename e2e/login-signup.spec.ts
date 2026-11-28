import { expect, type Page } from "@playwright/test";
import {
  PASSWORD,
  codeFromMail,
  getUid,
  mailTo,
  signedInContext,
  test,
  uniqueEmail,
  uniqueUsername,
  verifyEmailOnPage,
  visitorHeaders,
} from "./helpers";
import pg from "pg";

// Login, sign-up and email verification, following Ru'sAuth (ADR 0018, 0020).

const VERIFY = "Verify your CAVALRY account";

let pool: pg.Pool | undefined;
function sql(text: string, values: unknown[] = []) {
  pool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  return pool.query(text, values);
}

async function fillSignUp(page: Page, opts: { name?: string; username: string; email: string }) {
  await page.goto("/registration");
  await page.getByLabel("Full name").fill(opts.name ?? "Wren Welcome");
  await page.getByLabel("Username").fill(opts.username);
  await page.getByLabel("Email", { exact: true }).fill(opts.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign up", exact: true }).click();
}

async function login(page: Page, identifier: string, password = PASSWORD, next = "/account") {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email, username or ID").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
}

test.describe("sign-up with email verification", () => {
  test("a new account confirms its email by code, then is signed in and welcomed", async ({
    browser,
  }) => {
    const context = await browser.newContext({ extraHTTPHeaders: visitorHeaders() });
    const page = await context.newPage();
    const email = uniqueEmail("welcome");
    const username = uniqueUsername("welcome");

    await page.goto("/registration");
    await expect(page.getByRole("heading", { level: 1, name: "Sign up" })).toBeVisible();
    const password = page.getByLabel("Password", { exact: true });
    await password.fill(PASSWORD);
    // Ru'sAuth's show/hide password button.
    await expect(password).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(password).toHaveAttribute("type", "text");

    await fillSignUp(page, { username, email });
    await page.waitForURL((u) => u.pathname === "/otp-verification");
    await expect(
      page.getByRole("status").filter({ hasText: "Check your email for the verification code" }),
    ).toBeVisible();
    await expect(page.getByTestId("otp-intro")).toContainText(email);

    // Not signed in yet, and no "account created" email before verification.
    const [codeMail] = await mailTo(email);
    expect(codeMail.subject).toBe(VERIFY);
    expect((await mailTo(email, { wait: 0 })).map((m) => m.subject)).not.toContain(
      "Your CAVALRY account has been created",
    );
    const res = await context.request.get("/api/auth/get-session");
    expect(await res.json()).toBeNull();

    // A wrong code is refused; the right one signs in and opens the welcome page.
    const code = await codeFromMail(email, VERIFY);
    await page.getByLabel("Verification code").fill(code === "000000" ? "111111" : "000000");
    await page.getByRole("button", { name: "Verify email" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Incorrect code" })).toBeVisible();
    await verifyEmailOnPage(page, email);
    await expect(
      page.getByText("You have successfully created your CAVALRY account"),
    ).toBeVisible();
    const uid = await getUid(email);
    await expect(page.getByTestId("welcome-uid")).toHaveText(uid);

    // Now the "account created" email goes out, with the ID.
    await expect
      .poll(
        async () =>
          (await mailTo(email, { wait: 0 })).find(
            (m) => m.subject === "Your CAVALRY account has been created",
          )?.text ?? "",
      )
      .toContain(uid);

    // The username chosen at sign-up works for login.
    await context.clearCookies();
    await login(page, username);
    await page.waitForURL((u) => u.pathname === "/account");
    await expect(page.getByTestId("account-uid")).toHaveText(uid);
    await context.close();
  });

  test("an unverified account that logs in is sent a code and finishes on the code page", async ({
    browser,
  }) => {
    const context = await browser.newContext({ extraHTTPHeaders: visitorHeaders() });
    const page = await context.newPage();
    const email = uniqueEmail("later");
    const username = uniqueUsername("later");
    await fillSignUp(page, { username, email });
    await page.waitForURL((u) => u.pathname === "/otp-verification");

    // Leave, then come back and log in with the username.
    await context.clearCookies();
    await page.evaluate(() => sessionStorage.clear());
    await login(page, username, PASSWORD, "/workspace");
    await page.waitForURL((u) => u.pathname === "/otp-verification");
    // A code went out less than a minute ago, so no second one yet.
    await expect(
      page.getByRole("status").filter({ hasText: "Please verify your email" }),
    ).toBeVisible();
    expect((await mailTo(email, { wait: 0 })).filter((m) => m.subject === VERIFY)).toHaveLength(1);
    await expect(page.getByRole("button", { name: /Resend code \(\d+s\)/ })).toBeDisabled();

    // The wrong password never reaches the code page.
    await context.clearCookies();
    await login(page, username, "not-my-password");
    await expect(
      page.getByRole("alert").filter({ hasText: /don't match an account/ }),
    ).toBeVisible();

    await login(page, username, PASSWORD, "/workspace");
    await verifyEmailOnPage(page, email);
    // "Continue" goes where they were heading.
    await page.getByRole("link", { name: "Continue" }).click();
    await page.waitForURL((u) => u.pathname === "/members-only");
    await context.close();
  });

  test("signing up again with an unverified email replaces the old sign-up", async ({
    browser,
  }) => {
    const email = uniqueEmail("again");
    const first = await browser.newContext({ extraHTTPHeaders: visitorHeaders() });
    const a = await first.newPage();
    await fillSignUp(a, { username: uniqueUsername("first"), email, name: "First Try" });
    await a.waitForURL((u) => u.pathname === "/otp-verification");

    // Within a minute: asked to wait.
    const second = await browser.newContext({ extraHTTPHeaders: visitorHeaders() });
    const b = await second.newPage();
    await fillSignUp(b, { username: uniqueUsername("second"), email, name: "Second Try" });
    await expect(
      b.getByRole("alert").filter({ hasText: /Please wait \d+ seconds?/ }),
    ).toBeVisible();

    // After the cooldown the earlier, unverified sign-up is replaced.
    await sql(
      `UPDATE verification SET created_at = created_at - interval '2 minutes', updated_at = updated_at - interval '2 minutes' WHERE identifier = $1`,
      [`email-verification-otp-${email}`],
    );
    await fillSignUp(b, { username: uniqueUsername("second"), email, name: "Second Try" });
    await verifyEmailOnPage(b, email);
    await expect(b.getByRole("heading", { name: "Welcome, Second" })).toBeVisible();
    const rows = await sql(`SELECT name FROM "user" WHERE email = $1`, [email]);
    expect(rows.rows).toEqual([{ name: "Second Try" }]);
    await first.close();
    await second.close();
  });

  test("signing up with an email that already has an account emails the owner instead", async ({
    browser,
  }) => {
    const { context: owner, email } = await signedInContext(browser, "user");
    await owner.close();
    const context = await browser.newContext({ extraHTTPHeaders: visitorHeaders() });
    const page = await context.newPage();
    await fillSignUp(page, { username: uniqueUsername("dupe"), email });
    // Same answer as a new account, so the page can't be used to find accounts…
    await page.waitForURL((u) => u.pathname === "/otp-verification");
    // …but no code is sent; the owner is told instead.
    await expect
      .poll(async () => (await mailTo(email, { wait: 0 })).map((m) => m.subject))
      .toContain("You already have a CAVALRY account");
    // Only the code from when the account was first made; none for this attempt.
    expect((await mailTo(email, { wait: 0 })).filter((m) => m.subject === VERIFY)).toHaveLength(1);
    await context.close();
  });

  test("a taken or badly formed username is refused", async ({ browser }) => {
    const { context: taker, email: takerEmail } = await signedInContext(browser, "user");
    const taken = uniqueUsername("taken");
    await sql(`UPDATE "user" SET username = $1 WHERE email = $2`, [taken, takerEmail]);
    await taker.close();

    const context = await browser.newContext({ extraHTTPHeaders: visitorHeaders() });
    const page = await context.newPage();
    for (const [value, message] of [
      [taken, /taken/],
      ["CAV12345", /looks like an account ID/],
    ] as const) {
      await fillSignUp(page, { username: value, email: uniqueEmail("second") });
      await expect(page.getByRole("alert").filter({ hasText: message })).toBeVisible();
      expect(new URL(page.url()).pathname).toBe("/registration");
    }
    await context.close();
  });

  test("the username can't be changed through the auth API", async ({ browser, baseURL }) => {
    const { context, email } = await signedInContext(browser, "user");
    const res = await context.request.post("/api/auth/update-user", {
      data: { username: "sneaky_change", name: "Still Me" },
      headers: { origin: baseURL! },
    });
    expect(res.status()).toBe(400);
    const page = await context.newPage();
    await page.goto("/account");
    await expect(page.getByLabel("Username", { exact: true })).toHaveValue("");
    expect(await getUid(email)).toMatch(/^CAV/);
    await context.close();
  });
});

test.describe("login", () => {
  test("old sign-in and sign-up addresses forward to the new pages", async ({ page }) => {
    await page.goto("/sign-in?next=/workspace");
    await page.waitForURL((u) => u.pathname === "/login");
    expect(new URL(page.url()).searchParams.get("next")).toBe("/workspace");
    await expect(page.getByRole("heading", { level: 1, name: "Login" })).toBeVisible();
    await page.getByRole("link", { name: "Sign up" }).click();
    await page.waitForURL((u) => u.pathname === "/registration");
    expect(new URL(page.url()).searchParams.get("next")).toBe("/workspace");
  });

  test("the header says Login, and signed-in people skip the login and sign-up forms", async ({
    browser,
  }) => {
    const visitor = await browser.newContext({ extraHTTPHeaders: visitorHeaders() });
    const v = await visitor.newPage();
    await v.setViewportSize({ width: 1280, height: 800 });
    await v.goto("/");
    await expect(
      v.getByRole("banner").getByRole("link", { name: "Login", exact: true }),
    ).toBeVisible();
    await visitor.close();

    const { context } = await signedInContext(browser, "user");
    const page = await context.newPage();
    for (const path of ["/login", "/registration", "/forgot-password"]) {
      await page.goto(path);
      await page.waitForURL((u) => u.pathname === "/account");
    }
    await page.goto("/login?next=/apply");
    await page.waitForURL((u) => u.pathname === "/apply");
    await context.close();
  });

  test("an account that only uses Google is told to continue with Google", async ({ browser }) => {
    const { context, email } = await signedInContext(browser, "user");
    await context.close();
    // Make it a Google-only account.
    await sql(`DELETE FROM account WHERE user_id = (SELECT id FROM "user" WHERE email = $1)`, [
      email,
    ]);
    await sql(
      `INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at)
       SELECT gen_random_uuid()::text, 'google-' || id, 'google', id, now(), now() FROM "user" WHERE email = $1`,
      [email],
    );
    const visitor = await browser.newContext({ extraHTTPHeaders: visitorHeaders() });
    const page = await visitor.newPage();
    await login(page, email);
    await expect(
      page.getByRole("alert").filter({ hasText: "This account uses Google sign-in" }),
    ).toBeVisible();
    await visitor.close();
  });

  test("a Google error sent back to the page is shown", async ({ page }) => {
    await page.goto("/login?error=auth_failed");
    await expect(
      page.getByRole("alert").filter({ hasText: "Could not verify your Google account" }),
    ).toBeVisible();
    await page.waitForURL((u) => !u.search.includes("error"));
  });

  test("signing in by emailed code and changing the password with the old one are switched off", async ({
    request,
    baseURL,
  }) => {
    for (const [path, data] of [
      ["/api/auth/sign-in/email-otp", { email: uniqueEmail("x"), otp: "123456" }],
      ["/api/auth/email-otp/send-verification-otp", { email: uniqueEmail("x"), type: "sign-in" }],
      ["/api/auth/change-password", { currentPassword: PASSWORD, newPassword: "something-new-1" }],
    ] as const) {
      const res = await request.post(path, { data, headers: { origin: baseURL! } });
      expect([400, 404], path).toContain(res.status());
    }
  });
});
