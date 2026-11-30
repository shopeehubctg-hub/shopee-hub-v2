"use client";

import { useEffect, useRef, useState } from "react";
import type { RealtimeClient } from "@supabase/realtime-js";

export const salesMonitorUrl = "/api/live-sales-monitor";

type Subscription = {
  endpoint: string;
  apiKey: string;
  topic: string;
  renewInMs: number;
};

type Access = { allowed?: boolean; subscription?: Subscription | null };
const liveRecheckMs = 25_000;
const subscriptionRetryMs = 60_000;

export function useSalesCastAccess(viewerEmail: string | undefined, isAdmin: boolean, waitingScreen: boolean) {
  const [access, setAccess] = useState<{ email: string; allowed: boolean } | null>(null);

  const checkAccess = useRef<() => void>(() => {});

  useEffect(() => {
    if (!viewerEmail) return;
    const controller = new AbortController();
    const { signal } = controller;
    let realtime: RealtimeClient | undefined;
    let renewalTimer: ReturnType<typeof setTimeout> | undefined;
    let channel: ReturnType<RealtimeClient["channel"]> | undefined;
    let subscribedTopic: string | undefined;
    let renewAt = 0;
    let subscribing = false;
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
      if (signal.aborted || subscribing) return;
      subscribing = true;
      clearTimeout(renewalTimer);
      try {
        const initial = await readAccess(!isAdmin);
        const subscription = initial.subscription;
        if (signal.aborted || isAdmin) return;
        if (!subscription) {
          if (channel) renewalTimer = setTimeout(() => void subscribe(), subscriptionRetryMs);
          return;
        }
        const { RealtimeClient: Client } = await import("@supabase/realtime-js");
        if (signal.aborted) return;

        realtime ??= new Client(subscription.endpoint, {
          params: { apikey: subscription.apiKey },
        });
        const delay = Math.max(1_000, subscription.renewInMs + 1_000);
        renewAt = Date.now() + delay;
        renewalTimer = setTimeout(() => void subscribe(), delay);
        if (subscribedTopic === subscription.topic) return;
        subscribedTopic = subscription.topic;
        const previous = channel;
        channel = realtime.channel(subscription.topic, { config: { private: true } })
          .on("broadcast", { event: "cast_access_changed" }, () => { void check(); })
          .subscribe(status => {
            // Recheck after the join, including network reconnects.
            if (status !== "SUBSCRIBED") return;
            if (previous && previous !== channel) void realtime?.removeChannel(previous);
            void check();
          });
      } catch {
        if (!signal.aborted && channel) {
          renewalTimer = setTimeout(() => void subscribe(), subscriptionRetryMs);
        }
      } finally {
        subscribing = false;
      }
    }

    const checkWhenVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (isAdmin || (channel && Date.now() < renewAt)) void check();
      else void subscribe();
    };
    document.addEventListener("visibilitychange", checkWhenVisible);
    window.addEventListener("online", checkWhenVisible);
    checkAccess.current = () => { void check(); };
    void subscribe();
    return () => {
      checkAccess.current = () => {};
      controller.abort();
      clearTimeout(resultTimer);
      clearTimeout(renewalTimer);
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
