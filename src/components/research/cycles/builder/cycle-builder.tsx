"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { Temporal } from "@js-temporal/polyfill";
import { useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { saveCycleAction } from "@/app/(private)/app/cycles/actions";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { shortDate } from "@/lib/alpha/format";
import { OFFLINE_REASON, useOnline } from "@/components/alpha/online";
import { Sheet, SheetContent } from "@/components/alpha/sheet";
import { SupplyCard } from "@/components/research/supplies/supply-card";
import { ForecastRefresh } from "@/components/research/supplies/forecast-refresh";
import { CYCLE_FROM_TEMPLATE_NOTE, TEMPLATE_NOTICE } from "@/lib/auth/terms";
import { useAlphaToast } from "@/components/alpha/toast";
import type { SyringeCapacity } from "@/lib/calculator/calculator";
import {
  blankMix,
  DEFAULT_SYRINGE,
  type BuilderMix,
  type BuilderPlan,
  type BuilderState,
  cycleDays,
  endPlanNow,
  mixEntry,
  mixIssues,
  newBuilderPlan,
  newPhase,
  planLink,
  reviewIssues,
  scheduleIssues,
  togglePlan,
  withUnit,
  formFromBuilder,
} from "@/lib/cycles/builder";
import { draftSummary, editChanges, editLine, sharedLine } from "@/lib/cycles/edit-summary";
import { forecastSupply, type SupplyContext } from "@/lib/supplies/forecast";
import { plusDays } from "@/lib/cycles/geometry";
import { type CyclePeptide, CYCLE_LIMITS, PEPTIDE_REQUIRED, tomorrowIn } from "@/lib/cycles/rules";
import { SAVE_FAILED_MESSAGE } from "@/lib/app/save";
import { isLocalDate, isValidTimeZone } from "@/lib/schedule/zone";
import { EditReview } from "./edit-review";
import { Issues } from "./parts";
import { PlanVials, VialCount } from "./plan-vials";
import { StepDose } from "./step-dose";
import { AddPeptide } from "./step-peptides";
import { CycleFields } from "./step-review";
import { StepSchedule } from "./step-schedule";
import "./edit-cycle.css";
import "./new-cycle.css";

// The device's IANA zone: the suggestion for a new cycle. Read on the client
// only; the server renders without it.
const noSubscription = () => () => {};
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
const noZone = () => "";

/** No strength is guessed if personal stock has more than one label. */
function withStrength(mix: BuilderMix, id: string, supply: SupplyContext) {
  if (mix.vialMg || !supply.tracking) return mix;
  const seen = new Set(supply.stock.filter(vial => vial.peptideId === id).map(vial => vial.strengthMg));
  return seen.size === 1 ? { ...mix, vialMg: [...seen][0] } : mix;
}

function blankPlan(plan: BuilderPlan): BuilderPlan {
  return { ...plan, unit: "mcg", phases: plan.phases.map(phase => ({ ...phase, length: "", days: [1, 2, 3, 4, 5] })) };
}

/**
 * The builder edits all plans together. Existing phase locks, mixture links and
 * validation also apply to a copy made from a template.
 *
 * The time zone is named and stored with the cycle: a new cycle suggests the
 * device's zone, and while the researcher hasn't chosen a start date the
 * start follows "tomorrow" in the chosen zone.
 */
export function CycleBuilder({
  initial,
  supply,
  peptides,
  zones,
  now,
  datesZone,
  templateName = null,
  savedMixes = {},
  defaultSyringe = DEFAULT_SYRINGE,
  effective = {},
  startLocked = false,
}: {
  initial: BuilderState;
  supply: SupplyContext;
  /** Names for every peptide the builder may show (only available ones are offered). */
  peptides: CyclePeptide[];
  zones: string[];
  /** The server's "now" (ISO). */
  now: string;
  /** The zone the initial start date was computed in. */
  datesZone: string;
  templateName?: string | null;
  /** The researcher's saved mix per peptide, reused when a peptide is added. */
  savedMixes?: Record<string, BuilderMix>;
  /** R8's default syringe, for a peptide added with no saved mix. */
  defaultSyringe?: SyringeCapacity;
  /** While editing: each plan's first date changes apply from. */
  effective?: Record<string, string>;
  startLocked?: boolean;
}) {
  const editing = initial.cycleId !== null;
  const [state, setState] = useState<BuilderState>(() => editing ? initial : {
    ...initial,
    plans: initial.plans.map(plan => {
      const mix = plan.mix.vialMg ? plan.mix : savedMixes[plan.peptideId] ?? plan.mix;
      const current = { ...plan, mix: withStrength(mix, plan.peptideId, supply) };
      return !templateName && !plan.dose ? blankPlan(current) : current;
    }),
  });
  const [expanded, setExpanded] = useState<string | null>(!editing && !templateName ? initial.plans[0]?.peptideId ?? null : null);
  const [showFields, setShowFields] = useState(!editing && !templateName);
  const [dirtyDraft, setDirtyDraft] = useState(!editing && !templateName && !!initial.plans.length);
  const [discard, setDiscard] = useState(false);
  const issuesRef = useRef<HTMLDivElement>(null);
  const [issues, setIssues] = useState<string[]>([]);
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [startTouched, setStartTouched] = useState(editing);
  const [datedFor, setDatedFor] = useState(editing ? initial.timeZone : datesZone);
  const [pending, startTransition] = useTransition();
  const device = useSyncExternalStore(noSubscription, deviceZone, noZone);
  const toast = useAlphaToast();
  const router = useRouter();
  // The last submission's details and request key (see save()).
  const submission = useRef<{ payload: string; key: string } | null>(null);

  const library = useMemo(() => new Map(peptides.map((peptide) => [peptide.id, peptide])), [peptides]);
  const nameOf = (id: string) => library.get(id)?.name ?? "Unknown peptide";

  // A new cycle follows the device's zone until the researcher picks one; an
  // untouched start moves to tomorrow in the zone chosen.
  const timeZone = state.timeZone || (editing ? "" : device);
  const zoneForDates = isValidTimeZone(timeZone) ? timeZone : datedFor;
  if (zoneForDates !== datedFor) {
    setDatedFor(zoneForDates);
    if (!startTouched) {
      const days = Temporal.PlainDate.from(tomorrowIn(now, datedFor)).until(tomorrowIn(now, zoneForDates)).days;
      if (days !== 0) setState((s) => ({ ...s, start: plusDays(s.start, days) }));
    }
  }
  const zoneOptions = useMemo(() => [...new Set([...zones, ...(timeZone ? [timeZone] : [])])].sort(), [zones, timeZone]);

  const online = useOnline();
  const totalDays = cycleDays(state);
  const forecast = useMemo(() => forecastSupply(supply, { ...state, timeZone: zoneForDates }), [supply, state, zoneForDates]);
  const draft = editing ? null : draftSummary(state.plans);
  const cancelHref = editing ? `/app/cycles/${state.cycleId}` : "/app/cycles";
  const changes = editing ? editChanges(initial, state) : [];
  const changed = new Set(changes.map(c => c.peptideId));
  const common = editing ? sharedLine(state.plans, totalDays) : undefined;
  // A single effective date is meaningful only for changes to the same future schedule window.
  const dates = new Set(changes.map(c => {
    const plan = state.plans.find(p => p.peptideId === c.peptideId);
    return c.schedule && plan?.planId && plan.started ? effective[plan.planId] : undefined;
  }));
  const appliesFrom = dates.size === 1 ? [...dates][0] : undefined;
  const leave = () => changes.length || dirtyDraft ? setDiscard(true) : router.push(cancelHref);

  function openPlan(id: string | null) {
    setExpanded(id);
    if (id) requestAnimationFrame(() => document.getElementById(`edit-plan-${id}`)?.scrollIntoView({ block: "start" }));
  }

  const fail = (list: string[]) => {
    setIssues(list);
    setIssuesOpen(false);
    const invalid = state.plans.find(p => {
      const name = nameOf(p.peptideId);
      return [...mixIssues(p, name), ...scheduleIssues(p, name)].includes(list[0]);
    });
    if (invalid) {
      openPlan(invalid.peptideId);
      return;
    }
    setShowFields(true);
    requestAnimationFrame(() => issuesRef.current?.scrollIntoView({ block: "center" }));
  };
  const updatePlan = (index: number, change: (plan: BuilderPlan) => BuilderPlan) => {
    setIssues([]);
    if (!editing) setDirtyDraft(true);
    setState((s) => ({ ...s, plans: s.plans.map((p, i) => (i === index ? change(p) : p)) }));
  };
  function toggle(peptide: CyclePeptide) {
    setIssues([]);
    if (!editing) setDirtyDraft(true);
    openPlan(selected.has(peptide.id) ? null : peptide.id);
    setState((s) => togglePlan(s, peptide.id, () => {
      const mix = withStrength(savedMixes[peptide.id] ?? blankMix(defaultSyringe), peptide.id, supply);
      const fresh = newBuilderPlan(peptide.id, mix);
      return editing ? fresh : blankPlan(fresh);
    }));
  }

  function save() {
    if (!state.plans.length) return fail([PEPTIDE_REQUIRED]);
    const list = reviewIssues(state, nameOf, isValidTimeZone(timeZone));
    if (list.length) return fail(list);
    const mixes = state.plans.map((plan) => mixEntry(plan, planLink(state, plan))).filter((entry) => entry !== null);
    const payload = { ...formFromBuilder({ ...state, timeZone }), mixes };
    // One request key per submission: the same details sent again (a retry
    // after a lost answer) reuse it, so the server returns that save instead
    // of saving twice; anything changed is a new submission.
    const text = JSON.stringify(payload);
    if (submission.current?.payload !== text) submission.current = { payload: text, key: crypto.randomUUID() };
    const requestKey = submission.current.key;
    startTransition(async () => {
      let result;
      try {
        result = await saveCycleAction({ ...payload, requestKey });
      } catch (error) {
        unstable_rethrow(error);
        toast.error({ message: SAVE_FAILED_MESSAGE });
        return;
      }
      if (result.errors?.length) return fail(result.errors);
      if (result.toast) return toast.error({ message: result.toast });
      if (result.saved && result.cycleId) {
        toast.success({ message: result.message ?? "Saved." });
        router.push(`/app/cycles/${result.cycleId}`);
      }
    });
  }

  const selected = new Set(state.plans.map((plan) => plan.peptideId));
  const available = peptides.filter((p) => p.available && !selected.has(p.id));
  const saveButton = <button className="zx" disabled={!online || pending} onClick={save}>{pending ? "Saving…" : "Save cycle"}</button>;
  return (
    <main className={editing ? "signal-cycles edit-cycle" : "signal-cycles edit-cycle new-cycle"} data-testid="cycle-builder">
      <ForecastRefresh now={supply.now} zones={[zoneForDates, ...supply.commitments.map(c => c.timeZone)]} />
      <div className="zs">
        <nav aria-label="Builder" className="zb">
          <button className="bk" onClick={leave} disabled={pending}><ChevronLeft aria-hidden />Cancel</button>
        </nav>
        <h1 className="kk" data-testid="builder-title"><span>{editing ? "Edit cycle" : "New cycle"}</span></h1>
        <fieldset disabled={pending}>
          {(editing || !!templateName) && (
            <button className="zr" data-testid="edit-cycle-fields" aria-expanded={showFields} onClick={() => setShowFields(!showFields)}>
              <span className="nm">
                <b>{state.name || initial.name}</b>
                <small>{state.goal} · {timeZone}
                  {editing && isLocalDate(state.start) && totalDays > 0 && <> · <span>{shortDate(state.start)} → {shortDate(plusDays(state.start, totalDays - 1))}</span></>}
                </small>
              </span>
              <ChevronRight aria-hidden />
            </button>
          )}
          {(showFields || !editing) && <CycleFields
            state={state} timeZone={timeZone} zones={zoneOptions} totalDays={totalDays}
            showFields={showFields}
            startLocked={startLocked}
            onChange={(patch) => {
              setIssues([]);
              if (!editing) setDirtyDraft(true);
              setState((s) => ({ ...s, ...patch }));
            }}
            onStart={(start) => {
              setIssues([]);
              if (!editing) setDirtyDraft(true);
              setStartTouched(true);
              setState((s) => ({ ...s, start }));
            }}
          >
            {templateName && <p className="zno" data-testid="template-note" role="note"><b>{templateName}</b> · {CYCLE_FROM_TEMPLATE_NOTE}</p>}
          </CycleFields>}
          {editing && <>
            <div className="kk zg"><span>Peptides</span><span>{state.plans.filter(p => p.started).length} started</span></div>
            {common && <p className="zld" data-testid="shared-plan">{common} unless shown</p>}
          </>}
          {draft && state.plans.length > 0 && <>
            <div className="kk zg"><span>Peptides · {state.plans.length}</span><time>Vials</time></div>
            {draft.shared && <p className="meta" data-testid="shared-plan">
              <b>{draft.shared.count === state.plans.length ? `All ${state.plans.length}` : `${draft.shared.count} of ${state.plans.length}`}</b>
              {" · "}{draft.shared.fields.join(" · ")}
            </p>}
          </>}
          <div data-testid="selected-peptides" className="zl">
            {state.plans.map((plan, index) => {
              const name = nameOf(plan.peptideId);
              const peptide = library.get(plan.peptideId);
              const applies = plan.planId ? effective[plan.planId] ?? null : null;
              const update = (fn: (plan: BuilderPlan) => BuilderPlan) => updatePlan(index, fn);
              const add = (kind: "active" | "break") => {
                const phase = newPhase(plan, kind);
                update((p) => ({ ...p, phases: [...p.phases, phase] }));
              };
              const open = expanded === plan.peptideId;
              const row = forecast.rows.find(row => row.peptideId === plan.peptideId);
              const summary = draft?.rows[index];
              const dirty = changed.has(plan.peptideId);
              const line = editing ? editLine(plan, totalDays) : "";
              const remove = <button className="zp d" onClick={() => toggle(peptide ?? { id: plan.peptideId, name, available: false })}>Remove</button>;
              const unavailable = !peptide?.available && <span className="stt">Not offered</span>;
              const errors = issues.length ? [...mixIssues(plan, name), ...scheduleIssues(plan, name)] : [];
              return (
                <section className={`edit-plan${open ? " open" : ""}`} key={plan.peptideId} aria-label={name}>
                  <button id={`edit-plan-${plan.peptideId}`} className="zr" aria-expanded={open} data-testid="edit-plan"
                    onClick={() => openPlan(open ? null : plan.peptideId)}>
                    <span className="nm">
                      <b>{name}</b>
                      {summary ? (
                        <small className={summary.pending ? "changed" : undefined}>
                          {summary.pending}
                          {summary.line && <span className={draft?.shared ? "df x" : "df"} aria-hidden={!!summary.full}>{summary.line}</span>}
                          {summary.full && <span className="sr-only">{summary.full}</span>}
                        </small>
                      ) : (dirty || line !== common) && <small className={dirty ? "changed" : undefined}>{line}</small>}
                    </span>
                    {unavailable}
                    {(dirty || errors.length > 0) && <span className="stt ed">{errors.length ? "Check" : "Edited"}</span>}
                    {!editing && !summary?.pending && <VialCount row={row} />}
                    <ChevronRight aria-hidden />
                  </button>
                  {open && <>
                    <PlanVials row={row} plan={plan} tracking={forecast.tracking} incomplete={summary?.pending} />
                    {errors.length > 0 && <p className="edit-error">{errors[0]}</p>}
                    <StepSchedule
                      editing={editing}
                      checkAmounts={errors.length > 0}
                      plan={plan}
                      name={name}
                      start={state.start}
                      effective={applies}
                      totalDays={totalDays}
                      onUnit={(unit) => update((p) => withUnit(p, unit))}
                      onChange={(phases) => {
                        const reference = phases.find((p) => p.kind === "active" && p.lock !== "ended");
                        update((p) => ({ ...p, phases, dose: reference?.dose ?? p.dose }));
                      }}
                      onRemove={(key) => update((p) => endPlanNow(p, key, state.start, applies) ??
                        { ...p, phases: p.phases.filter((phase) => phase.key !== key) })}
                    />
                    <label className="zf vial-strength">
                      <span>Vial (mg) <i>· optional</i></span>
                      <input inputMode="decimal" aria-label="Vial (mg)" autoComplete="off" value={plan.mix.vialMg}
                        onChange={event => {
                          const vialMg = event.target.value;
                          update(p => ({ ...p, mix: { ...p.mix, vialMg } }));
                        }} />
                    </label>
                    {plan.phases.length < CYCLE_LIMITS.phases && (
                      <div className="grid grid-cols-2">
                        <button className="zlk" onClick={() => add("active")}>Add phase</button>
                        <button className="zlk" onClick={() => add("break")}>Add break</button>
                      </div>
                    )}
                    <StepDose plan={plan} onMix={(mix) => update((p) => ({ ...p, mix }))} linked={planLink(state, plan) !== null} />
                    {!plan.started && remove}
                  </>}
                </section>
              );
            })}
          </div>
          {state.plans.length < CYCLE_LIMITS.plans && !!available.length && <AddPeptide library={available} supply={supply} onAdd={toggle} />}
          {!editing && <SupplyCard forecast={forecast} onPlan={openPlan} />}
          {templateName && <p className="zno" data-testid="template-reference-notice" role="note">{TEMPLATE_NOTICE}</p>}
          {issues.length > 0 && <div ref={issuesRef}>
            <Issues issues={issues} open={issuesOpen} onOpenChange={setIssuesOpen} />
          </div>}
          {editing ? <EditReview changes={changes} nameOf={nameOf} effective={appliesFrom} save={saveButton}
            leave={leave} discard={discard} keep={() => setDiscard(false)} pending={pending} cycleName={initial.name}
            close={() => {
              setDiscard(false);
              setState(initial);
              router.replace(cancelHref);
            }} /> : saveButton}
          {!editing && <Sheet open={discard} onOpenChange={setDiscard}>
            <SheetContent size="auto" title="Discard this cycle?">
              <div className="signal-cycles">
                <p className="sub">Nothing has been saved yet.</p>
                <div className="btns">
                  <button className="b2" onClick={() => setDiscard(false)}>Keep editing</button>
                  <button className="b1 dz" onClick={() => router.replace(cancelHref)}>Discard</button>
                </div>
              </div>
            </SheetContent>
          </Sheet>}
          {!online && <p className="zld" role="status">{OFFLINE_REASON}</p>}
        </fieldset>
      </div>
    </main>
  );
}
