import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { APP_ORIGIN } from "../../playwright.config";
import { SUPPLY_ALERT_TEXT } from "../../src/lib/supplies/alerts";
import { ensureAccount, hydrated, ok, serviceClient, signInAs, uniqueEmail } from "../support/local-supabase";

const settings = APP_ORIGIN + "/app/supplies/alerts";
async function open(page: Page, permission: NotificationPermission) {
  const email = uniqueEmail("supply-alerts");
  const id = await ensureAccount({ email, name: "Alerts", role: "researcher" });
  // This journey crosses full document loads. Real permission is origin-wide:
  // resetting it to "default" on navigation would simulate a user revocation.
  // Playwright's iPhone context is a browser tab without Notification. Model
  // an installed phone that already passed the separate dose onboarding step.
  await page.addInitScript(({ initial, endpoint }) => {
    if (/iPhone|iPad|iPod/.test(navigator.userAgent)) {
      Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
      localStorage.setItem("apl.reminders.readiness-seen", "1");
    }
    const storageKey = "test.supply-permission";
    const setPermission = (value: NotificationPermission) => {
      localStorage.setItem(storageKey, value);
      return value;
    };
    Object.defineProperty(window, "Notification", {
      configurable: true,
      value: {
        get permission() { return localStorage.getItem(storageKey) ?? initial; },
        requestPermission: async () => setPermission("granted"),
      },
    });
    Object.assign(window, { setPermission });

    // Neither Notification nor PushManager is exposed by headless WebKit.
    // Leave the real worker registration, server actions and database intact.
    const subscriptionKey = "test.supply-subscription";
    const subscription = {
      endpoint,
      options: { applicationServerKey: null },
      toJSON: () => ({ endpoint, keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQ", auth: "tBHItJI5svbpez7KI4CCXg" } }),
      unsubscribe: async () => { localStorage.removeItem(subscriptionKey); return true; },
    };
    class PhonePushManager {
      async getSubscription() { return localStorage.getItem(subscriptionKey) === endpoint ? subscription : null; }
      async subscribe() {
        if (Notification.permission !== "granted") throw new Error("Permission required");
        localStorage.setItem(subscriptionKey, endpoint);
        return subscription;
      }
    }
    Object.defineProperty(window, "PushManager", { value: PhonePushManager, configurable: true });
    Object.defineProperty(ServiceWorkerRegistration.prototype, "pushManager", { value: new PhonePushManager(), configurable: true });
  }, { initial: permission, endpoint: "https://fcm.googleapis.com/fcm/send/" + randomUUID() });
  await signInAs(page, APP_ORIGIN, email);
  await expect(page).toHaveURL(APP_ORIGIN + "/app/today");
  await page.goto(settings);
  await expect(page.getByRole("heading", { name: "Supply alerts" })).toBeVisible();
  const db = serviceClient();
  return {
    toggle: page.getByRole("switch", { name: "Phone alerts" }),
    devices: async () => (await ok(db.from("supply_alert_devices").select("id").eq("owner_id", id))).length,
    doses: async () => (await ok(db.from("push_subscriptions").select("id").eq("profile_id", id).is("disabled_at", null))).length,
    lead: async () => (await ok(db.from("supply_alert_preferences").select("lead_days").eq("owner_id", id))).at(0)?.lead_days,
  };
}

test("supply lead persists, device opt-ins stay separate and the preview is local", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { toggle, devices, doses, lead } = await open(page, "default");
  await expect(page.getByText("Always on")).toBeVisible();
  await expect(page.getByText("7 days ahead")).toBeVisible();
  await expect(toggle).toBeEnabled();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(page.getByRole("button", { name: "Preview a phone alert" })).toHaveCount(0);
  await page.getByRole("button", { name: "More days" }).click();
  await expect.poll(lead).toBe(8);
  await expect(page.getByText("8 days ahead")).toBeVisible();
  await expect.poll(devices).toBe(0);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  expect(await devices()).toBe(1);
  expect(await doses()).toBe(0);
  await page.getByRole("button", { name: "Preview a phone alert" }).click();
  const preview = page.getByRole("dialog", { name: "Simulated lock screen" });
  await expect(preview.getByText(SUPPLY_ALERT_TEXT, { exact: false }).first()).toBeVisible();
  await preview.getByRole("button", { name: "Close preview" }).click();
  await expect(preview).toBeHidden();

  await page.goto(APP_ORIGIN + "/app/notifications");
  await expect(page.getByRole("button", { name: "Turn on reminders" })).toBeVisible();
  expect(await page.evaluate(() => Notification.permission)).toBe("granted");
  expect(await devices()).toBe(1);
  await page.getByRole("button", { name: "Turn on reminders" }).click();
  await page.getByRole("button", { name: "Turn off reminders" }).click();
  await expect.poll(doses).toBe(0);
  await expect(page.getByRole("button", { name: "Turn on reminders" })).toBeVisible();
  expect(await page.evaluate(() => !!localStorage.getItem("test.supply-subscription"))).toBe(true);
  expect(await devices()).toBe(1);
  await page.goto(settings);
  await expect(page.getByText("8 days ahead")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect.poll(devices).toBe(0);
  await expect(page.getByText("Always on")).toBeVisible();
  await page.getByRole("link", { name: "Vials", exact: true }).click();
  await expect(page).toHaveURL(APP_ORIGIN + "/app/supplies");
});

test("revoked permission clears the opt-in and leaves the in-app warning editable", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const { toggle, devices, lead } = await open(page, "granted");
  await expect(toggle).toBeEnabled();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await page.evaluate(() => {
    (window as unknown as { setPermission: (permission: string) => void }).setPermission("denied");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(toggle).toBeDisabled();
  await expect(page.getByText("Blocked in this phone's settings")).toBeVisible();
  await expect.poll(devices).toBe(0);
  await (await hydrated(page.getByRole("button", { name: "Fewer days" }))).click();
  await expect.poll(lead).toBe(6);
  await expect(page.getByText("Always on")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("no PushManager keeps the lead control available", async ({ page }) => {
  await page.addInitScript(() => { delete (window as { PushManager?: unknown }).PushManager; });
  const email = uniqueEmail("supply-alerts-no-push");
  await ensureAccount({ email, name: "Alerts unsupported", role: "researcher" });
  await signInAs(page, APP_ORIGIN, email);
  await expect(page).toHaveURL(APP_ORIGIN + "/app/today");
  await page.goto(settings);
  await expect(page.getByText("Not available on this device")).toBeVisible();
  await expect(page.getByRole("switch", { name: "Phone alerts" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Fewer days" })).toBeEnabled();
});
