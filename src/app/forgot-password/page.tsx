import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthCard } from "@/components/auth/auth-card";
import { ForgotClient } from "@/components/auth/forgot-client";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Forgot password", robots: { index: false } };

// Password reset, step by step as in Ru'sAuth: email, code, new password.
export default function Page() {
  return (
    <AuthCard title="Forgot password">
      <Suspense fallback={<p className="py-8 text-center text-sm">Loading…</p>}>
        <Form />
      </Suspense>
    </AuthCard>
  );
}

async function Form() {
  // Signed in: change the password from the account page instead.
  if (await getCurrentUser()) redirect("/account");
  return <ForgotClient />;
}
