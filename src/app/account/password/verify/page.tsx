import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { passwordActionFor, resendWait } from "@/lib/password-update";
import { requireUser } from "@/lib/session";
import { VerifyClient } from "./verify-client";

export const metadata: Metadata = { title: "Confirm it's you", robots: { index: false } };
export const instant = false;

export default function VerifyPasswordPage() {
  return (
    <AuthCard title="Confirm it's you">
      <Suspense fallback={<p className="py-8 text-center text-sm">Loading…</p>}>
        <Content />
      </Suspense>
    </AuthCard>
  );
}

async function Content() {
  const user = await requireUser("/account");
  const [action, wait] = await Promise.all([passwordActionFor(user.id), resendWait(user.id)]);
  return <VerifyClient email={user.email} action={action} initialWait={wait} />;
}
