import "server-only";
import type { Db } from "@/lib/inventory/service";
import { keysetRows } from "@/lib/keyset";
import type { Database } from "@/lib/supabase/database.types";
import type { DateRange } from "./period";

type Functions = Database["public"]["Functions"];
export type Cash = Functions["admin_business_cash"]["Returns"][number];
export type Redistribution = Functions["admin_business_redistributions"]["Returns"][number];

export async function loadCash(db: Db): Promise<Cash> {
  const { data, error } = await db.rpc("admin_business_cash").single();
  if (error) throw new Error(`Could not load cash: ${error.message}`);
  return data;
}

export async function redistributions(db: Db, range: DateRange) {
  const rows = await keysetRows<Redistribution>((after, limit) => {
    const query = db.rpc("admin_business_redistributions", { p_from: range.from, p_to: range.to });
    return (after ? query.gt("request_key", after.request_key) : query).order("request_key").limit(limit);
  }, "redistributions");
  return rows.sort((a, b) => b.recorded_at.localeCompare(a.recorded_at));
}
