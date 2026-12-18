"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { saveDevice, turnOffDevice, type SaveDeviceResult } from "@/app/(private)/app/notifications/actions";
import { signOut } from "@/app/(private)/auth/actions";
import { signOutDevice } from "@/lib/push/sign-out";
import { isOnline } from "@/components/alpha/online";
import {
  base64UrlToBytes,
  deviceLabel,
  isAppleMobile,
  reminderStatus,
  type DeviceFacts,
  type Permission,
  type ReminderStatus,
} from "@/lib/push/readiness";

// Browser side of "Reminders on this phone": the service worker, this
// device's push subscription and what this device remembers locally.
// Used by the research side (researchers and admins; the shared account menu
// calls signOutThisDevice on both sides).

const SW_URL = "/sw.js";
// Local, per-device memory (never sent anywhere):
// {userId, endpoint}: the account that turned reminders on here, and this
// device's endpoint (the sign-out fallback when the browser can't report it).
const DEVICE_KEY = "apl.reminders.device";
// A random id for this browser, shared by all its tabs: the database marks it
// off on turn off / sign out and then refuses background re-registrations.
const DEVICE_ID_KEY = "apl.reminders.device-id";
// A fresh nonce on every explicit "Turn on", in any tab: a refused sync that
// started before it must not undo it.
const TURN_ON_KEY = "apl.reminders.turn-on";
const FAILURES_KEY = "apl.reminders.failures"; // consecutive failed re-registrations
const SEEN_KEY = "apl.reminders.readiness-seen"; // step 3 shown once in the installed app
/** Consecutive silent re-registration failures before settings shows the failure state. */
const FAILURES_BEFORE_NOTICE = 3;

const localFlag = {
  get(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string | null) {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch {
      // Storage unavailable (private mode): nothing is remembered.
    }
  },
};

export const readinessSeen = {
  get: () => localFlag.get(SEEN_KEY) === "1",
  mark: () => localFlag.set(SEEN_KEY, "1"),
};

type RememberedDevice = { userId: string; endpoint: string };
function deviceMemory(key: string) {
  return {
    get(): RememberedDevice | null {
      try {
        const value = JSON.parse(localFlag.get(key) ?? "null") as Partial<RememberedDevice> | null;
        return typeof value?.userId === "string" && typeof value.endpoint === "string"
          ? { userId: value.userId, endpoint: value.endpoint }
          : null;
      } catch {
        return null;
      }
    },
    set: (value: RememberedDevice | null) => localFlag.set(key, value ? JSON.stringify(value) : null),
  };
}
const rememberedDevice = deviceMemory(DEVICE_KEY);
export const SUPPLY_DEVICE_KEY = "apl.supply-alerts.device";
export const rememberedSupplyDevice = deviceMemory(SUPPLY_DEVICE_KEY);

/**
 * R8's "Dose reminders" row: this device has reminders on for `userId` (it
 * turned them on here and notifications are allowed). Read locally only.
 */
export function rememberedReminders(userId: string): boolean {
  const permission = "Notification" in window ? Notification.permission : "denied";
  return permission === "granted" && rememberedDevice.get()?.userId === userId;
}

/** This browser's device id, created on first use. */
export function thisDeviceId(): string {
  const existing = localFlag.get(DEVICE_ID_KEY);
  if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
  const id = crypto.randomUUID();
  localFlag.set(DEVICE_ID_KEY, id);
  return id;
}

/** Supply opt-in needs a stable device id for revocation on sign-out. */
export function hasPersistentDeviceId() {
  return thisDeviceId() === localFlag.get(DEVICE_ID_KEY);
}

/**
 * Runs `listener` whenever the app comes back to the foreground: a phone app
 * reopened from the background is shown again, not reloaded (visibilitychange),
 * and a page restored from the back/forward cache fires pageshow. Coming
 * back online counts too: what was skipped offline runs then.
 */
export function onForeground(listener: () => void): () => void {
  const onVisible = () => {
    if (document.visibilityState === "visible") listener();
  };
  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) listener();
  };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("pageshow", onPageShow);
  window.addEventListener("online", listener);
  return () => {
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("pageshow", onPageShow);
    window.removeEventListener("online", listener);
  };
}

// ── Install prompt (Android / Chromium) ────────────────────────────────────
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
type InstallState = { prompt: InstallPromptEvent | null; installed: boolean };

