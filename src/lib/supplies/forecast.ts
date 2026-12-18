// Personal planning only. Nothing here reserves, opens or deducts a vial.
import { Exact, parseDecimal, plain } from "@/lib/calculator/decimal";
import { formFromBuilder, mixEntry, planLink, type BuilderPlan, type BuilderState } from "@/lib/cycles/builder";
import { reviseCycle } from "@/lib/cycles/revise";
import type { CycleRecord, CycleRevision, DraftPhase } from "@/lib/cycles/rules";
import { cycleStatus, planOccurrences } from "@/lib/cycles/schedule";
import { MIXTURE_LIMITS, type Mixture } from "@/lib/mixtures/rules";
import type { PersonalVial } from "@/lib/mixtures/service";
import { type Confirmation, type Occurrence, type Phase, validatePlan } from "@/lib/schedule/engine";
import { type InstantInput, isValidTimeZone, localDateOf, toInstant } from "@/lib/schedule/zone";
import { type DeductionAmount, vialEstimate } from "./estimate";

export type SupplyStock = {
  id: string;
  peptideId: string;
  strengthMg: string;
  open: boolean;
  mixtureId: string | null;
  remainingMg: string;
};

export type SupplyIssue = "missing-strength" | "mismatch" | "ambiguous" | "negative" | "exceeds-vial" | "invalid-plan";

type Entry = Pick<Occurrence, "key" | "scheduledAt" | "timeZone" | "localDate" | "doseMg"> & { pending: boolean };

export type SupplyCommitment = {
  cycleId: string;
  planId: string;
  peptideId: string;
  strengthMg: string | null;
  mixtureId: string | null;
  timeZone: string;
  entries: Entry[];
  issues: SupplyIssue[];
};

type EditHistory = { revisions: CycleRevision[]; confirmations: Confirmation[] };

/** JSON-safe input for client-side previews. Never includes notes, sites, or consumption history by vial. */
export type SupplyContext = {
  tracking: boolean;
  now: string;
  stock: SupplyStock[];
  commitments: SupplyCommitment[];
  names?: Record<string, string>;
  history?: Record<string, EditHistory>;
};

export type SupplyRow = {
  peptideId: string;
  name: string;
  strengthMg: string | null;
  /** Full planned requirements, even for a draft that starts in the past. */
  entries: number;
  plannedMg: string;
  requiredVials: number | null;
  firstDate: string | null;
  lastDate: string | null;
  /** Only unresolved entries today and ahead. */
  remainingEntries: number;
  remainingMg: string;
  coveredEntries: number | null;
  openMg: string | null;
  unopened: number | null;
  additionalVials: number | null;
  /** Partial balances set aside when an entry requires a fresh vial. */
  leftoverMg: string | null;
  firstUncovered: string | null;
  /** Local zone of the first uncovered occurrence, otherwise the plan's. */
  timeZone: string;
  issues: SupplyIssue[];
};

export type SupplyForecast = {
  tracking: boolean;
  rows: SupplyRow[];
  firstDate: string | null;
  lastDate: string | null;
};

export type SupplyInput = {
  tracking: boolean;
  now: InstantInput;
  vials: readonly PersonalVial[];
  deductions: readonly (DeductionAmount & { vialId: string })[];
  cycles: readonly CycleRecord[];
  confirmations: ReadonlyMap<string, readonly Confirmation[]>;
  mixtures: readonly Mixture[];
  peptides?: ReadonlyMap<string, { name: string }>;
  /** Standalone strength by plan id; a linked mixture takes precedence. */
  strengths?: ReadonlyMap<string, string>;
  /** Pass null for new cycles and read-only views; an id limits replay data to the cycle being edited. */
  editingCycleId?: string | null;
};

function strength(input: string | undefined): string | null {
  const decimal = parseDecimal(input);
  return decimal?.gt(0) && decimal.lte(MIXTURE_LIMITS.vialMg) ? plain(decimal) : null;
}

