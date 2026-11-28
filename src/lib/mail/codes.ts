import "server-only";
import { AUTH_CONFIG } from "@/lib/auth-config";
import { site } from "@/lib/site";
import { renderEmail } from "./template";
import { sendMail } from "./transporter";

// Code and notice emails, following Ru'sAuth's verifyAccount.ts,
// passwordReset.ts and passwordUpdate.ts with CAVALRY's name and layout.

const MINUTES = AUTH_CONFIG.otpExpiryMinutes;
const FOOTER = "CAVALRY research, Dhaka, Bangladesh. This is an automated email.";

function codeEmail(input: {
  to: string;
  subject: string;
  heading: string;
  intro: string;
  label: string;
  code: string;
  ignore: string;
}) {
  return {
    to: input.to,
    subject: input.subject,
    text: [
      `${input.intro} Your code is ${input.code}.`,
      `It expires in ${MINUTES} minutes. Never share it with anyone.`,
      "",
      input.ignore,
    ].join("\n"),
    html: renderEmail({
      heading: input.heading,
      blocks: [
        { kind: "paragraph", text: input.intro },
        { kind: "code", label: input.label, value: input.code },
        {
          kind: "paragraph",
          text: `The code expires in ${MINUTES} minutes. Never share it with anyone, even someone who says they are from CAVALRY.`,
        },
        { kind: "paragraph", text: input.ignore },
      ],
      footer: FOOTER,
    }),
  };
}

export function verifyAccountEmail(to: string, code: string) {
  return codeEmail({
    to,
    subject: "Verify your CAVALRY account",
    heading: "Verify your email",
    intro: "Enter this code to confirm your email and finish creating your CAVALRY account.",
    label: "YOUR VERIFICATION CODE",
    code,
    ignore: "If you didn't create a CAVALRY account, ignore this email. Nothing will be set up.",
  });
}

export function passwordResetEmail(to: string, code: string) {
  return codeEmail({
    to,
    subject: "Your CAVALRY password reset code",
    heading: "Reset your password",
    intro: "You asked to reset the password for your CAVALRY account.",
    label: "YOUR RESET CODE",
    code,
    ignore:
      "If you didn't ask to reset your password, ignore this email. Your password stays the same.",
  });
}

export function passwordUpdateEmail(to: string, code: string, action: "add" | "change") {
  const add = action === "add";
  return codeEmail({
    to,
    subject: add ? "Confirm adding a password to CAVALRY" : "Confirm your CAVALRY password change",
    heading: add ? "Add a password" : "Change your password",
    intro: add
      ? "You asked to add a password to your CAVALRY account, so you can sign in without Google."
      : "You asked to change the password for your CAVALRY account.",
    label: "YOUR CONFIRMATION CODE",
    code,
    ignore: "If this wasn't you, ignore this email and nothing will change.",
  });
}

/** Sent after a reset, an added password or a changed password. */
export function passwordChangedEmail(
  user: { name: string; email: string },
  how: "reset" | "added" | "changed",
) {
  const first = user.name.split(" ")[0] || "there";
  const what =
    how === "added"
      ? "A password was added to your CAVALRY account."
      : "The password for your CAVALRY account was just changed.";
  const devices =
    how === "reset" ? "Every device was signed out." : "Every other device was signed out.";
  return {
    to: user.email,
    subject:
      how === "added"
        ? "A password was added to your CAVALRY account"
        : "Your CAVALRY password was changed",
    text: [
      `Hi ${first},`,
      "",
      `${what} ${devices}`,
      "",
      `If this was you, there's nothing else to do. If it wasn't, reset your password now at ${site.url}/forgot-password and contact us.`,
    ].join("\n"),
    html: renderEmail({
      heading: how === "added" ? "Password added" : "Your password was changed",
      blocks: [
        { kind: "paragraph", text: `Hi ${first},` },
        { kind: "paragraph", text: `${what} ${devices}` },
        {
          kind: "paragraph",
          text: "If this was you, there's nothing else to do. If it wasn't, reset your password straight away and contact us.",
        },
        { kind: "button", label: "Reset password", href: `${site.url}/forgot-password` },
      ],
      footer: FOOTER,
    }),
  };
}

/** Someone tried to sign up with an email that already has an account. */
export function existingAccountEmail(user: { name: string; email: string }) {
  const first = user.name.split(" ")[0] || "there";
  return {
    to: user.email,
    subject: "You already have a CAVALRY account",
    text: [
      `Hi ${first},`,
      "",
      "Someone tried to create a CAVALRY account with this email address, but you already have one.",
      `If it was you, log in at ${site.url}/login. If you've forgotten your password, reset it at ${site.url}/forgot-password.`,
      "",
      "If it wasn't you, you can ignore this email. Your account hasn't changed.",
    ].join("\n"),
    html: renderEmail({
      heading: "You already have an account",
      blocks: [
        { kind: "paragraph", text: `Hi ${first},` },
        {
          kind: "paragraph",
          text: "Someone tried to create a CAVALRY account with this email address, but you already have one.",
        },
        { kind: "button", label: "Log in", href: `${site.url}/login` },
        {
          kind: "paragraph",
          text: "Forgotten your password? Use \"Forgot password?\" on the login page. If this wasn't you, ignore this email: your account hasn't changed.",
        },
      ],
      footer: FOOTER,
    }),
  };
}

export const sendVerifyAccount = (to: string, code: string) =>
  sendMail(verifyAccountEmail(to, code));
export const sendPasswordReset = (to: string, code: string) =>
  sendMail(passwordResetEmail(to, code));
export const sendPasswordUpdateCode = (to: string, code: string, action: "add" | "change") =>
  sendMail(passwordUpdateEmail(to, code, action));
export const sendPasswordChanged = (
  user: { name: string; email: string },
  how: "reset" | "added" | "changed",
) => sendMail(passwordChangedEmail(user, how));
export const sendExistingAccount = (user: { name: string; email: string }) =>
  sendMail(existingAccountEmail(user));
