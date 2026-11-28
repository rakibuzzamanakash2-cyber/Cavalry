import "server-only";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

// Codes are stored as a keyed hash (as in Ru'sAuth's sendOTP.ts): a leaked
// table can't be brute-forced offline, because the key is the server secret.

function key() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set.");
  return secret;
}

export function hashOtp(otp: string, scope = "otp") {
  return createHmac("sha256", key()).update(`${scope}|${otp}`).digest("hex");
}

export function otpMatches(otp: string, storedHash: string, scope = "otp") {
  if (!/^[a-f0-9]{64}$/i.test(storedHash)) return false;
  const a = Buffer.from(hashOtp(otp, scope), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function generateOtp() {
  return randomInt(100000, 1000000).toString();
}

export function isValidOtp(value: unknown): value is string {
  return typeof value === "string" && /^\d{6}$/.test(value);
}
