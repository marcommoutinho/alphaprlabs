"use client";

import { ChevronDown, Download } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SegmentedLinks } from "@/components/alpha/segmented";
import { NO_CYCLE_OPTION, NOT_EVIDENCE } from "@/lib/progress/rules";
import { NO_CYCLE_PARAM, type ProgressRange, type ProgressScreen as Screen } from "@/lib/progress/screen";
import { CheckInSheet, type CheckInContext } from "../check-in-sheet";
import { Axis, DoseLanes, FeelingChart, MeasureChart } from "./charts";
import { CheckIns } from "./check-ins";
import "../cycles/signal-cycles.css";
import "./signal-progress.css";

const RANGE_LABELS: Record<ProgressRange, string> = { "7d": "7 days", "30d": "30 days", cycle: "Cycle" };

/** The page's own URL with a new range or cycle (the other one kept). */
function hrefWith(screen: Screen, change: { range?: ProgressRange; cycle?: string }): string {
  const params = new URLSearchParams();
  const range = change.range ?? screen.range;
  const cycle = change.cycle ?? screen.cycleId ?? NO_CYCLE_PARAM;
  params.set("range", range);
  params.set("cycle", cycle);
  return `/app/progress?${params.toString()}`;
}

export function ProgressScreen({ screen, checkIn }: { screen: Screen; checkIn: CheckInContext }) {
  const router = useRouter();
  const [sheetOpen, setSheetOpen] = useState(false);
  const { feeling, tiles, measure } = screen;
  const ranges = screen.ranges.map((range) => ({ key: range, label: RANGE_LABELS[range], href: hrefWith(screen, { range }) }));
  const checkInLabel = screen.todayCheckIn ? "Edit today's check-in" : "Check in";

  return (
    <main className="signal-research signal-cycles signal-progress zs">
      <header className="zb justify-between">
        <h1 className="zh">Progress</h1>
        <button type="button" className="zp check-action" onClick={() => setSheetOpen(true)} data-testid="progress-check-in">
          {checkInLabel}
        </button>
      </header>
      <SegmentedLinks links={ranges} current={screen.range} label="Range" className="zq f" />
      <CyclePicker screen={screen} onPick={(cycle) => router.push(hrefWith(screen, { cycle }))} />
      <section className="zc mt-3.5" aria-label="Feeling" data-testid="progress-now">
        <div className="kk justify-between">
          <span data-testid="feeling-label">{feeling.label}</span>
          <span>{feeling.rangeLabel}</span>
        </div>
        <div className="zq2 mt-3">
          <strong>
            <span data-testid="feeling-average">{feeling.average ?? "—"}</span>
            <small>/5</small>
          </strong>
          <p>
            <b>
              {tiles.checkIns.value} {tiles.checkIns.value === "1" ? "check-in" : "check-ins"}
            </b>
            {tiles.checkIns.context}
          </p>
        </div>
        <FeelingChart key={screen.from} points={feeling.points} preCycle={feeling.preCycle} today={screen.today} />
        <div className="mt-3">
          <DoseLanes tracks={screen.tracks} />
          <Axis labels={feeling.axis} />
          {feeling.preCycle ? <span className="text-[11px] text-ink-3">before cycle</span> : null}
        </div>
        {feeling.change && (
          <p className="zld" data-testid="feeling-change">
            {[feeling.change.text, feeling.change.caption].join(" · ")}
          </p>
        )}
      </section>
      {measure ? (
        <section aria-label={measure.name} className="zc mt-2.5" data-testid="measure-card">
          <div className="kk justify-between">
            <span>
              {measure.name} · {measure.entries}
            </span>
            <span>{measure.unit}</span>
          </div>
          <div className="zq2 mt-3">
            <strong className="reading" style={{ "--digits": measure.latest.length } as React.CSSProperties} data-testid="measure-latest">
              {measure.latest}
            </strong>
            {measure.change ? (
              <p data-testid="measure-change">
                <b>{measure.change.text}</b>
                {measure.change.since}
              </p>
            ) : (
              <p>{measure.entries}</p>
            )}
          </div>
          <MeasureChart key={screen.from} points={measure.points} preCycle={feeling.preCycle} />
        </section>
      ) : null}
      <div className="zk3">
        <Tile
          label="Adherence"
          value={tiles.adherence?.value ?? "—"}
          unit={tiles.adherence?.unit}
          context={tiles.adherence?.context ?? "No cycle selected"}
          testId="tile-adherence"
        />
        <Tile label="Check-ins" value={tiles.checkIns.value} context={tiles.checkIns.context} testId="tile-check-ins" />
        <Tile label="Skipped" value={tiles.skipped?.value ?? "—"} context={tiles.skipped?.context ?? "No cycle selected"} testId="tile-skipped" />
      </div>
      <section aria-labelledby="progress-check-ins">
        <h2 id="progress-check-ins" className="kk zg">Check-ins</h2>
        {screen.rows.length ? (
          <>
            <CheckIns
              key={`${screen.cycleId}-${screen.range}`}
              rows={screen.rows}
              commonPlan={screen.commonPlan}
              onEdit={() => setSheetOpen(true)}
            />
            <a href={screen.exportHref} download className="zp mt-2" data-testid="export-csv-phone">
              <Download size={16} aria-hidden />
              Export CSV
            </a>
          </>
        ) : (
          <p className="zld" data-testid="progress-empty">
            No check-ins in this range. One a day is enough — gaps stay gaps, never zeros.
          </p>
        )}
      </section>
      <section aria-labelledby="progress-effects">
        <h2 id="progress-effects" className="kk zg">
          Unwanted effects
        </h2>
        {screen.effects.length ? (
          <div className="zl">
            <p className="zld mb-2" data-testid="tile-effects">
              <span data-slot="value">{tiles.effects.value}</span> {tiles.effects.context}
            </p>
            {screen.effects.map((effect) => (
              <div key={effect.label} className="zr" data-testid="effect-row">
                <span className="nm">
                  <b>{effect.label}</b>
                  <small>{effect.dates}</small>
                </span>
                <span className="v">{effect.count}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="zld">None reported in this range.</p>
        )}
      </section>
      <p className="zfn">
        {screen.sparse ? `${screen.sparse} ` : ""}
        {NOT_EVIDENCE}.
      </p>
      <CheckInSheet open={sheetOpen} feeling={null} start={screen.todayCheckIn} context={checkIn} onClose={() => setSheetOpen(false)} />
    </main>
  );
}

/** The mono "cycle · day" line, which also picks the cycle (a native select over it). */
function CyclePicker({ screen, onPick }: { screen: Screen; onPick: (cycle: string) => void }) {
  if (!screen.cycles.length)
    return (
      <div className="mt-3 text-[13px] font-medium text-ink-3" data-testid="progress-header">
        {screen.header}
      </div>
    );
  return (
    <label className="relative inline-flex max-w-full items-center gap-1 mt-3 text-[13px] font-medium text-ink-3">
      <span className="truncate" data-testid="progress-header">
        {screen.header}
      </span>
      <ChevronDown className="size-3.5 shrink-0" aria-hidden />
      <select
        aria-label="Cycle"
        value={screen.cycleId ?? NO_CYCLE_PARAM}
        onChange={(event) => onPick(event.target.value)}
        className="absolute inset-0 size-full cursor-pointer appearance-none text-base leading-none opacity-0"
      >
        {screen.cycles.map((cycle) => (
          <option key={cycle.id} value={cycle.id}>
            {cycle.name}
          </option>
        ))}
        <option value={NO_CYCLE_PARAM}>{NO_CYCLE_OPTION}</option>
      </select>
    </label>
  );
}

function Tile({ label, value, unit, context, testId }: { label: string; value: string; unit?: string; context: string; testId: string }) {
  return (
    <div data-testid={testId}>
      <small>{label}</small>
      <b>
        <span data-slot="value">{value}</span>
        {unit}
      </b>
      <small data-slot="context">{context}</small>
    </div>
  );
}
