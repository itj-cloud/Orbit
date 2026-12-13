"use client";
import { useEffect } from "react";

const OWNER = "orbit-offline-owner";

/** Turns on the offline helper for the signed-in person and clears pages saved for anyone else. */
export function OfflineHelper({ userId }: { userId: string }) {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
    const previous = window.localStorage.getItem(OWNER);
    navigator.serviceWorker
      .register("/sw.js")
      .then(async () => {
        if (previous !== userId) {
          const reg = await navigator.serviceWorker.ready;
          reg.active?.postMessage("clear");
          window.localStorage.setItem(OWNER, userId);
        }
      })
      .catch(() => undefined);
  }, [userId]);
  return null;
}

/** On the sign-in page: forget pages saved for the last person. */
export function ClearOfflinePages() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    window.localStorage.removeItem(OWNER);
    void navigator.serviceWorker.getRegistration().then((reg) => reg?.active?.postMessage("clear"));
  }, []);
  return null;
}
