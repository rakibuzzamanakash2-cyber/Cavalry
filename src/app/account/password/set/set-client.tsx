"use client";

// Ported from Ru'sAuth (src/app/profile/password/set/PasswordUpdateClient.tsx).

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { broadcastAuth } from "@/components/auth/auth-channel";
import { PasswordField } from "@/components/auth/form-fields";
import { primaryButtonClass } from "@/components/auth/form-styles";
import { useToastStore } from "@/components/toast/toast-store";
import { PASSWORD_MAX_BYTES, PASSWORD_MIN_LENGTH, getPasswordError } from "@/lib/validation";
import { submitNewPassword } from "../actions";

export function SetClient({ action }: { action: "add" | "change" }) {
  const router = useRouter();
  const addToast = useToastStore((s) => s.addToast);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) return;
    const form = new FormData(event.currentTarget);
    const newPassword = String(form.get("newPassword") ?? "");
    const confirmPassword = String(form.get("confirmPassword") ?? "");
    if (!newPassword || !confirmPassword)
      return addToast("Both password fields are required.", "error");
    const problem = getPasswordError(newPassword);
    if (problem) return addToast(problem, "error");
    if (newPassword !== confirmPassword) return addToast("The passwords do not match.", "error");

    setIsPending(true);
    try {
      const result = await submitNewPassword(newPassword, confirmPassword);
      if (!result.ok) {
        addToast(result.message, "error");
        if (result.restart) router.replace("/account");
        return;
      }
      broadcastAuth({ type: "sessions" });
      addToast(result.message, "success");
      router.replace("/account");
      router.refresh();
    } finally {
      setIsPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <p className="text-muted text-sm">
        {action === "add" ? "Choose a password for your account." : "Enter your new password here."}
      </p>
      <div className="flex flex-col gap-4">
        <PasswordField
          name="newPassword"
          label="New password"
          placeholder="Enter new password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          maxLength={PASSWORD_MAX_BYTES}
          showLabel="Show new password"
          hideLabel="Hide new password"
          required
        />
        <PasswordField
          name="confirmPassword"
          label="Confirm new password"
          placeholder="Confirm new password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          maxLength={PASSWORD_MAX_BYTES}
          showLabel="Show confirmation password"
          hideLabel="Hide confirmation password"
          required
        />
      </div>
      <button type="submit" disabled={isPending} className={`mt-2 ${primaryButtonClass}`}>
        <span className="leading-none">
          {isPending ? "Saving…" : action === "add" ? "Add password" : "Change password"}
        </span>
      </button>
      <p className="text-muted mt-1 text-center text-xs leading-relaxed">
        Your other devices will be signed out. This one stays signed in.
      </p>
    </form>
  );
}
