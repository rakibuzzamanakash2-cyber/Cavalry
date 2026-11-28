import { At, Calendar, Clock4, Hash, Key, Mail, ShieldCheck, User } from "@mynaui/icons-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ComponentType, ReactNode } from "react";
import { Suspense } from "react";
import { ArticleSkeleton } from "@/components/article-skeleton";
import { PageHeader } from "@/components/page-header";
import { ui } from "@/components/ui";
import { YourAccess } from "@/components/your-access";
import { getMyApplications } from "@/data/applications";
import { statusLabel } from "@/lib/applications";
import { getDb } from "@/lib/db";
import { isMemberRole, roleLabel } from "@/lib/roles";
import { getLastLogin, getSessionHistory } from "@/lib/session-history";
import { requireUser } from "@/lib/session";
import { ProfileActions } from "./profile-actions";
import { SessionHistory } from "./session-history";
import { UsernameForm } from "./username-form";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

// Depends on who is signed in.
export const instant = false;

// The profile page, laid out like Ru'sAuth's (ProfileOverview +
// SessionHistory): details, Logout / Delete account / password, username,
// membership, and every device signed in to the account.
export default function AccountPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6">
      <PageHeader eyebrow="Account" title="Your account">
        Your ID never changes. You can log in with your ID, your email or a username you choose.
      </PageHeader>
      <Suspense fallback={<ArticleSkeleton narrow />}>
        <AccountDetails />
      </Suspense>
    </div>
  );
}

function formatDate(value: string | null, withTime = false) {
  if (!value) return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
    timeZone: "Asia/Dhaka",
  }).format(date);
}

function Detail({
  icon: Icon,
  label,
  children,
  testId,
}: {
  icon: ComponentType<{ size?: number; stroke?: number }>;
  label: string;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <div className="border-line flex min-w-0 items-stretch gap-3 border p-3.5 sm:p-4">
      <div className="border-line text-primary flex shrink-0 items-center justify-center self-stretch border px-3">
        <Icon size={20} stroke={1.5} />
      </div>
      <dl className="min-w-0 self-center">
        <dt className="text-muted text-xs font-medium">{label}</dt>
        <dd className="mt-1 text-sm leading-5 font-medium break-words" data-testid={testId}>
          {children}
        </dd>
      </dl>
    </div>
  );
}

async function AccountDetails() {
  const user = await requireUser("/account");
  const member = isMemberRole(user.role);
  const db = getDb();
  const [row, accounts, lastLogin, sessions, latest] = await Promise.all([
    db.user.findUnique({ where: { id: user.id }, select: { createdAt: true } }),
    db.account.findMany({
      where: { userId: user.id },
      select: { providerId: true, password: true },
    }),
    getLastLogin(user.id),
    getSessionHistory(user.id, user.sessionId),
    member ? Promise.resolve(undefined) : getMyApplications().then((a) => a[0]),
  ]);
  const hasPassword = accounts.some((a) => a.providerId === "credential" && Boolean(a.password));
  const hasGoogle = accounts.some((a) => a.providerId === "google");
  const methods = [hasPassword && "Email and password", hasGoogle && "Google"]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="grid gap-10 py-10 sm:py-14 lg:grid-cols-12 lg:gap-12">
      <div className="min-w-0 space-y-8 lg:col-span-8">
        <section
          aria-labelledby="details"
          className="border-line flex flex-col gap-5 border p-5 sm:p-8"
        >
          <h2 id="details" className="border-line border-b pb-4 text-2xl">
            User details
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Detail icon={User} label="Name">
              {user.name}
            </Detail>
            <Detail icon={Hash} label="Account ID" testId="account-uid">
              <span className="font-mono tracking-wide">{user.uid}</span>
            </Detail>
            <Detail icon={Mail} label="Email address">
              {user.email}
            </Detail>
            <Detail icon={At} label="Username">
              {user.username ? `@${user.username}` : <span className="text-muted">Not set</span>}
            </Detail>
            <Detail icon={Clock4} label="Last login">
              {formatDate(lastLogin, true)}
            </Detail>
            <Detail icon={Calendar} label="Account created">
              {formatDate(row?.createdAt.toISOString() ?? null)}
            </Detail>
            <Detail icon={Key} label="Sign-in methods" testId="sign-in-methods">
              {methods || "Not available"}
            </Detail>
            <Detail icon={ShieldCheck} label="Access">
              {roleLabel[user.role]}
            </Detail>
          </div>
          <ProfileActions email={user.email} hasPassword={hasPassword} />
        </section>

        <section className="border-line border p-5 sm:p-8">
          <h2 className="text-2xl">Username</h2>
          <p className="text-muted mt-1 mb-5 text-sm">
            Optional. You can log in with it instead of your email or ID.
          </p>
          <UsernameForm current={user.username} />
        </section>

        <SessionHistory sessions={sessions} />
      </div>

      <aside className="space-y-8 lg:col-span-4">
        <div className="border-line bg-sand/40 border p-5 sm:p-6">
          {member ? (
            <>
              <h2 className="text-2xl">You&apos;re a member</h2>
              <p className="text-muted mt-2 leading-relaxed">
                You can see the research workspace, your projects, the team and datasets.
              </p>
              <Link href="/workspace" className={`${ui.button} mt-5 inline-block`}>
                Open the workspace
              </Link>
            </>
          ) : (
            <>
              <h2 className="text-2xl">Not a member yet</h2>
              {latest ? (
                <p className="mt-2 leading-relaxed" data-testid="application-status">
                  Your application ({latest.field}):{" "}
                  <span className="font-medium">{statusLabel[latest.status]}</span>
                  {latest.status === "pending" ? ". We'll review it soon." : "."}
                </p>
              ) : (
                <p className="text-muted mt-2 leading-relaxed">
                  Members join through an accepted application or an invite link from a project
                  leader. Once you&apos;re in, the research workspace opens up.
                </p>
              )}
              <Link href="/apply" className={`${ui.button} mt-5 inline-block`}>
                {latest ? "See your application" : "Apply to join"}
              </Link>
            </>
          )}
        </div>
        <YourAccess role={user.role} />
      </aside>
    </div>
  );
}
