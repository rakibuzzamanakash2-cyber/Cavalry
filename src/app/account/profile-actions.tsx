"use client";

// The buttons under "User details", ported from Ru'sAuth's ProfileOverview:
// Logout, Delete account (with a confirmation dialog) and Add or Change
// password (a dialog explains that a code will be emailed).

import { CogFour, Logout, Trash } from "@mynaui/icons-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { broadcastAuth } from "@/components/auth/auth-channel";
import { useToastStore } from "@/components/toast/toast-store";
import { authClient } from "@/lib/auth-client";
import { beginPasswordUpdate, deleteAccount } from "./security-actions";

const dangerButton =
  "border-accent text-ink hover:bg-sand flex flex-1 cursor-pointer items-center justify-center gap-2 border py-3 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50";
const dialogClass =
  "border-line bg-surface text-ink m-auto w-[calc(100%-2rem)] max-w-sm border p-6 shadow-[6px_6px_0_0_var(--color-sand)] backdrop:bg-ink/60";
const primary =
  "bg-primary border-primary text-primary-foreground hover:text-primary w-full cursor-pointer border py-2.5 text-sm font-medium transition-colors hover:bg-transparent disabled:cursor-not-allowed disabled:opacity-60";
const secondary =
  "border-line text-ink hover:border-primary w-full cursor-pointer border py-2.5 text-sm font-medium transition-colors disabled:opacity-60";

export function ProfileActions({ email, hasPassword }: { email: string; hasPassword: boolean }) {
  const router = useRouter();
  const addToast = useToastStore((s) => s.addToast);
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const passwordDialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState<null | "logout" | "delete" | "password">(null);
  const passwordLabel = hasPassword ? "Change password" : "Add password";

  async function handleLogout() {
    if (busy) return;
    setBusy("logout");
    const { error } = await authClient.signOut();
    if (error) {
      addToast("Could not log out. Please try again.", "error");
      setBusy(null);
      return;
    }
    broadcastAuth({ type: "logout", reason: "logout" });
    addToast("You have been logged out.", "success");
    router.replace("/");
    router.refresh();
  }

  async function handleDelete() {
    if (busy) return;
    setBusy("delete");
    const result = await deleteAccount(true);
    if (!result.ok) {
      addToast(result.message, "error");
      setBusy(null);
      deleteDialog.current?.close();
      return;
    }
    deleteDialog.current?.close();
    broadcastAuth({ type: "logout", reason: "deleted" });
    addToast(result.message, "success");
    router.replace(result.redirect ?? "/");
    router.refresh();
  }

  async function handlePassword() {
    if (busy) return;
    setBusy("password");
    const result = await beginPasswordUpdate();
    if (!result.ok) {
      addToast(result.message, "error");
      setBusy(null);
      return;
    }
    passwordDialog.current?.close();
    addToast(result.message, "success");
    router.push(result.redirect ?? "/account/password/verify");
  }

  return (
    <>
      <div className="flex w-full flex-col gap-3 sm:flex-row">
        <button
          type="button"
          disabled={busy !== null}
          onClick={handleLogout}
          className={dangerButton}
        >
          <Logout size={20} stroke={1.5} />
          <span className="leading-none">{busy === "logout" ? "Logging out…" : "Logout"}</span>
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => deleteDialog.current?.showModal()}
          className={dangerButton}
        >
          <Trash size={20} stroke={1.5} />
          <span className="leading-none">Delete account</span>
        </button>
      </div>
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => passwordDialog.current?.showModal()}
        className="text-primary hover:text-accent-strong mx-auto mt-1 flex cursor-pointer items-center gap-2 text-sm font-medium transition-colors disabled:opacity-50"
      >
        <CogFour size={20} />
        <span className="leading-none">{passwordLabel}</span>
      </button>

      <dialog
        ref={passwordDialog}
        aria-labelledby="password-dialog-title"
        className={dialogClass}
        onClick={(e) => {
          if (e.target === e.currentTarget && busy !== "password") e.currentTarget.close();
        }}
      >
        <h2 id="password-dialog-title" className="text-xl">
          {passwordLabel}
        </h2>
        <p className="text-muted mt-3 text-sm leading-relaxed">
          We will send a code to your email{" "}
          <span className="text-ink font-medium break-all">{email}</span> to verify that it&apos;s
          you.
        </p>
        <div className="mt-6 flex flex-col gap-3">
          <button
            type="button"
            disabled={busy === "password"}
            onClick={handlePassword}
            className={primary}
          >
            {busy === "password" ? "Sending…" : "Continue"}
          </button>
          <button
            type="button"
            disabled={busy === "password"}
            onClick={() => passwordDialog.current?.close()}
            className={secondary}
          >
            Cancel
          </button>
        </div>
      </dialog>

      <dialog
        ref={deleteDialog}
        role="alertdialog"
        aria-labelledby="delete-dialog-title"
        aria-describedby="delete-dialog-text"
        className={dialogClass}
        onClick={(e) => {
          if (e.target === e.currentTarget && busy !== "delete") e.currentTarget.close();
        }}
      >
        <h2 id="delete-dialog-title" className="text-xl">
          Delete account
        </h2>
        <p id="delete-dialog-text" className="text-muted mt-3 text-sm leading-relaxed">
          Are you sure you want to delete this account? Your profile, sign-ins, applications and
          project memberships will be erased for good. This can&apos;t be undone.
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row-reverse">
          <button
            type="button"
            disabled={busy === "delete"}
            onClick={handleDelete}
            className="bg-accent-strong border-accent-strong text-primary-foreground w-full cursor-pointer border py-2.5 text-sm font-medium transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {busy === "delete" ? "Deleting…" : "Yes, delete"}
          </button>
          <button
            type="button"
            disabled={busy === "delete"}
            onClick={() => deleteDialog.current?.close()}
            className={secondary}
          >
            No
          </button>
        </div>
      </dialog>
    </>
  );
}