function stockOf(input: SupplyInput): SupplyStock[] {
  if (!input.tracking) return [];
  const byVial = new Map<string, DeductionAmount[]>();
  for (const deduction of input.deductions) {
    const list = byVial.get(deduction.vialId);
    if (list) list.push(deduction);
    else byVial.set(deduction.vialId, [deduction]);
  }
  const stock = new Map<string, SupplyStock>();
  for (const vial of input.vials) {
    if (vial.finishedAt || stock.has(vial.id)) continue;
    const deductions = byVial.get(vial.id) ?? [];
    const { remainingMg } = vialEstimate(vial.strengthMg, deductions);
    stock.set(vial.id, {
      id: vial.id,
      peptideId: vial.peptideId,
      strengthMg: plain(new Exact(vial.strengthMg)),
      mixtureId: vial.mixtureId,
      // A detached or deleted link does not turn a mixed vial back into a spare.
      open: !!(vial.mixtureId || vial.mixedAt || deductions.length),
      remainingMg,
    });
  }
  return [...stock.values()];
}

function datedEntries(now: string) {
  const today = new Map<string, string>();
  return ({ key, scheduledAt, timeZone, localDate, doseMg, actualAt, skipped }: Occurrence): Entry => {
    let date = today.get(timeZone);
    if (!date) today.set(timeZone, (date = localDateOf(now, timeZone)));
    return { key, scheduledAt, timeZone, localDate, doseMg, pending: !actualAt && !skipped && localDate >= date };
  };
}

// Copy only fields required by the scheduling engine, never any extra recorded dose fields.
function confirmationOf(c: Confirmation): Confirmation {
  return {
    key: c.key,
    actualAt: toInstant(c.actualAt).toString(),
    recordedAt: toInstant(c.recordedAt).toString(),
    ...(c.scheduledAt != null && { scheduledAt: toInstant(c.scheduledAt).toString() }),
    ...(c.skipped && { skipped: true }),
  };
}

export function supplyContext(input: SupplyInput): SupplyContext {
  const now = toInstant(input.now).toString();
  const commitments: SupplyCommitment[] = [];
  const history: Record<string, EditHistory> = {};
  const byPlan = new Map<string, Mixture[]>();
  for (const mixture of input.mixtures) {
    for (const planId of new Set(mixture.planIds)) {
      const links = byPlan.get(planId);
      if (links) links.push(mixture);
      else byPlan.set(planId, [mixture]);
    }
  }
  const entry = datedEntries(now);
  for (const cycle of input.cycles) {
    const revision = cycle.revisions.at(-1);
    if (!revision || cycleStatus(revision, now) === "Ended" || revision.pausedOn) continue;
    const confirmations = input.confirmations.get(cycle.id) ?? [];
    const scheduled = planOccurrences(cycle.revisions, confirmations);
    if (input.editingCycleId === undefined || input.editingCycleId === cycle.id) {
      history[cycle.id] = { revisions: cycle.revisions, confirmations: confirmations.map(confirmationOf) };
    }
    for (const plan of revision.plans) {
      const links = byPlan.get(plan.planId) ?? [];
      const issues: SupplyIssue[] = [];
      const matching = links.filter((mix) => mix.peptideId === plan.peptideId);
      if (matching.length !== links.length) issues.push("mismatch");
      if (links.length > 1) issues.push("ambiguous");
      const mixture = matching.length === 1 && links.length === 1 ? matching[0] : null;
      const strengthMg = links.length
        ? strength(mixture?.setup.vialMg)
        : strength(input.strengths?.get(plan.planId));
      commitments.push({
        cycleId: cycle.id,
        planId: plan.planId,
        peptideId: plan.peptideId,
        strengthMg,
        mixtureId: mixture?.id ?? null,
        timeZone: revision.timeZone,
        entries: (scheduled.get(plan.planId) ?? []).map(entry),
        issues,
      });
    }
  }
  const names = Object.fromEntries(Array.from(input.peptides ?? [], ([id, peptide]) => [id, peptide.name]));
  return { tracking: input.tracking, now, stock: stockOf(input), commitments, history, names };
}

