// Local Supabase only. The injected transport never contacts a push service.
import { randomBytes, randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PushDeps, TransportRequest } from "@/lib/push/send";
import { checkSupplyDevice } from "@/lib/supplies/alert-dispatch";
import { loadSupplyLeadDays, SUPPLY_ALERT_TEXT } from "@/lib/supplies/alerts";
import { loadSupplyForecast } from "@/lib/supplies/planning";
import { cycleArgs, day, interval, plan, tag, type Client } from "../support/cycles";
import { anonClient, ensureAccount, ok, serviceClient, signedInClient, uniqueEmail } from "../support/local-supabase";
import { seedPeptide } from "../support/today";

const phone = () => ({
  p_device_id: randomUUID(), p_endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`,
  p_p256dh: randomBytes(65).toString("base64url"), p_auth: randomBytes(16).toString("base64url"),
});
const owner = uniqueEmail("supply-alerts");
const other = uniqueEmail("supply-alerts-admin");
let ownerId: string;
let account: Client;
let admin: Client;
let db: Client;

beforeAll(async () => {
  ownerId = await ensureAccount({ email: owner, name: "Supply alerts", role: "researcher" });
  await ensureAccount({ email: other, name: "Supply isolation", role: "admin" });
  [account, admin] = await Promise.all([signedInClient(owner), signedInClient(other)]);
  db = serviceClient();
});

describe("personal supply warnings", () => {
  it("keeps the lead private, defaults to seven days and enforces its range", async () => {
    expect(await loadSupplyLeadDays(account, ownerId)).toBe(7);
    for (const days of [0, 61]) {
      expect((await account.from("supply_alert_preferences").upsert({ owner_id: ownerId, lead_days: days })).error?.code).toBe("23514");
    }
    await ok(account.from("supply_alert_preferences").upsert({ owner_id: ownerId, lead_days: 8 }));
    expect(await loadSupplyLeadDays(account, ownerId)).toBe(8);
    expect(await ok(admin.from("supply_alert_preferences").select("*").eq("owner_id", ownerId))).toEqual([]);
    expect((await admin.from("supply_alert_preferences").upsert({ owner_id: ownerId, lead_days: 13 })).error?.code).toBe("42501");
    expect((await anonClient().from("supply_alert_preferences").select("*")).error?.code).toBe("42501");
  });

  it("a supply grant is independent from dose reminders and cannot be restored by a late sync", async () => {
    const device = phone();
    const action = (p_mode: string) => ok(account.rpc("set_supply_alert_device", { ...device, p_mode }));
    const dose = () => ok(account.from("push_subscriptions").select("disabled_reason").eq("endpoint", device.p_endpoint));
    expect(await action("sync")).toBe(false);
    expect(await action("turn_on")).toBe(true);
    expect(await dose()).toEqual([]);
    expect(await ok(account.from("supply_alert_devices").select("device_id"))).toEqual([{ device_id: device.p_device_id }]);
    expect(await ok(admin.from("supply_alert_devices").select("device_id"))).toEqual([]);
    expect((await admin.from("supply_alert_targets").select("*")).error?.code).toBe("42501");
    expect((await account.rpc("claim_supply_alert_devices", { p_limit: 1 })).error?.code).toBe("42501");
    expect((await anonClient().rpc("set_supply_alert_device", { ...device, p_mode: "turn_on" })).error?.code).toBe("42501");
    expect(await ok(admin.rpc("set_supply_alert_device", { ...device, p_mode: "turn_on", p_auth: "wrong" }))).toBe(false);
    expect(await ok(admin.rpc("set_supply_alert_device", { ...device, p_mode: "off" }))).toBe(true);
    expect(await action("sync")).toBe(true);
    expect(await ok(account.rpc("save_push_subscription", { ...device, p_mode: "turn_on", p_device_label: "test" }))).toBe("saved");
    expect(await action("off")).toBe(true);
    expect(await action("sync")).toBe(false);
    expect(await dose()).toEqual([{ disabled_reason: null }]);
    expect(await action("turn_on")).toBe(true);
    const off = (p_reason: string) => ok(account.rpc("disable_push_subscription", { p_device_id: device.p_device_id, p_reason }));
    await off("turned_off");
    expect(await action("sync")).toBe(true);
    expect(await dose()).toEqual([{ disabled_reason: "turned_off" }]);
    await off("signed_out");
    expect(await action("sync")).toBe(false);
  });

  it("rechecks real forecasts, preferences and device consent, coalesces duplicates and retires gone endpoints", async () => {
    const device = phone();
    const id = await seedPeptide(`Supply alert ${tag()}`);
    const register = (p_mode: string) => ok(account.rpc("set_supply_alert_device", { ...device, p_mode }));
    const lead = (lead_days: number) => ok(account.from("supply_alert_preferences").upsert({ owner_id: ownerId, lead_days }));
    const cycle = cycleArgs({ plans: [plan(id, [interval(day(5), day(7), "1", 1)])] });
    await ok(account.rpc("save_cycle_with_supplies", {
      ...cycle, p_strengths: { [id]: "5" }, p_request_key: randomUUID(), p_request_hash: randomBytes(32).toString("hex"),
    }));
    await lead(7);
    expect(await register("turn_on")).toBe(true);
    const claims = async () => (await ok(db.rpc("claim_supply_alert_devices", { p_limit: 50 }))).filter((d) => d.owner_id === ownerId);
    expect(await claims()).toHaveLength(0);
    await ok(account.rpc("set_supply_tracking", { p_enabled: true }));
    const take = async () => {
      await ok(db.from("supply_alert_devices").update({ next_check_at: new Date(0).toISOString() }).eq("device_id", device.p_device_id));
      const jobs = (await Promise.all([claims(), claims()])).flat();
      expect(jobs).toHaveLength(1);
      return jobs[0];
    };
    const send = vi.fn(async (request: TransportRequest) => {
      expect(request.subscription.endpoint).toBe(device.p_endpoint);
      return { statusCode: 201 };
    });
    const push: PushDeps = {
      vapid: { publicKey: "local", privateKey: "local", subject: "test" }, transport: send,
      disableGone: vi.fn(async () => { throw new Error("Must never change dose alerts"); }),
    };
    const check = async (forecast = loadSupplyForecast) => checkSupplyDevice(await take(), { db, push, forecast });
    let reads = 0;
    expect(await check(async (...args) => {
      const snapshot = await loadSupplyForecast(...args);
      if (++reads === 2) await register("off");
      return snapshot;
    })).toBe("suppressed");
    expect(reads).toBe(2);
    expect(send).not.toHaveBeenCalled();
    await register("turn_on");
    reads = 0;
    expect(await check(async (...args) => {
      if (++reads === 2) await lead(1);
      return loadSupplyForecast(...args);
    })).toBe("suppressed");
    expect(send).not.toHaveBeenCalled();
    await lead(7);
    expect(await check()).toBe("sent");
    expect(await check()).toBe("suppressed");
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(send.mock.calls[0][0].payload)).toEqual({
      title: "Alpha PR", body: SUPPLY_ALERT_TEXT, tag: "supply-alert", url: "/app/supplies",
    });
    await register("off");
    await register("turn_on");
    send.mockResolvedValueOnce({ statusCode: 410 });
    expect(await check()).toBe("gone");
    expect(push.disableGone).not.toHaveBeenCalled();
    expect(await register("sync")).toBe(false);
    await register("turn_on");
    reads = 0;
    expect(await check(async (...args) => {
      if (++reads === 2) await ok(account.rpc("save_personal_vial", { p_label: "Spare", p_peptide_id: id, p_strength_mg: "5" }));
      return loadSupplyForecast(...args);
    })).toBe("suppressed");
    expect(send).toHaveBeenCalledTimes(2);
    await register("off");
  });
});
