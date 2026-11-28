"use client";

// Ported from Ru'sAuth (src/app/(forms)/otp-verification/OTPClient.tsx). One
// page for every emailed code: confirming a new account's email, and
// resetting a forgotten password. (Adding or changing a password while signed
// in has its own page under /account/password.)

import { Password, Refresh } from "@mynaui/icons-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useToastStore } from "@/components/toast/toast-store";
import { AUTH_CONFIG } from "@/lib/auth-config";
import { authClient } from "@/lib/auth-client";
import { broadcastAuth } from "./auth-channel";
import {
  clearAuthFlow,
  codeErrorMessage,
  readAuthFlow,
  writeAuthFlow,
  type AuthFlow,
} from "./auth-flow";
import { IconField } from "./form-fields";
import { linkClass, primaryButtonClass, secondaryButtonClass } from "./form-styles";

const OTP_LENGTH = 6;

export function OtpClient() {
  const router = useRouter();
  const addToast = useToastStore((s) => s.addToast);
  const [flow, setFlow] = useState<AuthFlow | null | undefined>(undefined);
  const [isPending, setIsPending] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [cooldown, setCooldown] = useState<number>(AUTH_CONFIG.otpResendCooldownSeconds);

  useEffect(() => {
    // sessionStorage is only readable in the browser, after the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFlow(readAuthFlow());
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  if (flow === undefined) return <p className="py-8 text-center text-sm">Loading…</p>;
  if (flow === null) return <RestartNotice />;
  const { email } = flow;
  const verifying = flow.purpose === "verify-account";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending || isResending || !flow) return;
    const otp = String(new FormData(event.currentTarget).get("otp") ?? "").trim();
    if (!/^\d{6}$/.test(otp)) return addToast("Enter a valid six-digit code.", "error");

    setIsPending(true);
    try {
      if (flow.purpose === "verify-account") {
        const result = await authClient.emailOtp.verifyEmail({ email, otp });
        if (result.error) {
          addToast(codeErrorMessage(result.error), "error");
          return;
        }
        clearAuthFlow();
        broadcastAuth({ type: "login" });
        addToast("Account verified successfully. You are now signed in.", "success");
        const next = flow.next ?? "/";
        router.replace(`/welcome?next=${encodeURIComponent(next)}`);
        router.refresh();
        return;
      }

      const result = await authClient.emailOtp.checkVerificationOtp({
        email,
        otp,
        type: "forget-password",
      });
      if (result.error) {
        addToast(codeErrorMessage(result.error), "error");
        return;
      }
      writeAuthFlow({ purpose: "password-reset", email, otp });
      addToast("Code verified. You can now set a new password.", "success");
      router.replace("/new-password");
    } finally {
      setIsPending(false);
    }
  }

  async function handleResend() {
    if (isPending || isResending || cooldown > 0 || !flow) return;
    setIsResending(true);
    try {
      const result =
        flow.purpose === "verify-account"
          ? await authClient.emailOtp.sendVerificationOtp({ email, type: "email-verification" })
          : await authClient.emailOtp.requestPasswordReset({ email });
      if (result.error) {
        const retry = Number((result.error as { retryAfter?: unknown }).retryAfter);
        if (Number.isFinite(retry) && retry > 0) setCooldown(retry);
        addToast(codeErrorMessage(result.error), "error");
        return;
      }
      addToast("A new code is on its way.", "success");
      setCooldown(AUTH_CONFIG.otpResendCooldownSeconds);
    } finally {
      setIsResending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <p className="text-muted text-sm leading-relaxed" data-testid="otp-intro">
        {verifying ? (
          <>
            We sent a 6-digit code to{" "}
            <span className="text-ink font-medium break-all">{email}</span>. Enter it to confirm
            your email. It expires in {AUTH_CONFIG.otpExpiryMinutes} minutes.
          </>
        ) : (
          <>
            If <span className="text-ink font-medium break-all">{email}</span> has an account with a
            password, we sent it a 6-digit code. Check your inbox or spam folder.
          </>
        )}
      </p>
      <IconField
        icon={Password}
        label={verifying ? "Verification code" : "Reset code"}
        inputClassName="tracking-wider"
        type="text"
        name="otp"
        placeholder="Enter 6-digit code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={OTP_LENGTH}
        required
        onInput={(e) => {
          e.currentTarget.value = e.currentTarget.value.replace(/\D/g, "").slice(0, OTP_LENGTH);
        }}
      />
      <button
        type="submit"
        disabled={isPending || isResending}
        className={`mt-1 ${primaryButtonClass}`}
      >
        <span className="leading-none">
          {isPending ? "Verifying…" : verifying ? "Verify email" : "Verify code"}
        </span>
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
        <Link href={verifying ? "/registration" : "/forgot-password"} className={linkClass}>
          Use a different email
        </Link>
      </div>
    </form>
  );
}

/** Ru'sAuth's RestartFlowLink: a later step opened without the earlier ones. */
export function RestartNotice() {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted text-sm leading-relaxed">
        This step needs the email you started with. Please start again.
      </p>
      <Link href="/forgot-password" className={primaryButtonClass}>
        Start again
      </Link>
      <p className="text-muted text-center text-sm">
        Verifying a new account?{" "}
        <Link href="/login" className={linkClass}>
          Log in
        </Link>{" "}
        and we&apos;ll send you a new code.
      </p>
    </div>
  );
}