function withIds(phases: readonly DraftPhase[]): Phase[] {
  return phases.map((phase, index) => ({ ...phase, id: phase.id ?? "new" + index }));
}

/**
 * Replay just this plan through the edit rules. A second unfinished plan in
 * the builder must not erase this plan's dates or confirmed interval anchors.
 */
function projectPlan(context: SupplyContext, draft: BuilderState, plan: BuilderPlan, planId: string): Entry[] | null {
  const { timeZone, cycleId } = draft;
  if (!isValidTimeZone(timeZone)) return null;
  const form = formFromBuilder({ ...draft, plans: [plan] }).plans[0];
  const phases: DraftPhase[] = form.phases.map((phase) => {
    const dates = { id: phase.id, start: phase.start, end: phase.end };
    if (phase.kind === "break") return { ...dates, kind: "break" };
    return {
      ...dates,
      kind: "active",
      time: phase.time.trim().replace(/^(\d\d:\d\d):\d\d(?:\.\d+)?$/, "$1"),
      doseMg: phase.mg,
      schedule: phase.schedule === "weekdays"
        ? { type: "weekdays", days: phase.days }
        : { type: "interval", everyDays: /^\d{1,9}$/.test(phase.every.trim()) ? Number(phase.every) : NaN },
    };
  });
  if (validatePlan({ planId, timeZone, phases: withIds(phases) }).length) return null;
  const history = cycleId ? context.history?.[cycleId] : undefined;
  if (cycleId && !history) return null;
  const revisions = history?.revisions.map((revision) => ({
    ...revision,
    plans: revision.plans.filter((stored) => stored.planId === plan.planId),
  })) ?? [];
  const confirmations = history?.confirmations.filter((record) => record.key.startsWith(planId + ":")) ?? [];
  let projected = { planId, peptideId: plan.peptideId, phases: withIds(phases), effectiveFrom: null as string | null };
  if (history) {
    const revised = reviseCycle(revisions, {
      timeZone,
      plans: [{ planId: plan.planId, peptideId: plan.peptideId, phases }],
    }, context.now, confirmations);
    if (!revised.ok) return null;
    const next = revised.plans[0];
    projected = { ...projected, phases: withIds(next.phases), effectiveFrom: next.effectiveFrom };
  }
  const revision = { id: "draft", number: revisions.length + 1, createdAt: context.now, timeZone, plans: [projected] };
  const schedules = planOccurrences([...revisions, revision], confirmations);
  return (schedules.get(planId) ?? []).map(datedEntries(context.now));
}

// Re-run the schedule when its inputs change, not on every keystroke in
// metadata or vial-strength fields. Builder changes replace the phase array.
type Projection = { key: string; entries: Entry[] | null };
const projections = new WeakMap<SupplyContext, WeakMap<BuilderPlan["phases"], Projection>>();

function draftPlans(context: SupplyContext, draft: BuilderState): SupplyCommitment[] {
  let cache = projections.get(context);
  if (!cache) projections.set(context, (cache = new WeakMap()));
  const cycleId = draft.cycleId ?? "draft";
  return draft.plans.map((plan, index) => {
    const planId = plan.planId ?? "draft" + index;
    const key = JSON.stringify([context.now, cycleId, planId, plan.peptideId, plan.unit, draft.start, draft.timeZone, plan.phases]);
    const previous = cache.get(plan.phases);
    const entries = previous?.key === key ? previous.entries : projectPlan(context, draft, plan, planId);
    cache.set(plan.phases, { key, entries });
    const link = mixEntry(plan, planLink(draft, plan));
    return {
      cycleId, planId, peptideId: plan.peptideId, timeZone: draft.timeZone,
      strengthMg: strength(plan.mix.vialMg),
      mixtureId: link && link.kind !== "remove" ? link.mixtureId : null,
      entries: entries ?? [],
      issues: entries ? [] : ["invalid-plan"],
    };
  });
}

type Scheduled = { entry: Entry; mixtureId: string | null; selected: boolean };
const chronological = (a: Scheduled, b: Scheduled) =>
  Date.parse(a.entry.scheduledAt) - Date.parse(b.entry.scheduledAt) || a.entry.key.localeCompare(b.entry.key);

