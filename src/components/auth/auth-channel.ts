"use client";

// Tells other tabs about sign-in changes (Ru'sAuth's authChannel.ts), so a
// logout in one tab signs out the rest and a login refreshes them.

export type AuthMessage =
  | { type: "login" }
  | { type: "logout"; reason: "logout" | "deleted" | "revoked" }
  | { type: "sessions" };

const NAME = "cavalry-auth";

export function broadcastAuth(message: AuthMessage) {
  try {
    const channel = new BroadcastChannel(NAME);
    channel.postMessage(message);
    channel.close();
  } catch {
    // Old browsers without BroadcastChannel: other tabs catch up on their next check.
  }
}

export function subscribeAuth(handler: (message: AuthMessage) => void) {
  try {
    const channel = new BroadcastChannel(NAME);
    channel.onmessage = (event) => handler(event.data as AuthMessage);
    return () => channel.close();
  } catch {
    return () => {};
  }
}
