"use client";

import { clock12, type MassUnit, massLabel, mgFromUnit, shortDate } from "@/lib/alpha/format";
import { isPositiveDecimal } from "@/lib/calculator/decimal";
import { type BuilderPhase, type BuilderPlan, endBefore, endsBefore, type Frequency, mixReading, phaseNames } from "@/lib/cycles/builder";
import { daysLabel, plusDays } from "@/lib/cycles/geometry";
import { isLocalTime } from "@/lib/schedule/zone";

const WEEK = [
  [1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [0, "Sun"],
] as const;

function timeShift(value: string, amount: number) {
  const [hour, minute] = value.split(":").map(Number);
  const total = (hour * 60 + minute + amount + 1440) % 1440;
  return [Math.floor(total / 60), total % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

function validDay(day: string) {
  return /^\d{1,5}$/.test(day) && Number(day) > 0;
}

export function StepSchedule({ plan, name, start, effective, totalDays, onChange, onRemove, onUnit, editing, checkAmounts }: {
  editing: boolean;
  checkAmounts: boolean;
  plan: BuilderPlan;
  name: string;
  start: string;
  effective: string | null;
  totalDays: number;
  onChange: (phases: BuilderPhase[]) => void;
  onRemove: (key: string) => void;
  onUnit: (unit: MassUnit) => void;
}) {
  const names = phaseNames(plan.phases);
  const total = Math.max(1, totalDays);
  const phases = plan.phases;
  const patch = (index: number, update: Partial<BuilderPhase>) =>
    onChange(phases.map((phase, i) => i === index ? { ...phase, ...update } : phase));

  // The +/- buttons move a shared boundary. Respect explicit gaps and never
  // move the start of a phase with recorded history.
  function adjust(index: number, by: number) {
    const current = phases[index];
    const next = phases[index + 1];
    const shared = next?.lock === null && Number(current.day) + Number(current.length) === Number(next.day);
    const changed = [...phases];
    changed[index] = { ...current, length: String(Number(current.length) + by) };
    if (shared) changed[index + 1] = { ...next, day: String(Number(next.day) + by), length: String(Number(next.length) - by) };
    onChange(changed);
  }

  return (
    <>
      <div className="zpb relative" data-testid="lane-preview" aria-hidden>
        {phases.map((phase) => validDay(phase.day) && validDay(phase.length) && (
          <i key={phase.key} className={phase.kind === "break" ? "o" : undefined}
            style={{ position: "absolute", height: "100%", left: `${(Number(phase.day) - 1) / total * 100}%`, width: `calc(${Number(phase.length) / total * 100}% - 2px)` }} />
        ))}
      </div>
      <ol aria-label={`${name} phases`}>
        {phases.map((phase, index) => {
          const next = phases[index + 1];
          const started = phase.lock === "started";
          const ending = started && !!effective && endsBefore(phase, start, effective);
          const minimum = started ? Number(endBefore(phase, start, effective)?.length ?? 1) : 1;
          const valid = validDay(phase.day) && validDay(phase.length);
          const span = valid ? daysLabel(Number(phase.day), Number(phase.day) + Number(phase.length) - 1) : "Set its days";
          const boundary = Number(phase.day) + Number(phase.length);
          const canGrow = !next || boundary < Number(next.day) || (boundary === Number(next.day) && next.lock === null && Number(next.length) > 1);
          const mg = mgFromUnit(phase.dose, plan.unit);
          const reading = phase.kind === "active" ? mixReading(plan.mix, mg) : null;
          const set = (change: Partial<BuilderPhase>) => patch(index, change);
          const title = names[index];
          const validTime = isLocalTime(phase.time);
          return (
            <li className="zphs" key={phase.key} data-testid="builder-phase" data-kind={phase.kind} aria-label={title}>
              {phase.lock === "ended" ? (
                <div className="zr">
                  <span className="nm"><b>{title} · {span}</b>
                    {phase.kind === "active" && isPositiveDecimal(mg) && <small>{massLabel(mg)} · {clock12(phase.time)}</small>}
                  </span>
                  <span className="v">Done</span>
                </div>
              ) : (
                <section aria-label={title} data-testid="phase-editor">
                  <div className="r1">
                    <b data-slot="span">{phase.kind === "break" && "Break · "}{span}</b>
                    <span className="zn">
                      <button aria-label="Shorter" disabled={!valid || Number(phase.length) <= minimum} onClick={() => adjust(index, -1)}>−</button>
                      <button aria-label="Longer" disabled={!valid || !canGrow} onClick={() => adjust(index, 1)}>+</button>
                    </span>
                    {!started && phases.length > 1 && (
                      <button className="zi" onClick={() => onRemove(phase.key)} aria-label={phase.kind === "break" ? "Remove break" : "Remove phase"}>×</button>
                    )}
                  </div>
                  {started && effective && (
                    <p className="zld" data-testid={ending ? "phase-ending" : undefined}>
                      {ending ? `Ends ${shortDate(plusDays(effective, -1))}` : `Changes apply from ${shortDate(effective)}.`}
                    </p>
                  )}
                  {phase.kind === "active" && (
                    <>
                      <div className={editing ? "edit-schedule" : "r2"}>
                        <label className="zf">
                          <span>Amount ({plan.unit})</span>
                          <input inputMode="decimal" value={phase.dose} aria-invalid={checkAmounts && !isPositiveDecimal(mg)}
                            onChange={(e) => set({ dose: e.target.value })} />
                        </label>
                        {editing ? <>
                          {reading && <p className="zld">{reading.display.units} units on the {plan.mix.syringe}-unit syringe</p>}
                          <div className="zf">
                            <span>Frequency</span>
                            <div className="zq" role="group" aria-label="Frequency">
                              {([["daily", "Daily"], ["every", "Every N days"], ["weekdays", "Weekdays"]] as const).map(([value, label]) =>
                                <button key={value} aria-pressed={value === phase.frequency} onClick={() => set({ frequency: value })}>{label}</button>)}
                            </div>
                          </div>
                        </> : <select className="zp" aria-label="Frequency" value={phase.frequency} onChange={(e) => set({ frequency: e.target.value as Frequency })}>
                          <option value="daily">Daily</option>
                          <option value="every">Every N days</option>
                          <option value="weekdays">Weekdays</option>
                        </select>}
                        <div className={editing ? "zrow" : "contents"}>
                          {editing && <small>Time</small>}
                          <span className="zn">
                            <button aria-label="Earlier" disabled={!validTime} onClick={() => set({ time: timeShift(phase.time, -15) })}>−</button>
                            <label className="relative">
                              <b>{validTime ? clock12(phase.time) : "Time"}</b>
                              <input type="time" className="cycle-native" aria-label="Time" value={phase.time} onChange={(e) => set({ time: e.target.value })} />
                            </label>
                            <button aria-label="Later" disabled={!validTime} onClick={() => set({ time: timeShift(phase.time, 15) })}>+</button>
                          </span>
                        </div>
                      </div>
                      {!editing && reading && <p className="zld">{reading.display.units} units on the {plan.mix.syringe}-unit syringe</p>}
                      {phase.frequency === "every" && (
                        <label className="zf">
                          <span>Every (days)</span>
                          <input inputMode="numeric" value={phase.every} onChange={(e) => set({ every: e.target.value })} />
                        </label>
                      )}
                      {phase.frequency === "weekdays" && (
                        <div className="zq mt-2" role="group" aria-label="Weekdays">
                          {WEEK.map(([day, label]) => {
                            const on = phase.days.includes(day);
                            return <button key={day} aria-pressed={on} onClick={() => set({ days: on ? phase.days.filter((x) => x !== day) : [...phase.days, day].sort((a, b) => a - b) })}>{label}</button>;
                          })}
                        </div>
                      )}
                    </>
                  )}
                  <details>
                    <summary className="zlk">{phase.kind === "active" ? "Days and units" : "Days"}</summary>
                    <div className="zf2">
                      <label className="zf"><span>Starts on day</span>
                        <input inputMode="numeric" value={phase.day} readOnly={started} onChange={(e) => set({ day: e.target.value })} />
                      </label>
                      <label className="zf"><span>Length (days)</span>
                        <input inputMode="numeric" value={phase.length} onChange={(e) => set({ length: e.target.value })} />
                      </label>
                    </div>
                    {phase.kind === "active" && (
                      <div className="zrow">
                        <small>Dose unit</small>
                        <div className="zq" role="group" aria-label="Dose unit">
                          {(["mg", "mcg"] as const).map((unit) => <button key={unit} aria-pressed={plan.unit === unit} onClick={() => onUnit(unit)}>{unit}</button>)}
                        </div>
                      </div>
                    )}
                    {started && !ending && <button className="zp d" onClick={() => onRemove(phase.key)}>End it now</button>}
                  </details>
                </section>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}
