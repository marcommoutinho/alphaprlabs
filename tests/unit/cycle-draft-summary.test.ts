import { describe, expect, it } from "vitest";
import { type BuilderPhase, newBuilderPlan, newPhase } from "@/lib/cycles/builder";
import { draftSummary } from "@/lib/cycles/edit-summary";

function single(patch: Partial<BuilderPhase> = {}) {
  const plan = newBuilderPlan("peptide");
  plan.unit = "mcg";
  plan.phases[0] = { ...plan.phases[0], dose: "400", length: "56", ...patch };
  return plan;
}

describe("New cycle schedule summaries", () => {
  const common = single();
  const weekday = single({ frequency: "weekdays", days: [1, 2, 3, 4, 5] });

  it("only abbreviates after three complete schedules and keeps the whole schedule accessible", () => {
    const unfinished = single({ dose: "" });
    const small = draftSummary([common, common, unfinished]);
    expect(small.shared).toBeUndefined();
    expect(small.rows[0].line).toBe("400 mcg · Daily · 8:00 AM · 56 days");
    expect(small.rows[2].pending).toBe("Set its amount and days");
    const { shared, rows } = draftSummary([common, common, common, common, weekday, unfinished]);
    expect(shared?.count).toBe(4);
    expect(rows[0].line).toBe("");
    expect(rows[4]).toMatchObject({ line: "Weekdays", full: "400 mcg, Weekdays, 8:00 AM, 56 days" });
  });

  it("shows the full lines if there is no strict majority of matching whole schedules", () => {
    const groups = draftSummary([common, common, common, weekday, single({ length: "14" }), single({ time: "08:15" })]);
    expect(groups.shared).toBeUndefined();
    expect(groups.rows.every(row => row.line?.includes("400 mcg"))).toBe(true);
  });

  it("never counts the same dose on different days as a match or hides a break", () => {
    const phasePlan = single();
    phasePlan.phases.push(newPhase(phasePlan, "break"));
    const { rows, shared } = draftSummary([common, common, common, single({ day: "3" }), phasePlan]);
    expect(shared?.count).toBe(3);
    expect(rows[3].line).toBe("Days 3–58");
    expect(rows[4].line).toBe("Phase 1 · Break");
  });

  it("keeps invalid frequency choices out of shared schedules", () => {
    const { rows, shared } = draftSummary([common, common, single({ frequency: "weekdays", days: [] })]);
    expect(shared).toBeUndefined();
    expect(rows[2].pending).toBe("Finish its schedule");
  });
});
