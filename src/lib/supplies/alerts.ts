import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysToDate, wallOf } from "@/lib/doses/rules";
import type { Database } from "@/lib/supabase/database.types";
import type { SupplyRow } from "./forecast";

export const DEFAULT_SUPPLY_LEAD = 7;
export const SUPPLY_ALERT_TEXT = "A supply reminder is ready. Open to view.";
export const validLeadDays = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 60;

export async function loadSupplyLeadDays(db: SupabaseClient<Database>, ownerId: string): Promise<number> {
  const { data, error } = await db.from("supply_alert_preferences").select("lead_days").eq("owner_id", ownerId).maybeSingle();
  if (error) throw new Error("Could not read the supply alert preference.");
  return data?.lead_days ?? DEFAULT_SUPPLY_LEAD;
}

/** Calendar days in the first uncovered entry's own zone, including DST changes. */
export function supplyWarningDay(row: SupplyRow, leadDays: number): string | null {
  if (!row.firstUncovered || !row.strengthMg || !row.additionalVials || !validLeadDays(leadDays)) return null;
  return addDaysToDate(row.firstUncovered, -leadDays);
}

export function isSupplyDue(row: SupplyRow, now: string, leadDays: number): boolean {
  const warning = supplyWarningDay(row, leadDays);
  if (!warning || !row.firstUncovered) return false;
  const today = wallOf(now, row.timeZone).slice(0, 10);
  return today >= warning && today <= row.firstUncovered;
}
