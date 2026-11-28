import type { Metadata } from "next";
import { AuthCard } from "@/components/auth/auth-card";
import { OtpClient } from "@/components/auth/otp-client";

export const metadata: Metadata = { title: "Verification", robots: { index: false } };

// Ru'sAuth's code page: confirms a new account's email or a password reset.
export default function Page() {
  return (
    <AuthCard title="Verification">
      <OtpClient />
    </AuthCard>
  );
}
