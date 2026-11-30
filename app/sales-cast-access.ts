"use client";

import { useEffect, useRef, useState } from "react";
import type { RealtimeClient } from "@supabase/realtime-js";

export const salesMonitorUrl = "/api/live-sales-monitor";

type Subscription = {
  endpoint: string;
  apiKey: string;
  topic: string;
  token: string;
  expiresAt: number;
};

type Access = { allowed?: boolean; subscription?: Subscription | null };
const liveRecheckMs = 25_000;
const refreshLeadMs = 60_000;

export function useSalesCastAccess(viewerEmail: string | undefined, isAdmin: boolean, waitingScreen: boolean) {
  const [access, setAccess] = useState<{ email: string; allowed: boolean } | null>(null);

  const checkAccess = useRef<() => void>(() => {});

  useEffect(() => {
    if (!viewerEmail) return;
    const controller = new AbortController();
    const { signal } = controller;
    let realtime: RealtimeClient | undefined;
    let resultTimer: ReturnType<typeof setTimeout> | undefined;
    let checking = false;
    let checkAgain = false;
    let readSequence = 0;

    async function readAccess(withSubscription = false): Promise<Access> {
      const sequence = ++readSequence;
      const path = withSubscription ? salesMonitorUrl + "?subscribe" : salesMonitorUrl;
      try {
        const response = await fetch(path, { cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]) });
        const result = response.ok ? await response.json() as Access : {};
        if (sequence === readSequence) showAccess(result);
        return result;
      } catch (error) {
        if (sequence === readSequence) showAccess({});
        throw error;
      }
    }

    function showAccess(result: Access) {
      if (signal.aborted || !viewerEmail) return;
      const allowed = result.allowed === true;
      setAccess({ email: viewerEmail, allowed });
      clearTimeout(resultTimer);
      // The host can disappear without sending a stop event. Verify only while allowed to watch.
      if (allowed && !isAdmin) resultTimer = setTimeout(() => void check(), liveRecheckMs);
    }

    async function check() {
      if (signal.aborted) return;
      if (checking) {
        checkAgain = true;
        return;
      }
      checking = true;
      try {
        await readAccess();
      } catch {
        // readAccess has already cleared stale access.
      } finally {
        checking = false;
        if (checkAgain) {
          checkAgain = false;
          void check();
        }
      }
    }

    async function subscribe() {
      try {
        const initial = await readAccess(!isAdmin);
        const subscription = initial.subscription;
        if (!subscription || signal.aborted) return;
        const { RealtimeClient: Client } = await import("@supabase/realtime-js");
        if (signal.aborted) return;

        let current = subscription;
        let refresh: Promise<string | null> | undefined;
        let retryTokenAfter = 0;
        const accessToken = async () => {
          if (signal.aborted) return null;
          if (Date.now() < current.expiresAt - refreshLeadMs || Date.now() < retryTokenAfter) {
            return Date.now() < current.expiresAt ? current.token : null;
          }
          refresh ??= readAccess(true).then(result => {
            if (result.subscription?.topic === current.topic) {
              current = result.subscription;
              return current.token;
            }
            retryTokenAfter = Date.now() + refreshLeadMs;
            return null;
          }).catch(() => {
            retryTokenAfter = Date.now() + refreshLeadMs;
            return Date.now() < current.expiresAt ? current.token : null;
          }).finally(() => { refresh = undefined; });
          return refresh;
        };
        realtime = new Client(subscription.endpoint, {
          params: { apikey: subscription.apiKey },
          accessToken,
        });
        await realtime.setAuth(subscription.token);
        if (signal.aborted) return;

        realtime.channel(subscription.topic, { config: { private: true } })
          .on("broadcast", { event: "cast_access_changed" }, () => { void check(); })
          .subscribe(status => {
            // Read after every successful join to catch events missed during initial connection or reconnect.
            if (status === "SUBSCRIBED") void check();
          });
      } catch {
        if (!signal.aborted) void check();
      }
    }

    const checkWhenVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", checkWhenVisible);
    window.addEventListener("online", checkWhenVisible);
    checkAccess.current = () => { void check(); };
    void subscribe();
    return () => {
      checkAccess.current = () => {};
      controller.abort();
      clearTimeout(resultTimer);
      document.removeEventListener("visibilitychange", checkWhenVisible);
      window.removeEventListener("online", checkWhenVisible);
      if (realtime) void realtime.disconnect().catch(() => {});
    };
  }, [viewerEmail, isAdmin]);

  useEffect(() => {
    if (waitingScreen) checkAccess.current();
  }, [waitingScreen]);

  const knownAccess = access && access.email === viewerEmail ? access.allowed : null;
  return knownAccess;
}
