"use client";

import Link from "@/components/alpha/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import { Temporal } from "@js-temporal/polyfill";
import { useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { saveCycleAction } from "@/app/(private)/app/cycles/actions";
import { ChevronLeft } from "lucide-react";
import { OFFLINE_REASON, useOnline } from "@/components/alpha/online";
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
  newBuilderPlan,
  newPhase,
  planLink,
  reviewIssues,
  togglePlan,
  withUnit,
  formFromBuilder,
} from "@/lib/cycles/builder";
import { plusDays } from "@/lib/cycles/geometry";
import { type CyclePeptide, CYCLE_LIMITS, PEPTIDE_REQUIRED, tomorrowIn } from "@/lib/cycles/rules";
import { SAVE_FAILED_MESSAGE } from "@/lib/app/save";
import { isValidTimeZone } from "@/lib/schedule/zone";
import { Issues } from "./parts";
import { StepDose } from "./step-dose";
import { AddPeptide } from "./step-peptides";
import { CycleFields } from "./step-review";
import { StepSchedule } from "./step-schedule";

// The device's IANA zone: the suggestion for a new cycle. Read on the client
// only; the server renders without it.
const noSubscription = () => () => {};
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
const noZone = () => "";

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
  const [state, setState] = useState<BuilderState>(initial);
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
  const cancelHref = editing ? `/app/cycles/${state.cycleId}` : "/app/cycles";

  const fail = (list: string[]) => {
    setIssues(list);
    setIssuesOpen(false);
  };
  const updatePlan = (index: number, change: (plan: BuilderPlan) => BuilderPlan) =>
    setState((s) => ({ ...s, plans: s.plans.map((p, i) => (i === index ? change(p) : p)) }));
  function toggle(peptide: CyclePeptide) {
    setIssues([]);
    setState((s) => togglePlan(s, peptide.id, () => newBuilderPlan(peptide.id, savedMixes[peptide.id] ?? blankMix(defaultSyringe))));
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
  return (
    <main className="signal-cycles" data-testid="cycle-builder">
      <div className="zs">
        <nav aria-label="Builder" className="zb">
          <Link href={cancelHref} className="bk"><ChevronLeft aria-hidden />Cancel</Link>
        </nav>
        <h1 className="kk" data-testid="builder-title"><span>{editing ? "Edit cycle" : "New cycle"}</span></h1>
        <fieldset disabled={pending}>
          <CycleFields
            state={state} timeZone={timeZone} zones={zoneOptions} totalDays={totalDays}
            startLocked={startLocked}
            onChange={(patch) => setState((s) => ({ ...s, ...patch }))}
            onStart={(start) => {
              setStartTouched(true);
              setState((s) => ({ ...s, start }));
            }}
          >
            {templateName && <p className="zno" data-testid="template-note" role="note"><b>{templateName}</b> · {CYCLE_FROM_TEMPLATE_NOTE}</p>}
          </CycleFields>
          <div data-testid="selected-peptides">
            {state.plans.map((plan, index) => {
              const name = nameOf(plan.peptideId);
              const peptide = library.get(plan.peptideId);
              const applies = plan.planId ? effective[plan.planId] ?? null : null;
              const update = (fn: (plan: BuilderPlan) => BuilderPlan) => updatePlan(index, fn);
              const add = (kind: "active" | "break") => {
                const phase = newPhase(plan, kind);
                update((p) => ({ ...p, phases: [...p.phases, phase] }));
              };
              return (
                <section className="zbp" key={plan.peptideId} aria-label={name}>
                  <header>
                    <b>{name}</b>
                    {plan.started ? <span className="stt">Started</span> :
                      <button className="zp d" onClick={() => toggle(peptide ?? { id: plan.peptideId, name, available: false })}>Remove</button>}
                  </header>
                  {!peptide?.available && <span className="stt">Not offered</span>}
                  <StepSchedule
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
                  {plan.phases.length < CYCLE_LIMITS.phases && (
                    <div className="grid grid-cols-2">
                      <button className="zlk" onClick={() => add("active")}>Add phase</button>
                      <button className="zlk" onClick={() => add("break")}>Add break</button>
                    </div>
                  )}
                  <StepDose plan={plan} onMix={(mix) => update((p) => ({ ...p, mix }))} linked={planLink(state, plan) !== null} />
                </section>
              );
            })}
          </div>
          {state.plans.length < CYCLE_LIMITS.plans && <AddPeptide library={available} onAdd={toggle} />}
          {templateName && <p className="zno" data-testid="template-reference-notice" role="note">{TEMPLATE_NOTICE}</p>}
          <Issues issues={issues} open={issuesOpen} onOpenChange={setIssuesOpen} />
          <button className="zx" disabled={!online || pending} onClick={save}>{pending ? "Saving…" : "Save cycle"}</button>
          {!online && <p className="zld" role="status">{OFFLINE_REASON}</p>}
        </fieldset>
      </div>
    </main>
  );
}
