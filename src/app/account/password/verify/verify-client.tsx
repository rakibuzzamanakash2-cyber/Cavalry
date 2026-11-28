"use client";

// Ru'sAuth's OTP page for adding or changing a password while signed in.

import { Password, Refresh } from "@mynaui/icons-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { IconField } from "@/components/auth/form-fields";
import { linkClass, primaryButtonClass, secondaryButtonClass } from "@/components/auth/form-styles";
import { useToastStore } from "@/components/toast/toast-store";
import { AUTH_CONFIG } from "@/lib/auth-config";
import { resendPasswordCode, submitPasswordCode } from "../actions";

export function VerifyClient({
  email,
  action,
  initialWait,
}: {
  email: string;
  action: "add" | "change";
  initialWait: number;
}) {
  const router = useRouter();
  const addToast = useToastStore((s) => s.addToast);
  const [isPending, setIsPending] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [cooldown, setCooldown] = useState(initialWait);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending || isResending) return;
    const otp = String(new FormData(event.currentTarget).get("otp") ?? "").trim();
    if (!/^\d{6}$/.test(otp)) return addToast("Enter a valid six-digit code.", "error");
    setIsPending(true);
    try {
      const result = await submitPasswordCode(otp);
      if (!result.ok) {
        addToast(result.message, "error");
        if (result.restart) router.replace("/account");
        return;
      }
      addToast(result.message, "success");
      router.replace("/account/password/set");
    } finally {
      setIsPending(false);
    }
  }

  async function handleResend() {
    if (isPending || isResending || cooldown > 0) return;
    setIsResending(true);
    try {
      const result = await resendPasswordCode();
      addToast(result.message, result.ok ? "success" : "error");
      if (result.ok) setCooldown(AUTH_CONFIG.otpResendCooldownSeconds);
    } finally {
      setIsResending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <p className="text-muted text-sm leading-relaxed">
        To {action === "add" ? "add a password" : "change your password"}, enter the 6-digit code we
        sent to <span className="text-ink font-medium break-all">{email}</span>. It expires in{" "}
        {AUTH_CONFIG.otpExpiryMinutes} minutes.
      </p>
      <IconField
        icon={Password}
        label="Confirmation code"
        inputClassName="tracking-wider"
        type="text"
        name="otp"
        placeholder="Enter 6-digit code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        required
        onInput={(e) => {
          e.currentTarget.value = e.currentTarget.value.replace(/\D/g, "").slice(0, 6);
        }}
      />
      <button
        type="submit"
        disabled={isPending || isResending}
        className={`mt-1 ${primaryButtonClass}`}
      >
        <span className="leading-none">{isPending ? "Verifying…" : "Verify code"}</span>
      </button>
      <button
        type="button"
        onClick={handleResend}
        disabled={isPending || isResending || cooldown > 0}
        className={secondaryButtonClass}
      >
        <Refresh size={16} stroke={1.5} />
        <span className="leading-none">
          {isResending ? "Resending…" : cooldown > 0 ? `Resend code (${cooldown}s)` : "Resend code"}
        </span>
      </button>
      <div className="mt-2 flex justify-center">
        <Link href="/account" className={linkClass}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
