import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendPush, type PushDeps } from "@/lib/push/send";
import type { Database } from "@/lib/supabase/database.types";
import { isSupplyDue, loadSupplyLeadDays, SUPPLY_ALERT_TEXT } from "./alerts";
import type { SupplyForecast } from "./forecast";
import { loadSupplyForecast } from "./planning";

type Db = SupabaseClient<Database>;
type Device = Database["public"]["Tables"]["supply_alert_devices"]["Row"];
type Options = {
  db: Db;
  push: PushDeps;
  forecast?: typeof loadSupplyForecast;
  now?: () => string;
};

export function supplyAlertsEnabled(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return env.SUPPLY_ALERTS_ENABLED === "true" || (env.VERCEL_ENV === "production" && env.SUPPLY_ALERTS_ENABLED !== "false");
}

/** One warning per unresolved peptide + strength, irrespective of how many cycles use it.
 * Drop the key when the shortage clears or moves beyond the warning window.
 * A shortage that rolls over each day must not generate a daily notification.
 */
export function supplyAlertKeys(forecast: SupplyForecast, now: string, leadDays: number): string[] {
  if (!forecast.tracking) return [];
  const keys = new Set<string>();
  for (const row of forecast.rows) {
    if (isSupplyDue(row, now, leadDays)) {
      keys.add(createHash("sha256").update(JSON.stringify([row.peptideId, row.strengthMg])).digest("hex"));
    }
  }
  return [...keys].sort();
}

export async function checkSupplyDevice(
  device: Device,
  { db, push, forecast = loadSupplyForecast, now = () => new Date().toISOString() }: Options,
) {
  const lease = device.lease_token;
  if (!lease) return "suppressed";
  const current = () => db.from("supply_alert_devices");
  const settle = async (sent_keys: string[]) => {
    // Leave the check time at the lease's end, so this tick never claims it twice.
    const { error } = await current().update({ sent_keys, lease_token: null }).eq("id", device.id).eq("lease_token", lease);
    if (error) throw new Error("Could not settle a supply check.");
  };
  const due = async () => {
    const at = now();
    const [snapshot, lead] = await Promise.all([forecast(db, device.owner_id, at), loadSupplyLeadDays(db, device.owner_id)]);
    return { keys: supplyAlertKeys(snapshot, at, lead), lead };
  };
  const notify = (keys: string[]) => keys.some((key) => !device.sent_keys.includes(key));
  const initial = await due();
  // Re-read the actual stock and schedule immediately before a prospective
  // send. A correction, pause or lead-time change may have cleared it.
  const { keys, lead } = notify(initial.keys) ? await due() : initial;
  if (!notify(keys)) {
    await settle(keys);
    return "suppressed";
  }

  // The view rechecks tracking, profile, terms, opt-in and shared-device
  // ownership. Never dispatch to a rotated endpoint or after losing a lease.
  const { data: target, error } = await db.from("supply_alert_targets").select("endpoint,p256dh,auth")
    .eq("id", device.id).eq("lease_token", lease).eq("owner_id", device.owner_id)
    .eq("lead_days", lead).gt("next_check_at", new Date().toISOString()).maybeSingle();
  if (error) throw new Error("Could not verify supply opt-in.");
  if (!target || target.endpoint !== device.endpoint || target.auth !== device.auth || target.p256dh !== device.p256dh) {
    return "suppressed";
  }

  const result = await sendPush(
    device,
    { title: "Alpha PR", body: SUPPLY_ALERT_TEXT, tag: "supply-alert", url: "/app/supplies" },
    { ttlSeconds: 300, topic: "supply-alert", urgency: "normal" },
    {
      ...push,
      // This id belongs only to supply alerts. Never disable a dose registration.
      disableGone: async (id) => {
        const { error } = await current().delete().eq("id", id).eq("lease_token", lease)
          .eq("endpoint", device.endpoint).eq("auth", device.auth).eq("p256dh", device.p256dh);
        if (error) throw new Error("Could not remove a retired supply registration.");
      },
    },
  );
  // Only acceptance counts. Failed requests may be retried after the lease;
  // no device or schedule details go into the cron result.
  if (result.status === "sent") await settle(keys);
  return result.status;
}

/** One slow or failing phone must never prevent checking the next owner's stock. */
export async function dispatchSupplyAlerts(options: Options) {
  const summary = { checked: 0, sent: 0, gone: 0, suppressed: 0, failed: 0 };
  const start = Date.now();
  const batch = 6;
  while (summary.checked < 60 && Date.now() - start < 35_000) {
    const { data, error } = await options.db.rpc("claim_supply_alert_devices", { p_limit: batch });
    if (error) throw new Error("Could not claim supply alerts.");
    const devices = data ?? [];
    summary.checked += devices.length;
    await Promise.all(devices.map(async (device) => {
      try {
        summary[await checkSupplyDevice(device, options)]++;
      } catch {
        summary.failed++;
      }
    }));
    if (devices.length < batch) break;
  }
  return summary;
}