let installState: InstallState = { prompt: null, installed: false };
const installListeners = new Set<() => void>();
const setInstallState = (next: Partial<InstallState>) => {
  installState = { ...installState, ...next };
  installListeners.forEach((listener) => listener());
};

let capturing = false;
/**
 * Researcher area only (PushSync, the C2 screens and the install guide call
 * it on mount): keeps the browser's one-per-page install prompt for the
 * "Install app" buttons.
 */
export function captureInstallPrompt() {
  if (capturing) return;
  capturing = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    setInstallState({ prompt: event as InstallPromptEvent });
  });
  window.addEventListener("appinstalled", () => setInstallState({ prompt: null, installed: true }));
}

const SERVER_INSTALL_STATE: InstallState = { prompt: null, installed: false };
function useInstallState(): InstallState {
  return useSyncExternalStore(
    (listener) => {
      installListeners.add(listener);
      return () => installListeners.delete(listener);
    },
    () => installState,
    () => SERVER_INSTALL_STATE,
  );
}

/** Opens the browser's install prompt kept by captureInstallPrompt (it can be used once). */
async function promptInstall() {
  const prompt = installState.prompt;
  if (!prompt) return;
  await prompt.prompt();
  const choice = await prompt.userChoice.catch(() => ({ outcome: "dismissed" }));
  // A prompt can be used only once; accepted also fires "appinstalled".
  setInstallState({ prompt: null, installed: installState.installed || choice.outcome === "accepted" });
}

/**
 * The browser's own install prompt (Android / Chromium), for the install
 * guide's "Install app" button: the same one-per-page prompt the reminder
 * screens use, never a second listener. `canInstall` once the browser has
 * offered it; `installed` once accepted here.
 */
export function useInstallPrompt(): { canInstall: boolean; installed: boolean; install: () => Promise<void> } {
  const install = useInstallState();
  useEffect(() => {
    captureInstallPrompt();
  }, []);
  return { canInstall: !install.installed && install.prompt !== null, installed: install.installed, install: promptInstall };
}

// ── Device facts and subscription ──────────────────────────────────────────
/** What this browser supports and how the app is running (client only). */
export function readFacts(): DeviceFacts {
  const pushApi = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  return {
    pushApi,
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    standalone:
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
    permission: "Notification" in window ? (Notification.permission as Permission) : null,
  };
}

export const canUsePush = (facts: DeviceFacts) =>
  facts.pushApi && (facts.standalone || !isAppleMobile(facts.userAgent, facts.maxTouchPoints));

function registerWorker(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.register(SW_URL, { scope: "/", updateViaCache: "none" });
}

function sameKey(subscription: PushSubscription, key: Uint8Array): boolean {
  const current = subscription.options?.applicationServerKey;
  if (!current) return true; // browsers that don't report it
  const bytes = new Uint8Array(current);
  return bytes.length === key.length && bytes.every((byte, i) => byte === key[i]);
}

