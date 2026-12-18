import { VialsScreen } from "@/components/research/supplies/vials-screen";
import { requireResearcher } from "@/lib/auth/session";
import { listCycles, listCyclePeptides } from "@/lib/cycles/service";
import { confirmationsByCycle, listDoseRecords, listDoseSkips } from "@/lib/doses/service";
import { getSupplyTracking, listMixtures, listPersonalVials } from "@/lib/mixtures/service";
import { listDeductions } from "@/lib/supplies/service";
import { suppliesView } from "@/lib/supplies/view";
import { ForecastRefresh } from "@/components/research/supplies/forecast-refresh";
import { forecastSupply, supplyContext } from "@/lib/supplies/forecast";
import { planStrengths } from "@/lib/supplies/planning";
import { loadSupplyLeadDays } from "@/lib/supplies/alerts";
import { supplyNotices } from "@/lib/supplies/notices";
import { createClient } from "@/lib/supabase/server";

/**
 * R7 Supplies · Vials, for the signed-in researcher's own vials only (a
 * granted admin reads other people's supplies in A8, S17, never here).
 * Optional: "Track vials" turns it on. Each vial's estimated remaining is
 * its strength minus the confirmed doses (and corrections) recorded on it;
 * low stock is judged against the next planned dose of the plans using its
 * mixture.
 */
export default async function SuppliesPage({ searchParams }: { searchParams: Promise<{ vial?: string | string[]; peptide?: string; strength?: string }> }) {
  const person = await requireResearcher("/app/supplies");
  const db = await createClient();
  const [tracking, vials, mixtures, library, deductions, records, cycles, skips, strengths, leadDays] = await Promise.all([
    getSupplyTracking(db, person.id),
    listPersonalVials(db, person.id),
    listMixtures(db, person.id),
    listCyclePeptides(db),
    listDeductions(db, person.id),
    listDoseRecords(db, person.id),
    listCycles(db, person.id),
    listDoseSkips(db, person.id),
    planStrengths(db, person.id),
    loadSupplyLeadDays(db, person.id),
  ]);

  const inputs = {
    tracking,
    vials,
    mixtures,
    peptides: new Map(library.map((peptide) => [peptide.id, peptide])),
    deductions,
    doses: records,
    cycles,
    confirmations: confirmationsByCycle(records, skips),
    now: new Date(),
  };
  const view = suppliesView(inputs);
  const context = supplyContext({ ...inputs, strengths, editingCycleId: null });
  const forecast = forecastSupply(context);

  const { vial, peptide, strength } = await searchParams;
  const match = context.stock.find(s => s.peptideId === peptide && s.strengthMg === strength);
  return (
    <>
      <ForecastRefresh now={context.now} zones={context.commitments.map(c => c.timeZone)} />
      <VialsScreen view={view} initialVial={typeof vial === "string" ? vial : match?.id ?? null}
        initialShortage={peptide && strength ? peptide + ":" + strength : null}
        forecast={forecast} coverage={supplyNotices(forecast, context.now, leadDays).coverage} leadDays={leadDays} />
    </>
  );
}
