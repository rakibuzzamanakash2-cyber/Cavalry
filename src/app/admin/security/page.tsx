import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminNav } from "@/components/admin-nav";
import { ArticleSkeleton } from "@/components/article-skeleton";
import { PageHeader } from "@/components/page-header";
import { AUTH_CONFIG } from "@/lib/auth-config";
import { getDb } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { CleanupButton, RevokeButton } from "./security-client";

export const metadata: Metadata = { title: "Security", robots: { index: false, follow: false } };
export const instant = false;

// Ru'sAuth's admin dashboard, inside CAVALRY's admin area: live numbers,
// recent sign-ins across all accounts (with revoke) and data cleanup.
export default function AdminSecurityPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6">
      <PageHeader eyebrow="Admin" title="Security">
        Accounts, sign-ins and housekeeping. Revoking a session signs that device out within a few
        seconds.
      </PageHeader>
      <AdminNav current="/admin/security" />
      <Suspense fallback={<ArticleSkeleton />}>
        <Dashboard />
      </Suspense>
    </div>
  );
}

function when(d: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Dhaka",
  }).format(d);
}

async function Dashboard() {
  const me = await requireAdmin("/admin/security");
  const db = getDb();
  const now = new Date();
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const [verified, unverified, activeSessions, signIns24h, recent, live] = await Promise.all([
    db.user.count({ where: { emailVerified: true } }),
    db.user.count({ where: { emailVerified: false } }),
    db.session.count({ where: { expiresAt: { gt: now } } }),
    db.sessionHistory.count({ where: { createdAt: { gt: dayAgo } } }),
    db.sessionHistory.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { user: { select: { name: true, email: true, uid: true } } },
    }),
    db.session.findMany({ where: { expiresAt: { gt: now } }, select: { id: true } }),
  ]);
  const active = new Set(live.map((s) => s.id));
  const stats = [
    { label: "Verified accounts", value: verified },
    { label: "Waiting for email verification", value: unverified },
    { label: "Active sessions", value: activeSessions },
    { label: "Sign-ins in the last 24 hours", value: signIns24h },
  ];

  return (
    <div className="space-y-10 py-8">
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <li key={s.label} className="border-line border p-4">
            <p className="font-serif text-3xl" data-testid={`stat-${s.label}`}>
              {s.value}
            </p>
            <p className="text-muted mt-1 text-sm">{s.label}</p>
          </li>
        ))}
      </ul>

      <section aria-labelledby="cleanup" className="border-line border p-5 sm:p-6">
        <h2 id="cleanup" className="text-2xl">
          Data cleanup
        </h2>
        <p className="text-muted mt-2 mb-4 max-w-3xl text-sm leading-relaxed">
          Removes sign-ups that never confirmed their email (older than{" "}
          {AUTH_CONFIG.unverifiedUserTtlMinutes} minutes), expired codes and sessions, old
          rate-limit counters and sign-in history older than 90 days.
        </p>
        <CleanupButton />
      </section>

      <section aria-labelledby="recent">
        <h2 id="recent" className="text-2xl">
          Recent sign-ins
        </h2>
        {recent.length === 0 ? (
          <p className="text-muted mt-4">No sign-ins yet.</p>
        ) : (
          <ul
            className="border-line divide-line mt-4 divide-y border-y"
            data-testid="recent-sign-ins"
          >
            {recent.map((r) => {
              const isActive = !r.endedAt && active.has(r.sessionId);
              const device = r.device === "mobile" || r.device === "tablet" ? "Mobile" : "Desktop";
              const label = `${r.user.name}, ${r.browser ?? "browser"} on ${r.os ?? "unknown system"}`;
              return (
                <li key={r.id} className="grid gap-2 py-3 md:grid-cols-12 md:items-center md:gap-4">
                  <div className="min-w-0 md:col-span-4">
                    <p className="font-medium">{r.user.name}</p>
                    <p className="text-muted truncate text-xs">
                      <span className="font-mono">{r.user.uid}</span> · {r.user.email}
                    </p>
                  </div>
                  <p className="text-muted text-sm md:col-span-4">
                    {r.browser ?? "Unknown browser"} on {r.os ?? "unknown system"} · {device}
                    <br />
                    {r.ipAddress ?? "Unknown IP"}
                  </p>
                  <p className="text-muted text-sm md:col-span-2">{when(r.createdAt)}</p>
                  <div className="md:col-span-2 md:text-right">
                    {r.sessionId === me.sessionId ? (
                      <span className="text-primary text-xs font-medium">You, now</span>
                    ) : isActive ? (
                      <RevokeButton id={r.id} label={label} />
                    ) : (
                      <span className="text-muted text-xs">Revoked / expired</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
