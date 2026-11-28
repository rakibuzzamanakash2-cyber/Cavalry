import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { linkClass, primaryButtonClass } from "@/components/auth/form-styles";
import { grantFor } from "@/lib/password-update";
import { requireUser } from "@/lib/session";
import { SetClient } from "./set-client";

export const metadata: Metadata = { title: "Set password", robots: { index: false } };
export const instant = false;

export default function SetPasswordPage() {
  return (
    <AuthCard title="Set password">
      <Suspense fallback={<p className="py-8 text-center text-sm">Loading…</p>}>
        <Content />
      </Suspense>
    </AuthCard>
  );
}

async function Content() {
  const user = await requireUser("/account");
  const action = await grantFor(user);
  if (!action) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-muted text-sm leading-relaxed">
          Your confirmation has expired or was already used. Start again from your account page.
        </p>
        <Link href="/account" className={primaryButtonClass}>
          Back to your account
        </Link>
        <Link href="/" className={`self-center ${linkClass}`}>
          Home
        </Link>
      </div>
    );
  }
  return <SetClient action={action} />;
}
