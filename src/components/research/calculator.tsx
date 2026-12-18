"use client";

import { ChevronDown } from "lucide-react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { useId, useMemo, useState, useTransition } from "react";
import { deleteMixtureAction, saveMixtureAction } from "@/app/(private)/app/calculator/actions";
import { HistoryBackBar } from "@/components/alpha/history-back-bar";
import { Button } from "@/components/alpha/button";
import { isOnline } from "@/components/alpha/online";
import { Checkbox } from "@/components/alpha/field";
import { useAlphaToast } from "@/components/alpha/toast";
import { inMassUnit, mgFromUnit, type MassUnit } from "@/lib/alpha/format";
import { CalculatorErrors, CalculatorResultView } from "@/components/research/calculator-result";
import { SavedMixtures } from "@/components/research/saved-mixtures";
import { SAVE_FAILED_MESSAGE, type ToastTone } from "@/lib/app/save";
import { calculate, DOSE_POSITIVE, DOSE_REQUIRED, lineSpacingNote, SYRINGE_CAPACITIES, SYRINGE_LABEL } from "@/lib/calculator/calculator";
import type { CyclePeptide } from "@/lib/cycles/rules";
import { type LinkablePlan, plansFor } from "@/lib/mixtures/plans";
import {
  CALCULATOR_NOTE,
  type CalculatorForm,
  formFromMixture,
  formInput,
  LINE_CHOICES,
  type LineChoice,
  LINK_HEADING,
  type Mixture,
  mixtureLabel,
  NO_PLANS,
  SAVE_NOTE,
  saveLabel,
  spacingOf,
} from "@/lib/mixtures/rules";
import { cn } from "@/lib/utils";

function Select({ children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select
        className="h-[52px] w-full cursor-pointer appearance-none truncate rounded-[16px] border border-line bg-sunken pr-10 pl-3.5 text-base text-ink"
        {...props}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3.5 size-[18px] -translate-y-1/2 text-ink-3" aria-hidden />
    </div>
  );
}

function SelectField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="zf">
      <span>{label}</span>
      {children}
    </label>
  );
}

