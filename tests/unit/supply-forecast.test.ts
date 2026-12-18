import { describe, expect, it } from "vitest";
import { builderForEdit, newBuilderPlan, type BuilderState } from "@/lib/cycles/builder";
import type { CycleRecord, CycleRevision } from "@/lib/cycles/rules";
import type { Mixture } from "@/lib/mixtures/rules";
import type { PersonalVial } from "@/lib/mixtures/service";
import type { ActivePhase, Confirmation } from "@/lib/schedule/engine";
import { forecastSupply, supplyContext, type SupplyInput } from "@/lib/supplies/forecast";

const now = "2027-02-10T17:00:00Z"; // noon in Toronto
const zone = "America/Toronto";
const createdAt = "2027-01-01T00:00:00Z";
const day = (n: number) => "2027-02-" + String(n).padStart(2, "0");
const peptideId = "compound";
const dose = (start: number, end: number, doseMg = "1", everyDays = 1): ActivePhase => ({
  kind: "active", id: "phase", start: day(start), end: day(end), doseMg, time: "08:00", schedule: { type: "interval", everyDays },
});
function cycle(id: string, phase: ActivePhase, overrides: Partial<CycleRevision> = {}): CycleRecord {
  return {
    id, ownerId: "researcher", name: id, goal: "test", baseline: "", templateId: null, templateName: "",
    templateGuidance: "", templateUpdatedAt: null, version: 1, currentRevision: 1, createdAt, updatedAt: createdAt,
    revisions: [{
      id: "v1", number: 1, timeZone: zone, createdAt,
      plans: [{ planId: id, peptideId, effectiveFrom: null, phases: [phase] }],
      ...overrides,
    }],
  };
}
function mixture(planIds = ["a"], vialMg = "1", id = "mix"): Mixture {
  return {
    id, ownerId: "researcher", peptideId, version: 1, setupNumber: 1, setupId: "setup", createdAt, setupSince: createdAt,
    setup: { vialMg, liquidMl: "2", syringe: 100, lineSpacing: "2" }, planIds,
  };
}
function vial(id: string, strengthMg = "1", mixtureId: string | null = null): PersonalVial {
  return { id, peptideId, strengthMg, mixtureId, label: id, createdAt, mixedAt: mixtureId ? createdAt : null, finishedAt: null };
}
function context(overrides: Partial<SupplyInput> = {}) {
  return supplyContext({
    tracking: true, now, vials: [], deductions: [], cycles: [], confirmations: new Map(), mixtures: [],
    peptides: new Map([[peptideId, { name: "Compound" }]]),
    ...overrides,
  });
}
function build(start: number, length: number, amount: string, vialMg: string): BuilderState {
  const plan = newBuilderPlan(peptideId);
  plan.mix.vialMg = vialMg;
  Object.assign(plan.phases[0], { length: String(length), dose: amount, frequency: "daily" });
  return {
    cycleId: null, version: null, templateId: null, name: "", goal: "", baseline: "", timeZone: zone,
    start: day(start), plans: [plan], links: {}, removed: {},
  };
}

