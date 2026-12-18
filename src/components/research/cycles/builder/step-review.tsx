"use client";

import { ChevronRight } from "lucide-react";
import { shortDate } from "@/lib/alpha/format";
import type { BuilderState } from "@/lib/cycles/builder";
import { plusDays } from "@/lib/cycles/geometry";
import { CYCLE_LIMITS } from "@/lib/cycles/rules";
import { isLocalDate } from "@/lib/schedule/zone";

export function CycleFields({
  state, timeZone, zones, totalDays, startLocked, showFields, onChange, onStart, children,
}: {
  state: BuilderState;
  timeZone: string;
  zones: readonly string[];
  totalDays: number;
  startLocked: boolean;
  showFields: boolean;
  onChange: (patch: Partial<Pick<BuilderState, "name" | "goal" | "baseline" | "timeZone">>) => void;
  onStart: (date: string) => void;
  children: React.ReactNode;
}) {
  const valid = isLocalDate(state.start);
  return (
    <>
      {showFields && <>
        <label className="zf">
          <span>Name</span>
          <input name="name" autoComplete="off" required maxLength={CYCLE_LIMITS.name} value={state.name}
            onChange={(e) => onChange({ name: e.target.value })} />
        </label>
        <label className="zf">
          <span>Goal</span>
          <input name="goal" autoComplete="off" required maxLength={CYCLE_LIMITS.goal} value={state.goal}
            onChange={(e) => onChange({ goal: e.target.value })} />
        </label>
        <details>
          <summary className="zr mt-3"><span className="nm"><b>Time zone</b><small>{timeZone}</small></span><ChevronRight aria-hidden /></summary>
          <label className="zf">
            <span>Time zone</span>
            <select name="timeZone" value={timeZone} onChange={(e) => onChange({ timeZone: e.target.value })}>
              {!timeZone && <option value="">Choose a time zone</option>}
              {zones.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
            </select>
          </label>
          <label className="zf">
            <span>Starting baseline</span>
            <input name="baseline" autoComplete="off" maxLength={CYCLE_LIMITS.baseline} value={state.baseline}
              onChange={(e) => onChange({ baseline: e.target.value })} />
          </label>
        </details>
      </>}
      {children}
      <div className="zrow">
        <div>
          <small>Start</small>
          <label className="relative">
            <b>{valid ? shortDate(state.start) : "Choose a date"}</b>
            <input type="date" value={state.start} readOnly={startLocked} onChange={(e) => onStart(e.target.value)}
              aria-label="Cycle starts" className="cycle-native" />
          </label>
          {valid && totalDays > 0 && <p data-testid="cycle-length">Ends {shortDate(plusDays(state.start, totalDays - 1))}</p>}
        </div>
        {!startLocked && (
          <span className="zn">
            <button disabled={!valid} onClick={() => onStart(plusDays(state.start, -1))} aria-label="Earlier">−</button>
            <button disabled={!valid} onClick={() => onStart(plusDays(state.start, 1))} aria-label="Later">+</button>
          </span>
        )}
      </div>
    </>
  );
}
