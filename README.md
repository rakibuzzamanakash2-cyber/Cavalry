# CAVALRY research — website

The public website of CAVALRY research: an independent research group that investigates important problems with rigorous, reproducible methods and turns validated findings into useful tools.

**Research. Develop. Build.**

## Tech stack

| Layer      | Choice                                                                    |
| ---------- | ------------------------------------------------------------------------- |
| Framework  | Next.js 16 (App Router, Cache Components) + TypeScript                    |
| Styling    | Tailwind CSS v4 with brand tokens in `src/app/globals.css`                |
| Database   | PostgreSQL on Neon                                                        |
| ORM        | Prisma 7 (driver adapter `@prisma/adapter-pg`) + Prisma Migrate           |
| Validation | Zod                                                                       |
| Fonts      | Cormorant Garamond (headings), Inter (body), self-hosted                  |
| Hosting    | Vercel                                                                    |
| CI         | GitHub Actions: lint, typecheck, format, migrations, build, browser tests |

Why these choices: see [`docs/decisions/`](docs/decisions/) — ADR 0001 (stack), ADR 0002 (Neon and Prisma), ADR 0003 (access model and auth).

## Getting started

Requirements: Node.js 22+ and a Neon database.

```bash
npm install                  # also generates the Prisma client
cp .env.example .env.local
npm run dev                  # http://localhost:3000
```

### Connecting Neon

1. Create a project at neon.tech in **AWS Asia Pacific (Singapore)**.
2. Click **Connect**. Copy the string with **Connection pooling** on into `DATABASE_URL`, and with it off into `DIRECT_URL`.
3. Create the tables and load the content:

```bash
npm run db:migrate   # applies prisma/migrations
npm run db:seed      # copies src/content into the database (safe to re-run)
```

### Accounts and roles

1. Set `BETTER_AUTH_SECRET` (32+ random characters) and `BETTER_AUTH_URL` in `.env.local`.
2. Put the founders' emails in `ADMIN_EMAILS` (comma-separated).
3. Optional, Google sign-in: create an OAuth client in Google Cloud Console with the redirect URI `<site URL>/api/auth/callback/google`, then set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
4. Email: set `EMAIL_USER` (a Gmail address) and `EMAIL_PASS` (a Gmail App Password). **Required in production**: new accounts confirm their email with a code before they can log in. Locally without them, emails (and codes) are printed in the terminal.
5. Sign up on the site. Founders who sign in with Google become admins automatically; otherwise run `npm run user:role -- you@example.com admin`.

| Role     | Sees                                                         |
| -------- | ------------------------------------------------------------ |
| visitor  | Public overview and finished work                            |
| `user`   | Same, plus `/apply` to apply for a field                     |
| `member` | `/workspace`: every project's title; full details of its own |
| `admin`  | Every project in full, plus `/admin/users` and applications  |

See ADR 0003 for the access rules.

### Projects and teams

Any member can open a project at `/workspace/projects/new` and becomes its team leader. Other members see only the project's title, leader and stage until they are on the team. The leader (or an admin) manages the team at `/workspace/projects/<slug>/team`: add existing members with any role name, change roles, hand over leadership, and create one-time invite links (valid 7 days) for people who are not members yet. Accepting an invite makes the person a member and puts them on the project. Each project has a leader, optional co-leaders and members, and everyone has a role. Co-leaders help run the team; the leader can hand over leadership, also to someone new by invite. Projects start with 5 team slots (up to 10); the leader asks admins for more at `/admin/slot-requests` (ADR 0011). Leaders (and admins) also rate each team member's work on the project, 1–5 stars; the team sees the ratings but cannot change them, and nobody rates themselves. `/workspace/team` lists every member with their projects and an overall rating, the average of their project ratings (ADR 0005). `/workspace/datasets` lists the data we use, what each dataset is for and its GitHub or Drive link; shared datasets are visible to every member, a project's datasets only to its team (ADR 0006). Leaders and admins edit a project's research plan at `/workspace/projects/<slug>/edit`; only admins can mark a project completed, which publishes it on the public site (ADR 0007). Admins write news and manage publications at `/admin/news` and `/admin/publications` (ADR 0008), and edit the public team profiles and open roles at `/admin/team` (ADR 0009). The seed only creates missing content and never overwrites what was edited on the site. After migrating, run `npm run db:seed` once to make the first admin in `ADMIN_EMAILS` the leader of the seeded programme. See ADR 0004.

