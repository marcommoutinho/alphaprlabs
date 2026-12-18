import { SupplyAlerts } from "@/components/research/supplies/supply-alerts";
import { requireResearcher } from "@/lib/auth/session";
import { listCyclePeptides } from "@/lib/cycles/service";
import { createClient } from "@/lib/supabase/server";
import { loadSupplyLeadDays } from "@/lib/supplies/alerts";
import { loadSupplyForecast } from "@/lib/supplies/planning";

export default async function SupplyAlertsPage() {
  const person = await requireResearcher("/app/supplies/alerts");
  const db = await createClient();
  const [lead, forecast, peptides] = await Promise.all([
    loadSupplyLeadDays(db, person.id),
    loadSupplyForecast(db, person.id, new Date().toISOString()),
    listCyclePeptides(db),
  ]);
  const first = forecast.tracking
    ? forecast.rows.filter((row) => row.firstUncovered).sort((a, b) => a.firstUncovered!.localeCompare(b.firstUncovered!))[0]
    : null;
  const warning = first ? { ...first, name: peptides.find((p) => p.id === first.peptideId)?.name ?? first.name } : null;
  return <SupplyAlerts userId={person.id} lead={lead} warning={warning} vapid={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""} />;
}