function stockFor(plans: SupplyCommitment[], vials: SupplyStock[], issues: Set<SupplyIssue>) {
  const strengthMg = plans[0].strengthMg;
  const linked = new Set(plans.flatMap((plan) => plan.mixtureId ? [plan.mixtureId] : []));
  const open = new Map<string, InstanceType<typeof Exact>>();
  const seen = new Set<string>();
  let unopened = 0;
  for (const vial of vials) {
    const balance = new Exact(vial.remainingMg);
    if (balance.isNegative()) issues.add("negative");
    if (vial.strengthMg !== strengthMg) {
      issues.add("mismatch");
      continue;
    }
    if (!vial.open) {
      unopened++;
      continue;
    }
    if (!vial.mixtureId || !linked.has(vial.mixtureId)) {
      issues.add("ambiguous");
      continue;
    }
    if (seen.has(vial.mixtureId)) {
      // Never guess between conflicting links, even if one vial appears empty.
      open.delete(vial.mixtureId);
      issues.add("ambiguous");
      continue;
    }
    seen.add(vial.mixtureId);
    if (balance.gt(0)) open.set(vial.mixtureId, balance);
  }
  return { open, unopened };
}

type Stock = ReturnType<typeof stockFor>;
type Balance = { left: InstanceType<typeof Exact>; additional: boolean; counted: boolean };

/**
 * One chronological pass. A linked vial belongs to that mixture; unopened
 * vials are available to all matching plans, each exactly once. A simulated
 * new vial is counted only once even when several plans use its contents.
 * A remainder that cannot cover an entry is never pooled with the next vial.
 */
function allocate(entries: Scheduled[], strengthMg: string, stock?: Stock) {
  const full = new Exact(strengthMg);
  const balances = new Map<string | null, Balance>();
  for (const [id, left] of stock?.open ?? []) balances.set(id, { left, additional: false, counted: false });
  let spares = stock?.unopened ?? 0;
  let vials = 0;
  let covered = 0;
  let leftover = new Exact(0);
  let shortage: Entry | undefined;
  for (const { entry, mixtureId, selected } of entries) {
    const dose = new Exact(entry.doseMg);
    if (dose.gt(full)) return null;
    let balance = balances.get(mixtureId);
    if (!balance || balance.left.lt(dose)) {
      if (balance && selected) leftover = leftover.plus(balance.left);
      balance = { left: full, additional: spares === 0, counted: false };
      if (spares > 0) spares--;
      balances.set(mixtureId, balance);
    }
    balance.left = balance.left.minus(dose);
    if (!selected) continue;
    if (balance.additional) {
      shortage ??= entry;
      if (!balance.counted) vials++;
      balance.counted = true;
    } else covered++;
  }
  return { vials, covered, shortage, leftoverMg: plain(leftover) };
}

function total(entries: Scheduled[]) {
  return plain(entries.reduce((sum, { entry }) => sum.plus(entry.doseMg), new Exact(0)));
}

