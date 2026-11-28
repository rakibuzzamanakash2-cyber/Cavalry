"use client";

// Carries the email (and, for a reset, the checked code) between the code
// pages. Ru'sAuth keeps this in a short-lived cookie; here it lives in this
// tab's sessionStorage and is cleared when the flow finishes.

const KEY = "cavalry-auth-flow";

export type AuthFlow =
  | { purpose: "verify-account"; email: string; next?: string }
  | { purpose: "password-reset"; email: string; otp?: string };

export function readAuthFlow(): AuthFlow | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    if (!v || typeof v.email !== "string") return null;
    if (v.purpose !== "verify-account" && v.purpose !== "password-reset") return null;
    return v as AuthFlow;
  } catch {
    return null;
  }
}

export function writeAuthFlow(flow: AuthFlow) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(flow));
  } catch {
    // Storage blocked: the pages ask the person to start again.
  }
}

export function clearAuthFlow() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {}
}

/** Friendly text for the code errors the server returns. */
export function codeErrorMessage(error: { code?: string; message?: string; status?: number }) {
  switch (error.code) {
    case "INVALID_OTP":
      return "Incorrect code. Check the email and try again.";
    case "OTP_EXPIRED":
      return "The code has expired. Request a new code.";
    case "TOO_MANY_ATTEMPTS":
      return "Too many incorrect attempts. Request a new code.";
    case "SAME_PASSWORD":
    case "OTP_COOLDOWN":
      return error.message ?? "Please wait a moment and try again.";
    default:
      if (error.status === 429) return "Too many requests. Please wait a minute and try again.";
      return error.message ?? "Something went wrong. Please try again.";
  }
}
