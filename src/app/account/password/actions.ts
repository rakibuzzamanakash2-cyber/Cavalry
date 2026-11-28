"use server";

import { allowFormSubmission } from "@/lib/form-rate-limit";
import { isValidOtp } from "@/lib/otp";
import {
  setPasswordWithGrant,
  startPasswordUpdate,
  verifyPasswordCode,
} from "@/lib/password-update";
import { getCurrentUser } from "@/lib/session";

export type StepResult = { ok: boolean; message: string; restart?: boolean };

const SESSION_ENDED = "Your session has expired. Please log in again.";

/** Step 2: check the emailed code. */
export async function submitPasswordCode(otp: string): Promise<StepResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: SESSION_ENDED, restart: true };
  if (!isValidOtp(otp)) return { ok: false, message: "Enter a valid six-digit code." };
  if (!(await allowFormSubmission("password-code", 20, 20 * 60))) {
    return { ok: false, message: "Too many requests. Please wait a few minutes and try again." };
  }
  return verifyPasswordCode(user, otp);
}

/** Send the code again (after the cooldown). */
export async function resendPasswordCode(): Promise<StepResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: SESSION_ENDED, restart: true };
  if (!(await allowFormSubmission("password-update", 20, 20 * 60))) {
    return { ok: false, message: "Too many requests. Please wait a few minutes and try again." };
  }
  const result = await startPasswordUpdate(user);
  return { ok: result.ok, message: result.message };
}

/** Step 3: save the new password. */
export async function submitNewPassword(
  newPassword: string,
  confirmPassword: string,
): Promise<StepResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: SESSION_ENDED, restart: true };
  if (typeof newPassword !== "string" || typeof confirmPassword !== "string") {
    return { ok: false, message: "Both password fields are required." };
  }
  const result = await setPasswordWithGrant(user, newPassword, confirmPassword);
  return {
    ok: result.ok,
    message: result.message,
    restart: "restart" in result ? result.restart : undefined,
  };
}