function DecimalField({ label, name, value, onChange }: { label: string; name: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="zf">
      <span>{label}</span>
      <input type="text" aria-label={name} inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

type Answer = { errors?: string[]; toast?: string; tone?: ToastTone; mixtureId?: string };

/** The existing calculator always receives mg. Keep a separate text buffer while
 * entering mcg, so a decimal separator or a partially typed amount survives each edit. */
export function Calculator({
  initial,
  initialLinked,
  peptides,
  mixtures,
  plans,
  trackedVials,
}: {
  initial: CalculatorForm;
  /** Plans ticked at first: the opened mixture's, or the opened plan. */
  initialLinked: string[];
  peptides: CyclePeptide[];
  mixtures: Mixture[];
  plans: LinkablePlan[];
  trackedVials: Record<string, string>;
}) {
  const router = useRouter();
  const toast = useAlphaToast();
  const [form, setForm] = useState<CalculatorForm>(initial);
  const [micrograms, setMicrograms] = useState<string | null>(null);
  const doseUnit: MassUnit = micrograms === null ? "mg" : "mcg";
  const [linked, setLinked] = useState<ReadonlySet<string>>(new Set(initialLinked));
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, startSave] = useTransition();
  const [removing, startRemove] = useTransition();
  const ids = useId();

  const names = useMemo(() => new Map(peptides.map((peptide) => [peptide.id, peptide.name])), [peptides]);
  const nameOf = (id: string) => names.get(id) ?? "Unknown peptide";
  const loaded = mixtures.find((mixture) => mixture.id === form.mixtureId) ?? null;
  const planPeptides = new Set(plans.map((plan) => plan.peptideId));
  const peptideOptions = peptides.filter((p) => p.available || planPeptides.has(p.id) || p.id === form.peptideId);
  const offered = plansFor(plans, form.peptideId, form.mixtureId);
  const spacing = spacingOf(form.syringe, form.lineChoice);
  const result = calculate(formInput(form));
  const update = (patch: Partial<CalculatorForm>) => setForm((current) => ({ ...current, ...patch }));

  /** An action's toast: "info" is a success; a warning or an error stays until dismissed. */
  const notify = (message: string, tone: ToastTone = "error") => (tone === "info" ? toast.success({ message }) : toast.error({ message }));

  /** Calls a save or delete; a redirect (the session ended) goes to Next.js, a failed request keeps the entry. */
  const run = (start: typeof startSave, call: () => Promise<Answer>, then: (answer: Answer) => void) =>
    start(async () => {
      let answer: Answer;
      try {
        answer = await call();
      } catch (error) {
        unstable_rethrow(error);
        notify(SAVE_FAILED_MESSAGE);
        return;
      }
      if (answer.toast) notify(answer.toast, answer.tone);
      then(answer);
    });

  function load(mixture: Mixture | null) {
    setErrors([]);
    if (!mixture) {
      // "New mixture": keep the values typed; nothing is linked yet.
      update({ mixtureId: "" });
      setLinked(new Set());
      return;
    }
    setForm((current) => formFromMixture(mixture, current.doseMg));
    setLinked(new Set(mixture.planIds));
  }

  function choosePeptide(peptideId: string) {
    // A saved mixture keeps its peptide: another peptide is a new mixture.
    update({ peptideId, ...(loaded && loaded.peptideId !== peptideId ? { mixtureId: "" } : {}) });
    setLinked(new Set());
  }

  function toggle(planId: string, on: boolean) {
    setLinked((current) => {
      const next = new Set(current);
      if (on) next.add(planId);
      else next.delete(planId);
      return next;
    });
  }

  function saveMixture() {
    if (!isOnline()) return; // offline: the button says so; nothing is sent
    const planIds = offered.filter((plan) => linked.has(plan.planId)).map((plan) => plan.planId);
    run(
      startSave,
      () =>
        saveMixtureAction({
          mixtureId: loaded ? loaded.id : null,
          version: loaded ? loaded.version : null,
          peptideId: form.peptideId,
          vialMg: form.vialMg,
          liquidMl: form.liquidMl,
          syringe: form.syringe,
          lineSpacing: spacing,
          planIds,
        }),
      (answer) => {
        setErrors(answer.errors ?? []);
        if (answer.mixtureId) {
          update({ mixtureId: answer.mixtureId });
          router.refresh();
        }
      },
    );
  }

  function deleteMixture(mixture: Mixture) {
    if (!isOnline()) return; // offline: the button says so; nothing is sent
    run(
      startRemove,
      () => deleteMixtureAction({ id: mixture.id, version: mixture.version }),
      () => {
        if (form.mixtureId === mixture.id) update({ mixtureId: "" });
        router.refresh();
      },
    );
  }

  return (
    <main className="signal-research zs">
      <div className="zb calculator-back">
        <HistoryBackBar fallback="/app/cycles" />
      </div>
      <h1 className="zh">Vial calculator</h1>
      <SelectField label="Peptide">
        <Select value={form.peptideId} onChange={(e) => choosePeptide(e.target.value)}>
          {form.peptideId === "" ? <option value="">Choose a peptide</option> : null}
          {peptideOptions.map((peptide) => (
            <option key={peptide.id} value={peptide.id}>
              {peptide.name}
            </option>
          ))}
        </Select>
      </SelectField>
      <div className="zf2">
        <DecimalField label="Vial, mg" name="Vial strength (mg per vial)" value={form.vialMg} onChange={(vialMg) => update({ vialMg })} />
        <DecimalField label="Liquid, mL" name="Liquid added (mL)" value={form.liquidMl} onChange={(liquidMl) => update({ liquidMl })} />
      </div>
      <div className="zf2">
        <DecimalField
          label="Amount"
          name={"Intended dose (" + doseUnit + ") · entered by you"}
          value={micrograms ?? form.doseMg}
          onChange={(text) => {
            if (doseUnit === "mcg") setMicrograms(text);
            update({ doseMg: doseUnit === "mg" ? text : mgFromUnit(text, doseUnit) });
          }}
        />
        <div className="zf">
          <span>Unit</span>
          <div className="zq" role="group" aria-label="Unit">
            {(["mcg", "mg"] as const).map((unit) => (
              <button
                key={unit}
                type="button"
                aria-pressed={doseUnit === unit}
                onClick={() => {
                  if (unit !== doseUnit) setMicrograms(unit === "mg" ? null : inMassUnit(form.doseMg, "mcg"));
                }}
              >
                {unit}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="zo">
        {result.ok ? (
          <CalculatorResultView result={result} syringe={form.syringe} spacing={spacing} />
        ) : (
          <CalculatorErrors
            errors={result.errors.map((error) =>
              error === DOSE_REQUIRED || error === DOSE_POSITIVE ? error.replace(" mg.", " " + doseUnit + ".") : error,
            )}
          />
        )}
      </div>
      <section aria-labelledby={ids + "-syringe"}>
        <h2 id={ids + "-syringe"} className="kk zg">
          Syringe size · U-100
        </h2>
        <div className="zq f" role="group" aria-labelledby={ids + "-syringe"}>
          {SYRINGE_CAPACITIES.map((syringe) => (
            <button
              type="button"
              key={syringe}
              aria-label={SYRINGE_LABEL[syringe] + " " + syringe + " u"}
              aria-pressed={form.syringe === syringe}
              onClick={() => update({ syringe })}
            >
              {SYRINGE_LABEL[syringe]}
            </button>
          ))}
        </div>
        <p className="zld mb-2">{lineSpacingNote(form.syringe, spacing)}</p>
        <Select aria-label="Line spacing override" value={form.lineChoice} onChange={(e) => update({ lineChoice: e.target.value as LineChoice })}>
          {LINE_CHOICES.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </Select>
        <p className="zfn">{CALCULATOR_NOTE}</p>
      </section>
      <SelectField label="Saved mixture">
        <Select value={form.mixtureId} onChange={(e) => load(mixtures.find((m) => m.id === e.target.value) ?? null)}>
          <option value="">New mixture</option>
          {mixtures.map((mixture) => (
            <option key={mixture.id} value={mixture.id}>
              {mixtureLabel(nameOf(mixture.peptideId), mixture.setup)}
            </option>
          ))}
        </Select>
      </SelectField>
      {result.ok ? (
        <>
          <fieldset className="mt-5 min-w-0">
            <legend className="kk mb-2">{LINK_HEADING}</legend>
            {offered.length === 0 ? <p className="zld">{NO_PLANS}</p> : null}
            <div className={cn("divide-y divide-line rounded-group border border-line bg-surface px-4", offered.length === 0 && "hidden")}>
              {offered.map((plan) => {
                const other = plan.mixtureId && plan.mixtureId !== form.mixtureId ? mixtures.find((m) => m.id === plan.mixtureId) : undefined;
                const labelId = `${ids}-plan-${plan.planId}`;
                return (
                  <label key={plan.planId} className="flex min-h-14 cursor-pointer items-center gap-3 py-2">
                    <Checkbox checked={linked.has(plan.planId)} onCheckedChange={(on) => toggle(plan.planId, on)} aria-labelledby={labelId} />
                    <span id={labelId} className="min-w-0 flex-1 text-[15px] leading-5">
                      <span className="font-semibold">{plan.cycleName}</span>
                      <span className="text-ink-2">
                        {" "}
                        · {plan.status}
                        {other ? ` · now uses ${other.setup.vialMg} mg / ${other.setup.liquidMl} mL` : ""}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          {errors.length ? (
            <div role="alert" className="rounded-group bg-missed-tint px-4 py-3 text-[14px] leading-5 font-medium text-missed">
              {errors.map((error) => (
                <p key={error}>{error}</p>
              ))}
            </div>
          ) : null}
          <div className="flex flex-col gap-2">
            <Button variant="primary" size="lg" className="zx q" saving={saving} needsConnection onClick={saveMixture}>
              {saveLabel(loaded !== null)}
            </Button>
            <span className="zfn">{SAVE_NOTE}</span>
          </div>
        </>
      ) : null}
      <SavedMixtures
        mixtures={mixtures}
        plans={plans}
        trackedVials={trackedVials}
        nameOf={nameOf}
        busy={removing}
        onLoad={(mixture) => {
          load(mixture);
          document.querySelector("main.signal-research")?.scrollIntoView({ block: "start" });
        }}
        onDelete={deleteMixture}
      />
    </main>
  );
}
