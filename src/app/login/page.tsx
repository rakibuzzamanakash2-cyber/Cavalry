import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { LoginClient } from "@/components/auth/login-client";
import { googleSignInEnabled } from "@/lib/auth";
import { redirect } from "next/navigation";
import { safeNext } from "@/lib/safe-redirect";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Login", robots: { index: false } };

// Ported from Ru'sAuth (src/app/(forms)/login/page.tsx).
export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <AuthCard title="Login">
      <Suspense fallback={<p className="py-8 text-center text-sm">Loading…</p>}>
        <LoginForm searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}

async function LoginForm({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const next = safeNext((await searchParams).next);
  // Already signed in (Ru'sAuth answers "You are already signed in").
  if (await getCurrentUser()) redirect(next === "/" ? "/account" : next);
  return <LoginClient next={next} googleEnabled={googleSignInEnabled} />;
}
