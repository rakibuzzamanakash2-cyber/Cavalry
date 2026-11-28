// Timings and limits for sign-in, codes and sessions. Values follow Ru'sAuth
// (github.com/rubayet-off/Ru-sAuth, README "Create the .env file"). Kept free
// of server-only imports so client pages can show the same numbers.

export const AUTH_CONFIG = {
  /** A 6-digit code is valid for this long. */
  otpExpiryMinutes: 5,
  /** Wait this long before another code can be sent for the same purpose. */
  otpResendCooldownSeconds: 60,
  /** Wrong guesses allowed per code. */
  maxOtpAttempts: 5,
  /** An unverified sign-up older than this can be replaced or cleaned up. */
  unverifiedUserTtlMinutes: 30,
  /** After the code is confirmed, the new password must be set within this time. */
  passwordUpdateMinutes: 10,
  /** Sessions last this long and renew while in use ("stay signed in"). */
  sessionDays: 10,
} as const;
