import { shortDate } from "@/lib/alpha/format";
import type { BuilderPlan } from "@/lib/cycles/builder";
import type { SupplyRow } from "@/lib/supplies/forecast";
import { onHand } from "@/components/research/supplies/supply-card";

export function VialCount({ row }: { row?: SupplyRow }) {
  if (row?.requiredVials == null) return null;
  return (
    <span className="pn">
      <b aria-label={`${row.requiredVials} ${row.requiredVials === 1 ? "vial" : "vials"} needed`}>{row.requiredVials}</b>
      {!!row.additionalVials && <em>{row.additionalVials} short</em>}
    </span>
  );
}

export function PlanVials({ row, plan, incomplete, tracking }: {
  row?: SupplyRow;
  plan: BuilderPlan;
  incomplete?: string;
  tracking: boolean;
}) {
  const entries = row && `${row.entries} ${row.entries === 1 ? "entry" : "entries"} · ${row.plannedMg} mg`;
  const invalid = incomplete || !row || row.issues.includes("invalid-plan");
  const needed = !row || invalid ? null : row.entries ? row.requiredVials : 0;
  const trouble = plan.phases.find(p => p.frequency === "weekdays" && !p.days.length || p.frequency === "every" && !Number(p.every));
  const shortage = row?.firstUncovered && row.additionalVials;
  return (
    <div className="pvr" aria-live="polite" aria-atomic data-testid="plan-vials">
      <strong>{needed ?? "—"}<small>{!needed ? "vials" : needed === 1 ? "vial needed" : "vials needed"}</small></strong>
      {!row || invalid ? (
        <p>{incomplete === "Set its amount and days" ? "Add an amount and days to count vials" :
          trouble?.frequency === "weekdays" ? "Pick at least one weekday to count vials" :
          trouble?.frequency === "every" ? "Add how many days apart to count vials" : "Finish its schedule"}</p>
      ) : !row.entries ? (
        <p>No day in its length matches this schedule</p>
      ) : row.issues.includes("exceeds-vial") ? (
        <p>One entry is more than a whole vial · {entries}</p>
      ) : needed == null ? (
        <p>{entries} · add a vial strength to count vials</p>
      ) : !tracking ? (
        <p>{entries} · your own vials aren’t tracked</p>
      ) : shortage && row.firstUncovered ? (
        <p className="x">You have {Math.max(0, needed - shortage)} · {shortage} more needed from <time>{shortDate(row.firstUncovered)}</time></p>
      ) : row.additionalVials === 0 && row.lastDate ? (
        <p>You have {onHand(row)} · covered to <time>{shortDate(row.lastDate)}</time></p>
      ) : <p>{row.name} can’t be counted yet</p>}
    </div>
  );
}