describe("personal supply forecast", () => {
  it("uses exact decimal arithmetic, including a strength-only draft and an exact fit", () => {
    const draft = build(10, 3, "100", "0,3");
    draft.plans[0].unit = "mcg";
    const state = context({ vials: [vial("one", "0.300")] });
    const before = JSON.stringify({ state, draft });
    const forecast = forecastSupply(state, draft);
    expect(forecast.rows[0]).toMatchObject({
      name: "Compound", strengthMg: "0.3", entries: 3, plannedMg: "0.3", remainingMg: "0.3",
      requiredVials: 1, unopened: 1, additionalVials: 0, coveredEntries: 3, issues: [], firstUncovered: null,
    });
    expect(JSON.stringify({ state, draft })).toEqual(before);
    expect(forecastSupply(JSON.parse(JSON.stringify(state)), draft)).toEqual(forecast);
  });

  it("shows the first uncovered local day and clears it as soon as the spare is present", () => {
    const draft = build(10, 3, "1", "1");
    const vials = [vial("one"), vial("two")];
    expect(forecastSupply(context({ vials }), draft).rows[0]).toMatchObject({
      requiredVials: 3, unopened: 2, additionalVials: 1, coveredEntries: 2, firstUncovered: day(12), timeZone: zone,
    });
    expect(forecastSupply(context({ vials: [...vials, vial("three")] }), draft).rows[0]).toMatchObject({
      additionalVials: 0, firstUncovered: null,
    });
  });

  it("separates unknown stock, an empty tracked inventory and missing strength", () => {
    const draft = build(10, 2, "0.5", "1");
    expect(forecastSupply(context({ tracking: false, vials: [vial("one")] }), draft).rows[0]).toMatchObject({
      requiredVials: 1, openMg: null, unopened: null, coveredEntries: null, additionalVials: null, firstUncovered: null,
    });
    expect(forecastSupply(context(), draft).rows[0]).toMatchObject({
      openMg: "0", unopened: 0, additionalVials: 1, coveredEntries: 0, firstUncovered: day(10),
    });
    draft.plans[0].mix.vialMg = "";
    expect(forecastSupply(context(), draft).rows[0]).toMatchObject({
      requiredVials: null, additionalVials: null, plannedMg: "1", issues: ["missing-strength"],
    });
  });

  it("counts whole entries, sets aside partial remainders, and withholds counts for an oversized entry", () => {
    const vials = [vial("mix", "1", "mix"), vial("spare")];
    const stock = context({ vials, deductions: [{ vialId: "mix", amountMg: "0.5" }] });
    const draft = build(10, 3, "0.6", "1");
    draft.plans[0].mix.mixtureId = "mix";
    draft.plans[0].mix.liquidMl = "2";
    expect(forecastSupply(stock, draft).rows[0]).toMatchObject({
      requiredVials: 3, openMg: "0.5", unopened: 1, coveredEntries: 1,
      additionalVials: 2, firstUncovered: day(11), leftoverMg: "1.3",
    });
    expect(forecastSupply(context(), build(10, 1, "1.000001", "1")).rows[0]).toMatchObject({
      requiredVials: null, additionalVials: null, firstUncovered: null, issues: ["exceeds-vial"],
    });
  });

  it("uses the linked mixture over a standalone strength and honors corrections and undo", () => {
    const input = {
      cycles: [cycle("a", dose(10, 12, "0.2"))], strengths: new Map([["a", "5"]]), mixtures: [mixture()],
      vials: [vial("used", "1", "mix")],
    };
    const deduction = { vialId: "used", amountMg: "0.6" };
    const correction = { vialId: "used", amountMg: "-0.2", kind: "correction" as const };
    expect(forecastSupply(context({ ...input, deductions: [deduction] })).rows[0]).toMatchObject({
      strengthMg: "1", openMg: "0.4", firstUncovered: day(12),
    });
    expect(forecastSupply(context({ ...input, deductions: [deduction, correction] })).rows[0]).toMatchObject({
      openMg: "0.6", firstUncovered: null,
    });
    expect(forecastSupply(context(input)).rows[0]).toMatchObject({ openMg: "1", firstUncovered: null });
  });

  it("excludes finished, mismatched, ambiguous and negative stock without borrowing across mixtures", () => {
    const state = context({
      cycles: [cycle("a", dose(10, 10))], mixtures: [mixture()],
      vials: [
        { ...vial("finished"), finishedAt: now }, vial("wrong", "2"), vial("wrong mix", "1", "other"),
        { ...vial("orphan"), mixedAt: createdAt }, { ...vial("different"), peptideId: "other" },
        vial("over", "1", "mix"),
      ],
      deductions: [{ vialId: "over", amountMg: "1.1" }],
    });
    expect(state.stock.find((v) => v.id === "over")?.remainingMg).toBe("-0.1");
    expect(forecastSupply(state).rows[0]).toMatchObject({
      openMg: "0", unopened: 0, additionalVials: 1, issues: expect.arrayContaining(["mismatch", "ambiguous", "negative"]),
    });
    const conflicts = context({
      cycles: [cycle("a", dose(10, 10))], mixtures: [mixture()],
      vials: [vial("one", "1", "mix"), vial("two", "1", "mix")],
    });
    expect(forecastSupply(conflicts).rows[0]).toMatchObject({ openMg: "0", issues: ["ambiguous"] });
  });

  it("shares one linked balance and spare in time order across two cycles and a competing draft", () => {
    const state = context({
      cycles: [cycle("b", dose(11, 12, "0.5")), cycle("a", dose(10, 10, "0.5"))],
      mixtures: [mixture(["a", "b"])], vials: [vial("mixed", "1", "mix"), vial("spare")],
      deductions: [{ vialId: "mixed", amountMg: "0.5" }],
    });
    const forecast = forecastSupply(state);
    expect(forecast.rows).toHaveLength(1);
    expect(forecast.rows[0]).toMatchObject({ entries: 3, additionalVials: 0, openMg: "0.5", unopened: 1 });
    const draft = build(13, 2, "0.5", "1");
    draft.plans[0].mix.mixtureId = "mix";
    draft.plans[0].mix.liquidMl = "2";
    expect(forecastSupply(state, draft).rows[0]).toMatchObject({
      entries: 2, additionalVials: 1, coveredEntries: 0, firstUncovered: day(13),
    });
    expect(forecastSupply(state, undefined, "b").rows[0]).toMatchObject({ entries: 2, additionalVials: 0 });
    expect(forecastSupply(state)).toEqual(forecast);
  });

  it("removes a cleared mixture's open vial and replays changes for other plans sharing the setup", () => {
    const saved = cycle("a", dose(10, 10, "0.75"));
    const input = { cycles: [saved], mixtures: [mixture()] };
    const draft = build(11, 1, "0.75", "1");
    draft.plans[0].mix.mixtureId = "mix";
    draft.plans[0].mix.liquidMl = "2";
    const stock = context({ ...input, vials: [vial("open", "1", "mix")] });
    expect(forecastSupply(stock, draft).rows[0]).toMatchObject({ openMg: "1", additionalVials: 1 });
    draft.plans[0].mix.liquidMl = "";
    expect(forecastSupply(stock, draft).rows[0]).toMatchObject({ openMg: "0", additionalVials: 1 });
    draft.plans[0].mix.liquidMl = "2";
    draft.plans[0].mix.vialMg = "1.4";
    const changed = context({ ...input, vials: [vial("new", "1.4")] });
    expect(forecastSupply(changed, draft).rows[0]).toMatchObject({ additionalVials: 1, firstUncovered: day(11) });
    expect(changed.commitments[0].strengthMg).toBe("1");
  });

  it("does not allocate a spare twice; changing an earlier cycle moves a shortage forward", () => {
    const cycles = [cycle("a", dose(10, 10)), cycle("b", dose(11, 12))];
    const state = context({
      cycles, strengths: new Map([["a", "1"], ["b", "1.0"]]), vials: [vial("one"), vial("two")],
    });
    expect(forecastSupply(state, undefined, "a").rows[0]).toMatchObject({ additionalVials: 0 });
    expect(forecastSupply(state, undefined, "b").rows[0]).toMatchObject({ additionalVials: 1, firstUncovered: day(12) });
    expect(forecastSupply(state).rows[0]).toMatchObject({ entries: 3, coveredEntries: 2, additionalVials: 1, firstUncovered: day(12) });
    const revised = context({
      cycles: [cycle("a", dose(10, 11)), cycles[1]], strengths: new Map([["a", "1"], ["b", "1"]]),
      vials: [vial("one"), vial("two")],
    });
    expect(forecastSupply(revised).rows[0]).toMatchObject({ additionalVials: 2, firstUncovered: day(11) });
  });

  it("retains today's outstanding entries and excludes older unresolved days, recorded entries and skips", () => {
    const key = (index: number) => "a:phase:" + index;
    const taken: Confirmation = { key: key(1), actualAt: day(9) + "T13:00Z", recordedAt: now };
    const skip: Confirmation = { key: key(3), actualAt: now, recordedAt: now, skipped: true };
    const input = {
      cycles: [cycle("a", dose(8, 12))], strengths: new Map([["a", "1"]]),
      confirmations: new Map([["a", [taken, skip]]]), vials: [vial("one")],
    };
    const row = forecastSupply(context(input)).rows[0];
    expect(row).toMatchObject({
      entries: 5, plannedMg: "5", remainingEntries: 2, remainingMg: "2", coveredEntries: 1, firstUncovered: day(12),
    });
    expect(forecastSupply(context({ ...input, now: day(11) + "T05:00:00Z" })).rows[0]).toMatchObject({
      remainingEntries: 1, firstUncovered: null,
    });
  });

  it("uses a late confirmation's interval shift and revision time zone for the first uncovered date", () => {
    const current = cycle("a", dose(8, 16, "1", 2));
    const actualAt = day(9) + "T21:00:00Z";
    const recorded = { key: "a:phase:0", actualAt, recordedAt: actualAt };
    const input = { cycles: [current], strengths: new Map([["a", "1"]]), confirmations: new Map([["a", [recorded]]]) };
    expect(forecastSupply(context(input)).rows[0]).toMatchObject({ firstUncovered: day(11), remainingEntries: 3 });
    current.revisions = [...current.revisions, {
      ...current.revisions[0], id: "v2", number: 2, timeZone: "America/Vancouver", createdAt: now,
      plans: [{ ...current.revisions[0].plans[0], effectiveFrom: day(12) }],
    }];
    const after = forecastSupply(context({ ...input, vials: [vial("one")] }));
    expect(after.rows[0]).toMatchObject({ firstUncovered: day(13), timeZone: "America/Vancouver", entries: 4 });
  });

  it("replaces the edited plan's future and preserves settled history and today's due amount", () => {
    const saved = cycle("a", dose(8, 12, "0.5"));
    const confirmations = [{ key: "a:phase:1", actualAt: day(9) + "T13:00Z", recordedAt: day(9) + "T13:00Z" }];
    const mixtures = [mixture()];
    const state = context({
      cycles: [saved], mixtures, confirmations: new Map([["a", confirmations]]), vials: [vial("spare")], editingCycleId: "a",
    });
    const { initial } = builderForEdit(saved, confirmations, mixtures, new Date(now));
    expect(forecastSupply(state, initial)).toEqual(forecastSupply(state, undefined, saved.id));
    const original = JSON.stringify(state);
    const plan = initial.plans[0];
    const phases = plan.phases.map((p) => ({ ...p, dose: "1000" }));
    const draft = { ...initial, plans: [{ ...plan, phases }] };
    const forecast = forecastSupply(JSON.parse(original), draft);
    expect(forecast.rows[0]).toMatchObject({
      entries: 5, plannedMg: "3.5", remainingEntries: 3, remainingMg: "2.5", requiredVials: 4,
      firstDate: day(8), lastDate: day(12), firstUncovered: day(11), additionalVials: 2,
    });
    expect(JSON.stringify(state)).toEqual(original);
    expect(forecastSupply(state).rows[0]).toMatchObject({ plannedMg: "2.5", firstUncovered: day(12) });
  });

  it("orders commitments by instant and reports the shortfall date in the affected zone", () => {
    const east = cycle("a", dose(12, 12), { timeZone: "Pacific/Kiritimati" });
    const west = cycle("b", { ...dose(11, 11), time: "23:00" }, { timeZone: "America/Vancouver" });
    // Feb 12 at 08:00 in UTC+14 comes before Feb 11 at 23:00 in UTC-8.
    const state = context({
      cycles: [west, east], strengths: new Map([["a", "1"], ["b", "1"]]), vials: [vial("one")],
    });
    expect(forecastSupply(state).rows[0]).toMatchObject({
      coveredEntries: 1, firstUncovered: day(11), timeZone: "America/Vancouver",
    });
  });

  it("keeps a future warning even if a past entry was larger than the currently selected strength", () => {
    const phase = { ...dose(8, 12, "2"), doseChanges: [{ from: day(10), doseMg: "0.5" }] };
    const state = context({ cycles: [cycle("a", phase)], strengths: new Map([["a", "1"]]), vials: [vial("one")] });
    expect(forecastSupply(state).rows[0]).toMatchObject({
      requiredVials: null, plannedMg: "5.5", remainingMg: "1.5", firstUncovered: day(12), additionalVials: 1,
    });
  });

  it("separates strengths for the same peptide and never reuses one spare across groups", () => {
    const state = context({
      cycles: [cycle("a", dose(10, 10)), cycle("b", dose(10, 10))],
      strengths: new Map([["a", "1"], ["b", "2"]]), vials: [vial("one")],
    });
    const rows = forecastSupply(state).rows;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ strengthMg: "1", unopened: 1, additionalVials: 0 });
    expect(rows[1]).toMatchObject({ strengthMg: "2", unopened: 0, additionalVials: 1, issues: ["mismatch"] });
  });

  it("omits paused and ended cycles, then uses resume's shifted schedule", () => {
    const input = { strengths: new Map([["a", "1"]]) };
    for (const lifecycle of [{ pausedOn: day(10) }, { endedOn: day(10) }]) {
      const state = context({ ...input, cycles: [cycle("a", dose(8, 12), lifecycle)] });
      expect(forecastSupply(state).rows).toEqual([]);
    }
    const saved = cycle("a", dose(8, 12));
    saved.revisions.push({
      ...saved.revisions[0], id: "resumed", number: 2, createdAt: day(13) + "T10:00Z", heldDays: 3,
      plans: [{
        planId: "a", peptideId, effectiveFrom: day(10),
        phases: [dose(8, 9), { id: "hold", kind: "break", start: day(10), end: day(12) }, { ...dose(13, 15), id: "later" }],
      }],
    });
    const resumed = context({ ...input, now: day(13) + "T11:00Z", cycles: [saved] });
    expect(forecastSupply(resumed).rows[0]).toMatchObject({ remainingEntries: 3, firstUncovered: day(13), lastDate: day(15) });
  });

  it("uses weekdays, breaks, dose changes and start-date changes while excluding invalid partial plans", () => {
    const draft = build(10, 7, "0.1", "1");
    const plan = draft.plans[0];
    const first = plan.phases[0];
    Object.assign(first, { frequency: "weekdays", days: [4, 6] });
    plan.phases.push(
      { ...first, key: "break", kind: "break", day: "8", length: "2" },
      { ...first, key: "second", day: "10", length: "2", dose: "0.3", frequency: "daily" },
    );
    const state = context();
    expect(forecastSupply(state, draft).rows[0]).toMatchObject({ entries: 4, firstDate: day(11), lastDate: day(20), plannedMg: "0.8" });
    expect(forecastSupply(state, { ...draft, start: day(12) }).rows[0]).toMatchObject({ firstDate: day(13), lastDate: day(22) });
    const other = newBuilderPlan("second");
    const mixed = forecastSupply(state, { ...draft, plans: [other, plan] });
    expect(mixed.rows[0].issues).toContain("invalid-plan");
    expect(mixed.rows[1]).toMatchObject({ entries: 4, plannedMg: "0.8" });
  });
});
