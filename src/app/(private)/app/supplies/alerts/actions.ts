"use server";

import { revalidatePath } from "next/cache";
import { currentResearcher } from "@/lib/auth/session";
import { canonicalEndpoint, deviceIdOf, deviceSubscriptionSchema } from "@/lib/push/device";
import { validLeadDays } from "@/lib/supplies/alerts";
import { createClient } from "@/lib/supabase/server";

export async function saveSupplyLeadDays(ownerId: string, days: unknown): Promise<boolean> {
  if (!validLeadDays(days)) return false;
  const person = await currentResearcher();
  if (!person || person.id !== ownerId) return false;
  const db = await createClient();
  const { error } = await db.from("supply_alert_preferences").upsert({ owner_id: person.id, lead_days: days });
  if (error) return false;
  for (const path of ["/app/supplies/alerts", "/app/supplies", "/app/today"]) revalidatePath(path);
  return true;
}

export type SupplyDeviceResult = "on" | "off" | "failed";

/** An old tab may not register a new session's account. The DB also binds every grant to auth.uid(). */
export async function saveSupplyDevice(ownerId: string, input: unknown): Promise<SupplyDeviceResult> {
  const parsed = deviceSubscriptionSchema.safeParse(input);
  if (!parsed.success || (await currentResearcher())?.id !== ownerId) return "failed";
  const { mode, deviceId, endpoint, keys } = parsed.data;
  const db = await createClient();
  const { data, error } = await db.rpc("set_supply_alert_device", {
    p_mode: mode, p_device_id: deviceId, p_endpoint: endpoint, p_auth: keys.auth, p_p256dh: keys.p256dh,
  });
  if (error) return "failed";
  return data ? "on" : mode === "sync" ? "off" : "failed";
}

export async function supplyDeviceStatus(ownerId: string, device: unknown): Promise<SupplyDeviceResult> {
  const deviceId = deviceIdOf(device);
  if (!deviceId || (await currentResearcher())?.id !== ownerId) return "failed";
  const db = await createClient();
  const { data, error } = await db.from("supply_alert_devices").select("device_id")
    .eq("owner_id", ownerId).eq("device_id", deviceId).maybeSingle();
  return error ? "failed" : data ? "on" : "off";
}

export async function turnOffSupplyDevice(ownerId: string, device: unknown, endpoint: unknown): Promise<boolean> {
  const deviceId = deviceIdOf(device);
  if (!deviceId || (await currentResearcher())?.id !== ownerId) return false;
  const db = await createClient();
  const { data, error } = await db.rpc("set_supply_alert_device", {
    p_mode: "off", p_device_id: deviceId, p_endpoint: canonicalEndpoint(endpoint) ?? undefined,
  });
  return !error && !!data;
}
