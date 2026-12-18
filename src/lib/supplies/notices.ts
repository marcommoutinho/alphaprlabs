import { shortDate } from "@/lib/alpha/format";
import { daysBetween } from "@/lib/cycles/geometry";
import { localDateOf } from "@/lib/schedule/zone";
import { isSupplyDue, supplyWarningDay } from "./alerts";
import type { SupplyForecast, SupplyRow } from "./forecast";

export function supplyNotices(forecast: SupplyForecast, now: string, leadDays: number) {
  const rows = forecast.tracking ? forecast.rows.filter(r => r.remainingEntries) : [];
  const shortages = rows.filter(r => r.firstUncovered && r.additionalVials)
    .sort((a, b) => a.firstUncovered!.localeCompare(b.firstUncovered!));
  const due = shortages.filter(r => isSupplyDue(r, now, leadDays));
  const next = shortages.find(r => !isSupplyDue(r, now, leadDays));
  const warning = next && supplyWarningDay(next, leadDays);
  const missing = rows.filter(r => r.additionalVials == null);
  const label = (r: SupplyRow) => rows.some(p => p !== r && p.peptideId === r.peptideId) && r.strengthMg
    ? r.name + " · " + r.strengthMg + " mg" : r.name;
  const coverage = !rows.length || shortages.length ? null : missing.length
    ? missing.map(label).join(", ") + " can’t be counted yet"
    : forecast.lastDate ? "Every planned entry is covered to " + shortDate(forecast.lastDate) + "." : null;
  const notices = due.map(row => {
    const date = row.firstUncovered!;
    const days = daysBetween(localDateOf(now, row.timeZone), date);
    const quantity = row.additionalVials!;
    return {
      name: label(row), peptide: row.peptideId, strength: row.strengthMg!,
      need: quantity + " more " + (quantity === 1 ? "vial" : "vials"),
      date: shortDate(date), when: days > 0 ? "in " + days + (days === 1 ? " day" : " days") : "today",
    };
  });
  return { notices, coverage, upcoming: warning && next ? label(next) + " warning starts " + shortDate(warning) : null };
}
export type SupplyNotices = ReturnType<typeof supplyNotices>;
