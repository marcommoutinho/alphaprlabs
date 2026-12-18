"use client";

import { ChevronDown, ChevronRight, Download } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SegmentedLinks } from "@/components/alpha/segmented";
import { NO_CYCLE_OPTION, NOT_EVIDENCE } from "@/lib/progress/rules";
import { NO_CYCLE_PARAM, type ProgressRange, type ProgressScreen as Screen } from "@/lib/progress/screen";
import { CheckInSheet, type CheckInContext } from "../check-in-sheet";
import { Axis, DoseLanes, FeelingChart, MeasureChart } from "./charts";

/** Check-in rows the phone shows before "See all". */
const PHONE_ROWS = 5;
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
  const [allRows, setAllRows] = useState(false);
  const { feeling, tiles, measure } = screen;
  const phoneRows = allRows ? screen.rows : screen.rows.slice(0, PHONE_ROWS);
  const ranges = screen.ranges.map((range) => ({ key: range, label: RANGE_LABELS[range], href: hrefWith(screen, { range }) }));
  const checkInLabel = screen.todayCheckIn ? "Edit today's check-in" : "Check in";

  return (
    <main className="signal-research zs">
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
        <p className="zld" data-testid="feeling-change">
          {feeling.change
            ? [feeling.change.text, feeling.change.caption].join(" · ")
            : feeling.average
              ? "Not enough check-ins to compare"
              : "No check-ins in this range"}
        </p>
        {screen.tracks.length > 0 || feeling.preCycle ? (
          <div className="mt-3 grid gap-y-1.5">
            <DoseLanes tracks={screen.tracks} />
            <Axis labels={feeling.axis} />
            {feeling.preCycle ? <span className="text-[11px] text-ink-3">before cycle</span> : null}
          </div>
        ) : null}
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
      ) : (
        <section aria-label="Measurements" className="zc mt-2.5" data-testid="measure-empty">
          <div className="kk">Measurements</div>
          <p className="zld">None in this range. Add weight, waist or sleep to a check-in and it charts here.</p>
        </section>
      )}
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
        <div className="kk zg justify-between">
          <h2 id="progress-check-ins">Check-ins</h2>
          {screen.rows.length > PHONE_ROWS ? (
            <button type="button" className="zp" onClick={() => setAllRows(!allRows)} aria-expanded={allRows}>
              {allRows ? "Show fewer" : "See all"}
            </button>
          ) : null}
        </div>
        {screen.rows.length ? (
          <>
            <ol className="zl" aria-label="Check-ins in this range">
              {phoneRows.map((row) => (
                <li key={row.day} className="zr" data-testid="progress-row" data-day={row.day}>
                  <span className="nm">
                    <b>{row.date}</b>
                    {row.note ? <small>{row.note}</small> : null}
                    {row.effects || row.measure ? <small>{[row.effects, row.measure].filter(Boolean).join(" · ")}</small> : null}
                    {row.phase || row.doses ? <small data-slot="beside">{[row.phase, row.doses].filter(Boolean).join(" · ")}</small> : null}
                  </span>
                  {row.today ? (
                    <button type="button" aria-label={checkInLabel} className="v flex min-h-11 items-center gap-2" onClick={() => setSheetOpen(true)}>
                      <span data-slot="feeling">{row.feelingText}</span>
                      <ChevronRight size={18} aria-hidden />
                    </button>
                  ) : (
                    <span className="v" data-slot="feeling">
                      {row.feelingText}
                    </span>
                  )}
                </li>
              ))}
            </ol>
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