/** This device's subscription for our VAPID key, subscribing again if the browser lost it. */
export async function ensureSubscription(vapidPublicKey: string): Promise<PushSubscription> {
  const registration = await registerWorker();
  await navigator.serviceWorker.ready;
  const key = base64UrlToBytes(vapidPublicKey);
  const existing = await registration.pushManager.getSubscription();
  if (existing && sameKey(existing, key)) return existing;
  if (existing) await existing.unsubscribe();
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

/** "turn_on" only from the explicit button; a background "sync" never switches a device back on. */
async function upload(subscription: PushSubscription, mode: "turn_on" | "sync"): Promise<SaveDeviceResult["status"]> {
  const json = subscription.toJSON();
  const result = await saveDevice({
    endpoint: json.endpoint,
    keys: json.keys,
    label: deviceLabel(navigator.userAgent, navigator.maxTouchPoints ?? 0),
    deviceId: thisDeviceId(),
    mode,
  });
  return result.status;
}

/**
 * The database refused a sync: reminders were turned off or signed out of on
 * this device (maybe in another tab). Forget the device here and drop the
 * browser subscription, so nothing syncs until an explicit turn on — unless
 * another account has since turned reminders on here, or an explicit turn on
 * started since this sync did (`turnOnMark` changed).
 */
async function forgetRefusedDevice(userId: string, turnOnMark: string | null) {
  const unchanged = () => localFlag.get(TURN_ON_KEY) === turnOnMark;
  const remembered = rememberedDevice.get();
  if ((remembered && remembered.userId !== userId) || !unchanged()) return;
  rememberedDevice.set(null);
  localFlag.set(FAILURES_KEY, null);
  const subscription = await currentSubscription().catch(() => null);
  if (unchanged() && !rememberedSupplyDevice.get()) await subscription?.unsubscribe().catch(() => undefined);
}

export type DeviceState = { facts: DeviceFacts; subscribed: boolean; failed: boolean };

let inFlight: { userId: string; result: Promise<DeviceState | null> } | null = null;
// Turn off and sign out run exclusively: they wait for a running sync and
// block new ones, and bumping the epoch stops an older sync from writing to
// the server or to this device afterwards. So their disable is the last write
// for this endpoint, and a turned-off or signed-out phone stays off.
let exclusive = 0;
let epoch = 0;

async function exclusively<T>(action: () => Promise<T>): Promise<T> {
  exclusive += 1;
  epoch += 1;
  try {
    await inFlight?.result.catch(() => null);
    return await action();
  } finally {
    exclusive -= 1;
  }
}

/**
 * On every app open and every return to the foreground: when this account
 * turned reminders on here and the permission is still granted, make sure the
 * subscription exists (iOS can drop it) and upsert it, which also refreshes
 * last_seen. Silent; only repeated failures surface (the settings failure
 * state). Concurrent calls share one run; a finished result is never reused.
 * Resolves null when skipped or overtaken by turn off / sign out.
 */
export function syncThisDevice(userId: string, vapidPublicKey: string): Promise<DeviceState | null> {
  if (exclusive > 0) return Promise.resolve(null);
  if (inFlight?.userId === userId) return inFlight.result;
  const result = runSync(userId, vapidPublicKey).finally(() => {
    if (inFlight?.result === result) inFlight = null;
  });
  inFlight = { userId, result };
  return result;
}

async function runSync(userId: string, vapidPublicKey: string): Promise<DeviceState | null> {
  const started = epoch;
  const current = () => epoch === started;
  const facts = readFacts();
  const failures = Number(localFlag.get(FAILURES_KEY) ?? 0);
  const turnOnMark = localFlag.get(TURN_ON_KEY);
  if (!canUsePush(facts)) return { facts, subscribed: false, failed: false };
  if (facts.permission !== "granted" || rememberedDevice.get()?.userId !== userId) {
    // Keep the worker installed for notification clicks and badges.
    await registerWorker().catch(() => undefined);
    return { facts, subscribed: false, failed: false };
  }
  // Offline: skipped, never a failure (it runs again once online, onForeground).
  if (!isOnline()) return null;
  try {
    const subscription = await ensureSubscription(vapidPublicKey);
    if (!current()) return null;
    const status = await upload(subscription, "sync");
    if (!current()) return null;
    if (status === "refused_off") {
      await forgetRefusedDevice(userId, turnOnMark);
      return { facts, subscribed: rememberedDevice.get()?.userId === userId, failed: false };
    }
    if (status === "saved") {
      // Another tab may have turned reminders off meanwhile: never remember the device again here.
      if (rememberedDevice.get()?.userId === userId) rememberedDevice.set({ userId, endpoint: subscription.endpoint });
      localFlag.set(FAILURES_KEY, null);
      return { facts, subscribed: true, failed: false };
    }
  } catch {
    // fall through
  }
  if (!current() || !isOnline()) return null;
  localFlag.set(FAILURES_KEY, String(failures + 1));
  return { facts, subscribed: false, failed: failures + 1 >= FAILURES_BEFORE_NOTICE };
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/**
 * Researcher sign-out from the account menu. This device's row is disabled
 * first (endpoint from the live subscription, else the one remembered when
 * reminders were turned on); if the server can't, the browser subscription is
 * dropped instead; if neither works the session is kept and "failed" returned.
 */
/** "Turn off reminders" (run exclusively): server first; if that fails the device stays registered and says so. */
async function turnOffNow(): Promise<boolean> {
  try {
    const subscription = await currentSubscription();
    const endpoint = subscription?.endpoint ?? rememberedDevice.get()?.endpoint ?? null;
    // Always sent with the device id, so the device is marked off even when the endpoint is unknown.
    const result = await turnOffDevice({ endpoint, deviceId: thisDeviceId() });
    if (!result.ok) return false;
    // Supply alerts may share the browser transport, never the dose opt-in.
    if (!result.keepSubscription && !rememberedSupplyDevice.get()) await subscription?.unsubscribe().catch(() => undefined);
    rememberedDevice.set(null);
    localFlag.set(FAILURES_KEY, null);
    return true;
  } catch {
    return false;
  }
}

export function signOutThisDevice(): Promise<"signed-out" | "failed"> {
  return exclusively(signOutDeviceNow);
}

async function signOutDeviceNow(): Promise<"signed-out" | "failed"> {
  const remembered = rememberedDevice.get();
  const supply = rememberedSupplyDevice.get();
  const live = await currentSubscription().catch(() => null);
  // Forget the device first so a later sign-in never re-enables it silently.
  rememberedDevice.set(null);
  rememberedSupplyDevice.set(null);
  let outcome: "signed-out" | "failed";
  try {
    outcome = await signOutDevice({
      endpoint: live?.endpoint ?? remembered?.endpoint ?? supply?.endpoint ?? null,
      deviceId: thisDeviceId(),
      signOut,
      unsubscribe: async () => {
        const subscription = await currentSubscription();
        return subscription ? subscription.unsubscribe() : true;
      },
    });
  } catch {
    outcome = "failed";
  }
  if (outcome === "failed") {
    rememberedDevice.set(remembered);
    rememberedSupplyDevice.set(supply);
  }
  return outcome;
}

// ── The hook behind the step-3 and settings screens ────────────────────────
export type Reminders = {
  checking: boolean;
  status: ReminderStatus;
  installed: boolean;
  /** One-tap install is available (Android / Chromium). */
  canInstall: boolean;
  busy: "on" | "off" | null;
  turnOn: () => Promise<"enabled" | "denied" | "dismissed" | "failed">;
  turnOff: () => Promise<boolean>;
  install: () => Promise<void>;
};

export function useReminders(userId: string, vapidPublicKey: string): Reminders {
  const [device, setDevice] = useState<DeviceState | null>(null);
  const [busy, setBusy] = useState<Reminders["busy"]>(null);
  const install = useInstallState();
  // Bumped by turn on/off, so a background re-check that started earlier
  // can't overwrite their result.
  const generation = useRef(0);

  useEffect(() => {
    let live = true;
    const check = () => {
      const started = generation.current;
      syncThisDevice(userId, vapidPublicKey).then((state) => {
        if (state && live && generation.current === started) setDevice(state);
      });
    };
    // Another tab turned reminders on or off, or signed out: re-check here.
    const onStorage = (event: StorageEvent) => {
      if (event.key === DEVICE_KEY || event.key === null) check();
    };
    captureInstallPrompt();
    check();
    const stop = onForeground(check);
    window.addEventListener("storage", onStorage);
    return () => {
      live = false;
      stop();
      window.removeEventListener("storage", onStorage);
    };
  }, [userId, vapidPublicKey]);

  const show = useCallback((state: DeviceState) => {
    generation.current += 1;
    setDevice(state);
  }, []);

  const turnOn = useCallback<Reminders["turnOn"]>(async () => {
    setBusy("on");
    generation.current += 1;
    localFlag.set(TURN_ON_KEY, crypto.randomUUID());
    try {
      let permission = readFacts().permission;
      if (permission !== "granted") permission = (await Notification.requestPermission()) as Permission;
      if (permission !== "granted") {
        show({ facts: readFacts(), subscribed: false, failed: false });
        return permission === "denied" ? "denied" : "dismissed";
      }
      let endpoint: string | null = null;
      try {
        const subscription = await ensureSubscription(vapidPublicKey);
        if ((await upload(subscription, "turn_on")) === "saved") endpoint = subscription.endpoint;
      } catch {
        endpoint = null;
      }
      rememberedDevice.set(endpoint ? { userId, endpoint } : null);
      localFlag.set(FAILURES_KEY, null);
      show({ facts: readFacts(), subscribed: endpoint !== null, failed: endpoint === null });
      return endpoint ? "enabled" : "failed";
    } finally {
      setBusy(null);
    }
  }, [show, userId, vapidPublicKey]);

  const turnOff = useCallback<Reminders["turnOff"]>(async () => {
    setBusy("off");
    generation.current += 1;
    try {
      const off = await exclusively(turnOffNow);
      if (off) show({ facts: readFacts(), subscribed: false, failed: false });
      return off;
    } finally {
      setBusy(null);
    }
  }, [show]);

  const facts = device?.facts;
  const installed = Boolean(facts?.standalone) || install.installed;
  return {
    checking: device === null,
    status: device ? reminderStatus(device.facts, device) : "not-requested",
    installed,
    canInstall: !installed && install.prompt !== null,
    busy,
    turnOn,
    turnOff,
    install: promptInstall,
  };
}