### Deploying on Vercel

Add `DATABASE_URL` (pooled), `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` and `NEXT_PUBLIC_SITE_URL` (both your real URL), `ADMIN_EMAILS`, and the Google keys if used.

## Scripts

| Command                  | What it does                                      |
| ------------------------ | ------------------------------------------------- |
| `npm run dev`            | Start the dev server                              |
| `npm run build`          | Production build                                  |
| `npm run check`          | Lint + typecheck + format check (run before a PR) |
| `npm run format`         | Format all files with Prettier                    |
| `npm run db:migrate`     | Apply migrations (production / Neon)              |
| `npm run db:migrate:dev` | Create a migration after editing `schema.prisma`  |
| `npm run db:seed`        | Copy `src/content` into the database              |
| `npm run db:status`      | Show which migrations are applied                 |
| `npm run db:studio`      | Browse the database in Prisma Studio              |

## Browser tests

`e2e/` holds Playwright tests that run against the production build: no sideways scroll from 320px phones to desktop in both themes, the home page fitting one screen on laptops, the theme toggle, the mobile menu, and an axe accessibility audit. Run `npm run build` once, then `npm run test:e2e` (first time: `npx playwright install chromium`).

## Deploying to Vercel

1. Import the GitHub repo in Vercel (framework: Next.js). `vercel.json` sets the Singapore region and the build command.
2. Add environment variables (Settings → Environment Variables), for **Production**: `DATABASE_URL` (Neon pooled), `DIRECT_URL` (Neon direct), `BETTER_AUTH_SECRET` (32+ characters), `ADMIN_EMAILS`, and optionally `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, `EMAIL_USER` / `EMAIL_PASS` and `NEXT_PUBLIC_CONTACT_EMAIL`. For **Preview**, use the same keys but point the database at a separate Neon branch.
3. Deploy. Builds apply migrations automatically, production to the live database and previews to the preview database.
4. After the first deploy, run `npm run db:seed` once against production from your machine if the database is new, and add `<your URL>/api/auth/callback/google` to the Google OAuth client.
5. With a custom domain, set `NEXT_PUBLIC_SITE_URL` (and `BETTER_AUTH_URL`) to it and redeploy.

See ADR 0010.

## Project structure

```
src/
  app/            routes, layout, global styles
  components/     shared UI (header, footer, logo, stage tracker)
  content/        research, team, publications and news content (edit here)
  data/           cached data access (database, or content files as fallback)
  generated/      Prisma client (generated, not committed)
  lib/            database client, env validation, site settings
prisma/           schema.prisma, migrations (commit these), seed.ts
docs/decisions/   architecture decision records
```

## Brand

The logo files are `public/brand/cavalry-logo.svg` (with tagline) and `public/brand/cavalry-wordmark.svg` (without). `src/components/logo.tsx` draws them as a CSS mask over the text colour, so they recolour with `text-*` classes and both themes. Use `<Logo withTagline={false} />` where space is tight.

Palette — deep teal and ochre on paper, with warm gray and slate blue (ADR 0013), in light and dark themes. Type — Source Serif 4 for headings, Inter for text (ADR 0014). Every account has a permanent ID (CAV00012) and can sign in with its email, username or ID (ADR 0015). Published work has its own page with BibTeX, RIS and Google Scholar tags (ADR 0017). Login and sign-up follow Ru'sAuth, including email verification, password changes by code, session history and account deletion (ADR 0018, 0020). There is a public data catalogue and a newsletter. The theme follows the visitor's system setting until they pick one with the toggle (saved in `localStorage`). Use the semantic Tailwind classes, never raw hex values; both themes are defined only in `src/app/globals.css`.

| Token           | Light     | Dark      | Use                     |
| --------------- | --------- | --------- | ----------------------- |
| `primary`       | `#17140F` | `#EFE7D8` | logo, headings, buttons |
| `accent`        | `#6E1F28` | `#CC6B74` | rules, hover states     |
| `accent-strong` | `#5A1820` | `#E0959B` | small text and links    |
| `surface`       | `#F4EEE3` | `#13110D` | page background         |
| `sand`          | `#E9E0CF` | `#1F1B16` | panels, callouts        |
| `ink`           | `#17140F` | `#E9E1D2` | body text               |
| `muted`         | `#6A6155` | `#A1978A` | captions, metadata      |
| `line`          | `#C9BCA5` | `#4A4238` | borders                 |
