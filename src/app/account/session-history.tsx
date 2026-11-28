"use client";

// Ported from Ru'sAuth's SessionHistory: every device signed in to the
// account, newest first. Other active sessions can be revoked one by one or
// all at once; this session ends with Logout.

import { Clock4, Globe, Logout, Mobile, Monitor } from "@mynaui/icons-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { broadcastAuth } from "@/components/auth/auth-channel";
import { useToastStore } from "@/components/toast/toast-store";
import type { HistoryEntry } from "@/lib/session-history";
import { revokeOtherSessions, revokeSession } from "./security-actions";

function formatStartedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Dhaka",
  }).format(date);
}

const revokeClass =
  "border-accent hover:bg-sand flex w-full cursor-pointer items-center justify-center gap-1.5 border px-3 py-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto";

export function SessionHistory({ sessions }: { sessions: HistoryEntry[] }) {
  const router = useRouter();
  const addToast = useToastStore((s) => s.addToast);
  const [busy, setBusy] = useState<string | null>(null);
  const activeOthers = sessions.filter((s) => !s.current && !s.ended).length;

  async function revokeOne(entry: HistoryEntry) {
    if (busy) return;
    setBusy(entry.id);
    const result = await revokeSession(entry.id);
    addToast(result.message, result.ok ? "success" : "error");
    if (result.ok) broadcastAuth({ type: "sessions" });
    setBusy(null);
    router.refresh();
  }

  async function revokeAll() {
    if (busy || activeOthers === 0) return;
    setBusy("all");
    const result = await revokeOtherSessions();
    addToast(result.message, result.ok ? "success" : "error");
    if (result.ok) broadcastAuth({ type: "sessions" });
    setBusy(null);
    router.refresh();
  }

  return (
    <section aria-labelledby="session-history" className="border-line border p-5 sm:p-8">
      <div className="border-line flex flex-col items-start gap-4 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="session-history" className="text-2xl">
            Session history
          </h2>
          <p className="text-muted mt-1 text-sm">Manage devices signed in to your account.</p>
        </div>
        <button
          type="button"
          onClick={revokeAll}
          disabled={busy !== null || activeOthers === 0}
          className={`${revokeClass} sm:px-4 sm:py-2.5 sm:text-sm`}
        >
          <Logout size={18} stroke={1.5} />
          <span className="leading-none">
            {busy === "all" ? "Revoking…" : `Revoke all others (${activeOthers})`}
          </span>
        </button>
      </div>

      {sessions.length === 0 ? (
        <p className="text-muted py-8 text-center text-sm">No session history found.</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3" data-testid="session-list">
          {sessions.map((s) => (
            <li
              key={s.id}
              className={`flex flex-col justify-between gap-3 border p-3 sm:flex-row sm:items-stretch sm:gap-4 sm:p-4 ${
                s.current ? "border-primary bg-sand/40" : "border-line"
              }`}
            >
              <div className="flex min-w-0 flex-1 items-stretch gap-3 sm:gap-4">
                <div className="border-line text-muted flex shrink-0 items-center justify-center self-stretch border px-3 sm:px-4">
                  {s.device === "mobile" ? (
                    <Mobile size={22} stroke={1.5} />
                  ) : (
                    <Monitor size={22} stroke={1.5} />
                  )}
                </div>
                <div className="flex min-w-0 flex-col justify-center py-0.5">
                  <h3 className="text-ink font-sans text-sm font-semibold break-words">
                    {s.browser} on {s.os} · {s.device === "mobile" ? "Mobile" : "Desktop"}
                  </h3>
                  <div className="text-muted mt-2 flex flex-col gap-1.5 text-xs">
                    <span className="flex items-center gap-1.5 break-all">
                      <Globe size={14} stroke={1.5} className="shrink-0" />
                      {s.ip}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Clock4 size={14} stroke={1.5} className="shrink-0" />
                      <time dateTime={s.startedAt}>{formatStartedAt(s.startedAt)}</time>
                    </span>
                  </div>
                </div>
              </div>
              <div className="flex w-full shrink-0 items-center sm:w-auto sm:justify-end">
                {s.current ? (
                  <span className="border-primary text-primary w-full border px-3 py-2 text-center text-xs font-medium sm:w-auto">
                    Current session
                  </span>
                ) : s.ended ? (
                  <span className="border-line text-muted w-full border px-3 py-2 text-center text-xs sm:w-auto">
                    Revoked / expired
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void revokeOne(s)}
                    className={revokeClass}
                  >
                    <Logout size={15} stroke={1.5} />
                    {busy === s.id ? "Revoking…" : "Revoke"}
                    <span className="sr-only">
                      {" "}
                      {s.browser} on {s.os}, signed in {formatStartedAt(s.startedAt)}
                    </span>
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
