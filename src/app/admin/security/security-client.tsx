"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useToastStore } from "@/components/toast/toast-store";
import { ui } from "@/components/ui";
import { adminRevokeSession, cleanUpData } from "./actions";

export function CleanupButton() {
  const router = useRouter();
  const addToast = useToastStore((s) => s.addToast);
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className={ui.button}
      onClick={async () => {
        setBusy(true);
        const result = await cleanUpData();
        addToast(result.message, result.ok ? "success" : "error");
        setBusy(false);
        router.refresh();
      }}
    >
      {busy ? "Cleaning up…" : "Clean up data"}
    </button>
  );
}

export function RevokeButton({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const addToast = useToastStore((s) => s.addToast);
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className="border-accent hover:bg-sand border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50"
      onClick={async () => {
        setBusy(true);
        const result = await adminRevokeSession(id);
        addToast(result.message, result.ok ? "success" : "error");
        setBusy(false);
        router.refresh();
      }}
    >
      {busy ? "Revoking…" : "Revoke"}
      <span className="sr-only"> {label}</span>
    </button>
  );
}