function forecastRow(
  context: SupplyContext,
  plans: SupplyCommitment[],
  selected: Set<SupplyCommitment>,
  vials: SupplyStock[],
): SupplyRow {
  const targets = plans.filter((plan) => selected.has(plan));
  const { peptideId, strengthMg, timeZone } = targets[0];
  const issues = new Set(targets.flatMap((plan) => plan.issues));
  const entries = plans.flatMap((plan) => plan.entries.map((entry) => ({
    entry, mixtureId: plan.mixtureId, selected: selected.has(plan),
  }))).sort(chronological);
  const planned = entries.filter((event) => event.selected);
  const pending = entries.filter((event) => event.entry.pending);
  const remaining = pending.filter((event) => event.selected);
  const row: SupplyRow = {
    peptideId,
    name: context.names?.[peptideId] ?? "Unknown peptide",
    strengthMg,
    entries: planned.length,
    plannedMg: total(planned),
    requiredVials: null,
    firstDate: planned[0]?.entry.localDate ?? null,
    lastDate: planned.at(-1)?.entry.localDate ?? null,
    remainingEntries: remaining.length,
    remainingMg: total(remaining),
    coveredEntries: null,
    openMg: null,
    unopened: null,
    additionalVials: null,
    leftoverMg: null,
    firstUncovered: null,
    timeZone,
    issues: [],
  };
  if (!strengthMg) issues.add("missing-strength");
  if (strengthMg && !issues.has("invalid-plan")) {
    const required = allocate(planned, strengthMg);
    if (!required) issues.add("exceeds-vial");
    else {
      row.requiredVials = required.vials;
      row.leftoverMg = required.leftoverMg;
    }
    if (context.tracking) {
      const stock = stockFor(plans, vials, issues);
      const relevant = new Set(targets.map((plan) => plan.mixtureId));
      let open = new Exact(0);
      for (const [id, balance] of stock.open) if (relevant.has(id)) open = open.plus(balance);
      row.openMg = plain(open);
      row.unopened = stock.unopened;
      // A competitor's later demand cannot invalidate this plan's earlier
      // coverage. Likewise a historical oversize entry blocks the full count
      // but must not suppress a reliable warning about the remaining schedule.
      const last = pending.findLastIndex((event) => event.selected);
      const projected = allocate(last === pending.length - 1 ? pending : pending.slice(0, last + 1), strengthMg, stock);
      if (!projected) issues.add("exceeds-vial");
      else {
        row.coveredEntries = projected.covered;
        row.additionalVials = projected.vials;
        row.leftoverMg = projected.leftoverMg;
        row.firstUncovered = projected.shortage?.localDate ?? null;
        row.timeZone = projected.shortage?.timeZone ?? timeZone;
      }
    }
  }
  row.issues = [...issues];
  return row;
}

/**
 * With no filter this is the researcher's remaining portfolio. A draft or a
 * saved-cycle detail limits the rows and dates, never the competing demands.
 * A draft edit replaces its cycle, including its original immutable history.
 */
export function forecastSupply(context: SupplyContext, draft?: BuilderState, cycleId?: string): SupplyForecast {
  const group = (plan: SupplyCommitment) => JSON.stringify([plan.peptideId, plan.strengthMg]);
  const scoped = draft?.cycleId ?? cycleId;
  const targets = draft ? draftPlans(context, draft) : context.commitments.filter((plan) =>
    scoped ? plan.cycleId === scoped : plan.entries.some((entry) => entry.pending));
  const selected = new Set(targets);
  const groups = new Map<string, SupplyCommitment[]>();
  for (const plan of targets) {
    const key = group(plan);
    const plans = groups.get(key);
    if (plans) plans.push(plan);
    else groups.set(key, [plan]);
  }
  if (draft || scoped) {
    // A setup change updates the saved mixture for every linked plan.
    // Preview that effect without changing the context or any saved stock.
    const changes = new Map(targets.flatMap((plan) =>
      plan.mixtureId && plan.strengthMg ? [[plan.mixtureId, plan.strengthMg] as const] : []));
    for (const plan of context.commitments) {
      if (plan.cycleId === scoped) continue;
      const changed = plan.mixtureId && changes.get(plan.mixtureId);
      const competing = changed && changed !== plan.strengthMg ? { ...plan, strengthMg: changed } : plan;
      groups.get(group(competing))?.push(competing);
    }
  }
  const vials = new Map<string, SupplyStock[]>();
  for (const vial of context.stock) {
    const list = vials.get(vial.peptideId);
    if (list) list.push(vial);
    else vials.set(vial.peptideId, [vial]);
  }
  const rows = Array.from(groups.values(), (plans) => forecastRow(context, plans, selected, vials.get(plans[0].peptideId) ?? []));
  const starts = rows.flatMap((row) => row.firstDate ?? []).sort();
  const ends = rows.flatMap((row) => row.lastDate ?? []).sort();
  return { tracking: context.tracking, rows, firstDate: starts[0] ?? null, lastDate: ends.at(-1) ?? null };
}
