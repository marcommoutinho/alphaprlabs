import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { listCycles } from "@/lib/cycles/service";
import { confirmationsByCycle, listDoseRecords, listDoseSkips } from "@/lib/doses/service";
import { getSupplyTracking, listMixtures, listPersonalVials } from "@/lib/mixtures/service";
import { deductionsOfVials } from "./service";
import { forecastSupply, supplyContext } from "./forecast";

type Db = SupabaseClient<Database>;

// Sizes entered without mixing a vial, keyed by the stable plan id. Keep
// decimals as strings even when a plan needs more precision than a JS number.
export async function planStrengths(db: Db, ownerId: string) {
  const sizes = new Map<string, string>();
  let after: string | undefined;
  for (;;) {
    const query = db.from("cycle_plans").select("id,planned_vial_mg::text")
      .eq("owner_id", ownerId).not("planned_vial_mg", "is", null);
    const { data, error } = await (after ? query.gt("id", after) : query).order("id").limit(1000);
    if (error) throw new Error("Could not read planned vial sizes.");
    for (const row of data) if (row.planned_vial_mg) sizes.set(row.id, String(row.planned_vial_mg));
    if (data.length < 1000) return sizes;
    after = data[data.length - 1].id;
  }
}

// Use one owner-scoped snapshot for the builder, detail and phone rechecks.
// A preview only needs the balances of unfinished vials, never their labels.
export async function loadSupplyData(db: Db, ownerId: string) {
  const tracking = getSupplyTracking(db, ownerId);
  const stock = tracking.then(on => on ? listPersonalVials(db, ownerId) : []);
  const [cycles, records, skips, mixtures, strengths, vials, deductions] = await Promise.all([
    listCycles(db, ownerId), listDoseRecords(db, ownerId), listDoseSkips(db, ownerId),
    listMixtures(db, ownerId), planStrengths(db, ownerId), stock,
    stock.then(all => deductionsOfVials(db, all.filter(v => !v.finishedAt).map(v => v.id))),
  ]);
  return { cycles, mixtures, strengths, vials, deductions, tracking: await tracking, confirmations: confirmationsByCycle(records, skips) };
}

// A service-role caller must supply the owner from the claimed device.
// No peptide names or other display data are needed on the lock screen.
export async function loadSupplyForecast(db: Db, ownerId: string, now: string) {
  const data = await loadSupplyData(db, ownerId);
  return forecastSupply(supplyContext({ ...data, now, editingCycleId: null }));
}
