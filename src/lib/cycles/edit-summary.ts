import { clock12, mgFromUnit } from "@/lib/alpha/format";
import { isPositiveDecimal } from "@/lib/calculator/decimal";
import { type BuilderPhase, type BuilderPlan, type BuilderState, phaseNames, scheduleIssues } from "./builder";
import { daysLabel } from "./geometry";

function frequency(phase: BuilderPhase) {
  if (phase.frequency === "daily") return "Daily";
  if (phase.frequency === "every") return `Every ${phase.every || "—"} days`;
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return phase.days.map(day => names[day]).join(", ") || "—";
}

function amount(phase: BuilderPhase, plan: BuilderPlan) {
  return isPositiveDecimal(phase.dose) ? `${phase.dose} ${plan.unit}` : "—";
}

function span(phase: BuilderPhase) {
  const first = Number(phase.day);
  const length = Number(phase.length);
  return first > 0 && length > 0 ? daysLabel(first, first + length - 1) : "Set its days";
}

/** A phase with different dates, breaks or multiple amounts never inherits a one-line default. */
export function editLine(plan: BuilderPlan, totalDays?: number) {
  const active = plan.phases.filter(p => p.lock !== "ended");
  if (!active.length) return "Done";
  const [p] = active;
  if (active.length !== 1) return phaseNames(active).join(" · ");
  const line = p.kind === "break" ? "Break" : [amount(p, plan), frequency(p), clock12(p.time) || "—"].join(" · ");
  return p.day === "1" && Number(p.length) === totalDays ? line : `${line} · ${span(p)}`;
}

export function sharedLine(plans: readonly BuilderPlan[], totalDays: number) {
  const counts = new Map<string, number>();
  for (const plan of plans) {
    if (plan.phases.length !== 1 || plan.phases[0].kind !== "active" || plan.phases[0].lock === "ended") continue;
    const line = editLine(plan, totalDays);
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  return [...counts].find(([, count]) => count > plans.length / 2 && count > 1)?.[0];
}

/** A new cycle only abbreviates a schedule when a majority follows that
 * exact schedule. Never compose a default from independent field counts. */
export function draftSummary(plans: readonly BuilderPlan[]) {
  const rows = plans.map((plan) => {
    const p = plan.phases[0];
    if (scheduleIssues(plan, "").length) {
      const missing = plan.phases.some(phase => !Number(phase.length) ||
        (phase.kind === "active" && !isPositiveDecimal(mgFromUnit(phase.dose, plan.unit))));
      return { pending: missing ? "Set its amount and days" : "Finish its schedule" };
    }
    if (plan.phases.length !== 1 || p.kind !== "active") return { detail: editLine(plan) };
    const weekdays = p.frequency === "weekdays" && p.days.length === 5 && !p.days.includes(0) && !p.days.includes(6);
    const length = Number(p.length);
    return { fields: [
      amount(p, plan), weekdays ? "Weekdays" : frequency(p), clock12(p.time),
      p.day === "1" ? `${length} ${length === 1 ? "day" : "days"}` : span(p),
    ] };
  });
  const counts = new Map<string, { fields: string[]; count: number }>();
  for (const { fields } of rows) {
    if (!fields) continue;
    const key = fields.join("|");
    const match = counts.get(key);
    if (match) match.count++;
    else counts.set(key, { fields, count: 1 });
  }
  const complete = rows.filter(row => !row.pending).length;
  const shared = complete >= 3 ? [...counts.values()].find(row => row.count > plans.length / 2) : undefined;
  return {
    shared,
    rows: rows.map(({ fields, pending, detail }) => ({
      pending,
      full: fields?.join(", "),
      line: fields?.filter((value, i) => value !== shared?.fields[i]).join(" · ") ?? detail,
    })),
  };
}

export type EditChange = {
  peptideId?: string;
  schedule: boolean;
  label: string;
  before: string;
  after: string;
};

/** Compare the actual editable fields, ignoring inactive frequency inputs and unit-only conversions. */
export function editChanges(initial: BuilderState, state: BuilderState) {
  const changes: EditChange[] = [];
  const add = (label: string, before: string, after: string, peptideId?: string, schedule = false) => {
    if (before !== after) changes.push({ label, before, after, peptideId, schedule });
  };
  add("Name", initial.name, state.name);
  add("Goal", initial.goal, state.goal);
  add("Starting baseline", initial.baseline, state.baseline);
  add("Time zone", initial.timeZone, state.timeZone);
  if (state.start !== initial.start) add("Start", initial.start, state.start);
  const saved = new Map(initial.plans.map(p => [p.peptideId, p]));
  for (const plan of state.plans) {
    const id = plan.peptideId;
    const prior = saved.get(id);
    saved.delete(id);
    if (!prior) {
      add("Add peptide", "", editLine(plan), id);
      continue;
    }
    if (plan === prior) continue;
    const old = new Map(prior.phases.map(p => [p.key, p]));
    const names = phaseNames(plan.phases);
    plan.phases.forEach((phase, i) => {
      const prev = old.get(phase.key);
      old.delete(phase.key);
      if (!prev) {
        add(names[i], "", span(phase), id);
        return;
      }
      const label = (field: string) => plan.phases.length === 1 ? field : `${names[i]} · ${field}`;
      add(label("Starts on day"), prev.day, phase.day, id);
      add(label("Length (days)"), prev.length, phase.length, id);
      if (phase.kind === "break") return;
      if (mgFromUnit(prev.dose, prior.unit) !== mgFromUnit(phase.dose, plan.unit)) {
        add(label("Amount"), amount(prev, prior), amount(phase, plan), id, true);
      }
      add(label("Frequency"), frequency(prev), frequency(phase), id, true);
      add(label("Time"), clock12(prev.time), clock12(phase.time), id, true);
    });
    for (const removed of old.values()) {
      add(removed.kind === "break" ? "Remove break" : "Remove phase", span(removed), "", id);
    }
    const a = prior.mix, b = plan.mix;
    add("Vial (mg)", a.vialMg, b.vialMg, id);
    add("BAC water (mL)", a.liquidMl, b.liquidMl, id);
    if (a.vialMg || b.vialMg || a.liquidMl || b.liquidMl) {
      add("Syringe (units)", String(a.syringe), String(b.syringe), id);
      add("Line spacing", a.lineSpacing, b.lineSpacing, id);
    }
  }
  for (const removed of saved.values()) add("Remove", editLine(removed), "", removed.peptideId);
  return changes;
}
