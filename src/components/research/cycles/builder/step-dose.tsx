"use client";

import { ChevronRight } from "lucide-react";
import { SyringeNote, SyringeRuler } from "@/components/alpha/gauges";
import { mgFromUnit } from "@/lib/alpha/format";
import { syringeScale } from "@/lib/alpha/syringe-scale";
import { type BuilderPlan, exactSyringes, mixReading, withSyringe } from "@/lib/cycles/builder";

export function StepDose({
  plan, onMix, linked,
}: {
  plan: BuilderPlan;
  linked: boolean;
  onMix: (mix: BuilderPlan["mix"]) => void;
}) {
  const doseMg = mgFromUnit(plan.dose, plan.unit);
  const reading = mixReading(plan.mix, doseMg);
  const scale = reading ? syringeScale({ units: reading.units, unitsText: reading.display.units, capacity: plan.mix.syringe, lineSpacing: plan.mix.lineSpacing }) : null;
  const exact = reading && reading.onLine === false ? exactSyringes(plan.mix, doseMg) : [];

  return (
    <details>
      <summary className="zr">
        <span className="nm"><b>Vial calculator</b></span>
        <span className="v">{reading ? reading.display.units + " units" : "Optional"}</span>
        <ChevronRight aria-hidden />
      </summary>
      <div className="zf2">
        <label className="zf">
          <span>Vial (mg)</span>
          <input inputMode="decimal" value={plan.mix.vialMg} onChange={(e) => onMix({ ...plan.mix, vialMg: e.target.value })} />
        </label>
        <label className="zf">
          <span>BAC water (mL)</span>
          <input inputMode="decimal" value={plan.mix.liquidMl} onChange={(e) => onMix({ ...plan.mix, liquidMl: e.target.value })} />
        </label>
      </div>
      <div className="zrow">
        <small>Syringe (units)</small>
        <div className="zq" role="group" aria-label="Syringe (units)">
          {([100, 50, 30] as const).map((n) =>
            <button key={n} aria-pressed={plan.mix.syringe === n} onClick={() => onMix(withSyringe(plan.mix, n))}>{n}</button>)}
        </div>
      </div>
      {scale && reading && (
        <div data-testid="dose-reading">
          <div className="zrow">
            <div><small>Each dose</small><b data-testid="dose-units">{reading.display.units} units</b></div>
            <div><b>{reading.display.volume} mL</b><p>{reading.display.concentration} mg/mL</p></div>
          </div>
          <SyringeRuler notes={false} units={reading.units} unitsText={reading.display.units} capacity={plan.mix.syringe} lineSpacing={plan.mix.lineSpacing} className="mt-3.5" />
        </div>
      )}
      {scale?.flags.map((flag) => (
        <SyringeNote
          key={flag.kind}
          flag={
            flag.kind === "between-lines" && exact.length
              ? { ...flag, message: `${flag.message} The ${exact[0]}-unit syringe reads it exactly.` }
              : flag
          }
          className="mt-3"
        />
      ))}
      <p className="zfn" data-testid="mix-note">
        {linked && !plan.mix.vialMg.trim() && !plan.mix.liquidMl.trim()
          ? "Left empty, this peptide's mix comes off the cycle when you save, and Today stops showing units for it. Doses already logged keep the mix they used."
          : plan.mix.mixtureId
          ? "This mix is saved for this peptide. A change is saved as its next version; doses already logged keep the one they used."
          : "Optional. Saved with the cycle as this peptide's mix, so Today can show the units to draw."}
      </p>
    </details>
  );
}
