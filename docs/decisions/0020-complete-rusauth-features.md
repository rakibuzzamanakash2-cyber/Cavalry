# ADR 0020 — The rest of Ru'sAuth: verification, passwords, sessions, deletion

- Status: Accepted (extends ADR 0018)
- Date: 2026-11-28
- Deciders: Rakib, Rubayet

## Context

ADR 0018 brought in Ru'sAuth's login and sign-up pages but not its other features. An audit of the live login found real gaps: anyone could sign up with someone else's email (and that person got an "account created" email), signed-in people could open the login and sign-up forms, the account page had no logout, delete, password or device controls, a logout in one tab left other tabs signed in, and the header said "Sign in" while the page said "Login". Rubayet's [Ru'sAuth](https://github.com/rubayet-off/Ru-sAuth) has all of these. We wanted every Ru'sAuth feature except profile photos.

## Decision

Better Auth stays the engine (accounts, roles and invites are unchanged). Ru'sAuth's behaviour is reproduced on top of it, with its numbers (`src/lib/auth-config.ts`): codes 6 digits, 5 minutes, 5 tries, one per minute; 10-day sessions; unverified sign-ups replaceable after 30 minutes.

- **Email verification.** A new email account must enter the emailed code before it can log in; entering it signs the person in and shows the welcome page, and only then is the "account created" email sent. Logging in to an unverified account with the right password sends a code and opens the code page. Signing up again with an unverified email replaces the earlier sign-up (after the one-minute cooldown). Signing up with an email that already has an account gets the same reply as a new one, and the owner is emailed instead, so the form can't be used to find accounts. Google sign-in on an unverified email takes the account over and removes the password its creator set. Accounts that existed before this change are treated as verified.
- **Codes** are stored as an HMAC keyed with the server secret (as in Ru'sAuth), so a leaked table can't be brute-forced offline.
- **Forgot password** keeps its three pages and gains Ru'sAuth's rules: codes go only to accounts that have a password, the new password must differ from the current one, and asking twice within a minute keeps the first code.
- **Add or change password** from the account page: a dialog explains that a code will be emailed, the code page confirms it, and the set page saves the new password. The code and the 10-minute grant are tied to the session that asked. Other devices are signed out; this one stays signed in. Google-only accounts use "Add password". Changing the password with the old one (`/change-password`) is switched off so every change goes through the emailed code.
- **Session history.** Every sign-in is recorded (`session_history`: browser, system, device, IP, time). The account page lists them, marks the current one, shows ended ones as "Revoked / expired", and can revoke one session or all others.
- **Logout and deletion.** The account page has Logout and Delete account. Deletion asks first and erases the user with their sessions, applications and memberships. It is refused while the person leads a project, or if they are the only admin.
- **Tabs stay in step.** A logout, deletion or login in one tab is passed to the others. A signed-in tab checks its session every 15 seconds while visible and when it comes back into view, so a revoked device signs itself out.
- **Login rules.** Signed-in people are sent past the login, sign-up and forgot-password pages. An account that only uses Google is told to continue with Google. Sign-in and sign-up allow 20 requests per 20 minutes per visitor.
- **Admin → Security** (Ru'sAuth's admin dashboard): counts, the last 50 sign-ins across all accounts with revoke, and data cleanup (stale unverified sign-ups, expired codes and sessions, old rate-limit counters, history older than 90 days). Admin stays a role, so several people can be admins.
- The header and account menu say **Login** and **Logout**, matching the pages.

## Consequences

- **Email is now required for sign-up.** Without `EMAIL_USER` and `EMAIL_PASS` set, new accounts can't receive their code and can't finish signing up.
- Session history starts from this release; earlier sign-ins aren't listed.
- Tests confirm emails through `.mail-outbox`, and the local test database runs in UTC, like production.
