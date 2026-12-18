"use client";

import { useEffect, useRef, useState } from "react";
import { saveSupplyDevice, supplyDeviceStatus, turnOffSupplyDevice } from "@/app/(private)/app/supplies/alerts/actions";
import { isOnline } from "@/components/alpha/online";
import {
  canUsePush, ensureSubscription, hasPersistentDeviceId, onForeground, readFacts, rememberedSupplyDevice, SUPPLY_DEVICE_KEY, thisDeviceId,
} from "./use-reminders";

type State = "on" | "off" | "blocked" | "unsupported" | "failed";
let pending: { userId: string; result: Promise<State> } | null = null;

/** Upload only the supply grant. Never call the dose opt-in or change its remembered owner. */
async function register(userId: string, vapid: string, mode: "sync" | "turn_on"): Promise<State> {
  const subscription = await ensureSubscription(vapid);
  if (Notification.permission !== "granted") return "failed";
  const { keys, endpoint } = subscription.toJSON();
  const result = await saveSupplyDevice(userId, { mode, deviceId: thisDeviceId(), endpoint, keys, label: "" });
  if (result === "on" && (mode === "turn_on" || rememberedSupplyDevice.get()?.userId === userId)) {
    rememberedSupplyDevice.set({ userId, endpoint: subscription.endpoint });
  } else if (result === "off" && rememberedSupplyDevice.get()?.userId === userId) rememberedSupplyDevice.set(null);
  return result;
}

async function turnOff(userId: string): Promise<boolean> {
  const saved = rememberedSupplyDevice.get();
  if (!(await turnOffSupplyDevice(userId, thisDeviceId(), saved?.userId === userId ? saved.endpoint : null))) return false;
  if (rememberedSupplyDevice.get()?.userId === userId) rememberedSupplyDevice.set(null);
  // The same PushManager subscription can still be needed for dose reminders.
  return true;
}

async function inspect(userId: string, vapid: string): Promise<State> {
  const facts = readFacts();
  const remembered = rememberedSupplyDevice.get()?.userId === userId;
  const supported = !!vapid && canUsePush(facts) && hasPersistentDeviceId();
  if (!supported && !remembered) return "unsupported";
  if (!isOnline()) return !supported ? "unsupported" : facts.permission === "denied" ? "blocked" : remembered ? "on" : "off";
  const status = remembered ? "on" : await supplyDeviceStatus(userId, thisDeviceId());
  if (status === "failed") return "failed";
  if (!supported || facts.permission !== "granted") {
    // Losing permission must not grant permission again on a later silent sync.
    if (status === "on" && facts.permission !== "granted" && !(await turnOff(userId))) return "failed";
    if (!supported) return "unsupported";
    return facts.permission === "denied" ? "blocked" : "off";
  }
  if (status === "off") return "off";
  if (!remembered) rememberedSupplyDevice.set({ userId, endpoint: "" });
  return register(userId, vapid, "sync");
}

/** A foreground refresh is never an explicit turn-on. Only the settings page checks for a missing local marker. */
export function syncSupplyAlerts(userId: string, vapid: string, settings = false): Promise<State> {
  if (pending?.userId === userId) return pending.result;
  if (!settings && rememberedSupplyDevice.get()?.userId !== userId) return Promise.resolve("off");
  const result = inspect(userId, vapid).catch((): State => "failed").finally(() => {
    if (pending?.result === result) pending = null;
  });
  pending = { userId, result };
  return result;
}

export function useSupplyAlerts(userId: string, vapid: string) {
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const revision = useRef(0);

  useEffect(() => {
    let live = true;
    function check() {
      const current = revision.current;
      void syncSupplyAlerts(userId, vapid, true).then((next) => {
        if (live && revision.current === current) setState(next);
      });
    }
    const changed = (e: StorageEvent) => {
      if (e.key === SUPPLY_DEVICE_KEY || e.key === null) check();
    };
    check();
    const stop = onForeground(check);
    window.addEventListener("storage", changed);
    return () => {
      live = false;
      stop();
      window.removeEventListener("storage", changed);
    };
  }, [userId, vapid]);

  async function toggle(): Promise<State> {
    if (state === "failed") {
      const refreshed = await syncSupplyAlerts(userId, vapid, true);
      setState(refreshed);
      return refreshed;
    }
    revision.current += 1;
    setBusy(true);
    try {
      if (state === "on") {
        if (!(await turnOff(userId))) return "failed";
        setState("off");
        return "off";
      }
      // Preserve user activation: the system prompt is the first await on a tap.
      const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
      const next = permission === "granted" ? await register(userId, vapid, "turn_on") : permission === "denied" ? "blocked" : "off";
      setState(next);
      return next;
    } catch {
      return "failed";
    } finally {
      revision.current += 1;
      setBusy(false);
    }
  }

  return { state, busy, toggle };
}
