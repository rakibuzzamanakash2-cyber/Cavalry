"use client";

// Keeps every open tab in step with the session (Ru'sAuth's AuthSync.tsx):
// - a logout, account deletion or login in another tab is followed here;
// - a session revoked from another device or by an admin is noticed (checked
//   every 15 seconds while the tab is visible, and when it comes back into
//   view) and this tab is signed out.

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useToastStore } from "@/components/toast/toast-store";
import { authClient } from "@/lib/auth-client";
import { broadcastAuth, subscribeAuth } from "./auth-channel";

const CHECK_EVERY_MS = 15_000;

export function AuthSync({ signedIn }: { signedIn: boolean }) {
  const router = useRouter();
  const addToast = useToastStore((s) => s.addToast);

  // Tell signed-out tabs when this tab becomes signed in (e.g. after Google).
  useEffect(() => {
    try {
      const key = "cavalry-signed-in";
      const before = sessionStorage.getItem(key);
      if (signedIn && before !== "1") broadcastAuth({ type: "login" });
      sessionStorage.setItem(key, signedIn ? "1" : "0");
    } catch {}
  }, [signedIn]);

  useEffect(() => {
    return subscribeAuth((message) => {
      if (message.type === "logout" && signedIn) {
        addToast(
          message.reason === "deleted"
            ? "This account was deleted in another tab."
            : "You were signed out in another tab.",
          "error",
        );
        router.replace("/");
        router.refresh();
      } else if (message.type === "login" && !signedIn) {
        router.refresh();
      } else if (message.type === "sessions") {
        router.refresh();
      }
    });
  }, [signedIn, router, addToast]);

  useEffect(() => {
    if (!signedIn) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function check() {
      if (stopped || document.visibilityState !== "visible") return;
      const { data, error } = await authClient.getSession();
      if (stopped || error) return; // network trouble: try again later
      if (!data) {
        stopped = true;
        addToast("You were signed out because this session is no longer active.", "error");
        router.replace("/");
        router.refresh();
      }
    }
    function schedule() {
      timer = setTimeout(async () => {
        await check();
        if (!stopped) schedule();
      }, CHECK_EVERY_MS);
    }
    const onWake = () => void check();

    schedule();
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
    window.addEventListener("online", onWake);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
      window.removeEventListener("online", onWake);
    };
  }, [signedIn, router, addToast]);

  return null;
}
