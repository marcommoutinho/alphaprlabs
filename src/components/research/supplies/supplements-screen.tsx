"use client";

import { Check, ChevronRight } from "lucide-react";
import { useState } from "react";
import { setSupplementTrackingAction } from "@/app/(private)/app/supplements/actions";
import { Button } from "@/components/alpha/button";
import { useAlphaToast } from "@/components/alpha/toast";
import { clock12 } from "@/lib/alpha/format";
import { GUIDANCE_NOTE, NO_GUIDANCE, NO_ROUTINES, SUPPLEMENTS_INTRO } from "@/lib/supplements/rules";
import type { GridCell, RoutineCard, SupplementDetail, SupplementsView } from "@/lib/supplements/view";
import { cn } from "@/lib/utils";
import { SupplementSheet } from "../log-sheet";
import { useTakeSupplement } from "../supplement-taken";
import { RoutineSheet } from "./routine-sheet";
import { SUPPLIES_MAIN, SuppliesHeader, TrackingNote, TrackingOff, useSheetAction } from "./supplies-shared";

export function SupplementsScreen({ view }: { view: SupplementsView }) {
  const toast = useAlphaToast();
  const tracking = useSheetAction(setSupplementTrackingAction);
  const [editing, setEditing] = useState<RoutineCard | "new" | null>(null);
  const [another, setAnother] = useState<SupplementDetail | null>(null);
  const take = useTakeSupplement((message, tone) => (tone === "error" ? toast.error({ message }) : toast.success({ message })));
  const toggle = (next: boolean) => tracking.run({ enabled: next });
  const active = view.routines.filter((r) => !r.ended);
  const ended = view.routines.filter((r) => r.ended);
  const current = typeof editing === "object" && editing !== null ? (view.routines.find((r) => r.id === editing.id) ?? editing) : editing;

  return (
    <main className={SUPPLIES_MAIN}>
      <SuppliesHeader
        current="supplements"
        tracking={view.tracking}
        pending={tracking.pending}
        onToggle={toggle}
      />
      {!view.tracking ? (
        <TrackingOff
          title="Supplement tracking is off"
          body="Supplements are hidden while this is off. Records are kept."
          pending={tracking.pending}
          onTurnOn={() => toggle(true)}
          testId="supplements-off"
        />
      ) : (
        <>
          {view.today.rows.length > 0 && view.today.rows.length < 5 ? (
            <div className="zr3" aria-hidden>
              {view.today.rows.map((row) => (
                <span key={row.key} className={row.state === "taken" ? "ztk" : row.state === "due" ? "du" : undefined}>
                  <i />
                  {clock12(row.time)}
                </span>
              ))}
            </div>
          ) : null}
          <section aria-labelledby="supplements-today">
            <h2 id="supplements-today" className="kk zg justify-between">
              <span>Today</span>
              <span data-testid="supplements-today-count">
                {view.today.taken} of {view.today.total}
              </span>
            </h2>
            {view.today.rows.length ? (
              <div className="zl">
                {view.today.rows.map((row) => {
                  const detail = row.detail;
                  const body = (
                    <>
                      <b>{row.title}</b>
                      <small>
                        {row.amountLabel} · {clock12(row.time)}
                      </small>
                    </>
                  );
                  return (
                    <div key={row.key} className="zr" data-testid="supplement-today-row" data-state={row.state} data-next={row.next || undefined}>
                      {detail ? (
                        <>
                          <button
                            type="button"
                            className="nm min-h-11 text-left"
                            aria-label={row.title + ": taken at another time"}
                            onClick={() => setAnother(detail)}
                          >
                            {body}
                          </button>
                          <Button
                            className="zp"
                            variant="outline"
                            needsConnection
                            disabled={take.pending}
                            saving={take.busy(row.key)}
                            onClick={() => take.take(detail, null)}
                            aria-label={"Taken: " + row.title}
                          >
                            Taken
                          </Button>
                        </>
                      ) : (
                        <>
                          <span className="nm">{body}</span>
                          {row.takenTime ? (
                            <span className="zp" data-taken data-testid="supplement-status">
                              <Check size={16} aria-hidden />
                              Taken {clock12(row.takenTime)}
                            </span>
                          ) : null}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="zld" data-testid="supplements-today-empty">
                {active.length ? "Nothing to take today." : NO_ROUTINES}
              </p>
            )}
          </section>
          {active.length ? (
            <section aria-labelledby="supplements-routines">
              <h2 className="kk zg" id="supplements-routines">
                Routines · {active.length}
              </h2>
              <div className="zl">
                {active.map((routine) => (
                  <RoutineRow key={routine.id} routine={routine} onOpen={() => setEditing(routine)} />
                ))}
              </div>
            </section>
          ) : null}
          {ended.length ? (
            <section aria-labelledby="supplements-ended">
              <h2 className="kk zg" id="supplements-ended">
                Ended · {ended.length}
              </h2>
              <div className="zl">
                {ended.map((routine) => (
                  <RoutineRow key={routine.id} routine={routine} onOpen={() => setEditing(routine)} />
                ))}
              </div>
            </section>
          ) : null}
          <Button className="zx" data-testid="supplies-add" onClick={() => setEditing("new")}>
            Add supplement
          </Button>
          {view.grid.rows.length ? <WeekGridCard view={view} /> : null}
        </>
      )}
      <section aria-labelledby="supplements-guidance">
        <h2 className="kk zg" id="supplements-guidance">
          Supplied guidance
        </h2>
        {view.guidance.length ? (
          <div className="zl" data-testid="guidance">
            {view.guidance.map((entry) => (
              <div className="zr" key={entry.name}>
                <span className="nm">
                  <b>{entry.name}</b>
                  <small className="whitespace-pre-line">{entry.text}</small>
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="zld" data-testid="guidance">
            {NO_GUIDANCE}
          </p>
        )}
        <p className="zfn">{GUIDANCE_NOTE}</p>
      </section>
      {tracking.error ? (
        <p role="alert" className="zer">
          {tracking.error}
        </p>
      ) : null}
      <TrackingNote note={SUPPLEMENTS_INTRO} />
      <RoutineSheet routine={current} onClose={() => setEditing(null)} />
      <SupplementSheet
        detail={another}
        onClose={() => setAnother(null)}
        pending={take.pending}
        onSubmit={(detail, actual, onError) => take.take(detail, actual, { onDone: () => setAnother(null), onError })}
      />
    </main>
  );
}

function RoutineRow({ routine, onOpen }: { routine: RoutineCard; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="zr"
      data-testid="routine-card"
      data-ended={routine.ended}
      aria-label={`${routine.name}, ${routine.state}`}
    >
      <span className="nm">
        <b data-testid="routine-title">{routine.title}</b>
        <small data-testid="routine-state">{routine.ended ? routine.state : [routine.schedule, routine.state].join(" · ")}</small>
        <small data-testid="routine-dates">{routine.dates}</small>
      </span>
      <ChevronRight className="size-[18px] shrink-0 text-ink-3" aria-hidden />
    </button>
  );
}

const CELL: Record<GridCell, string> = {
  taken: "bg-ink",
  missed: "border-[1.5px] border-dashed border-ink-3",
  later: "border-[1.5px] border-line",
  none: "",
};
const CELL_WORD: Record<GridCell, string> = { taken: "taken", missed: "missed", later: "later today", none: "not scheduled" };

/** R13 "Last 7 days": a 16 px cell per routine per day, and the legend. */
function WeekGridCard({ view }: { view: SupplementsView }) {
  const { days, rows } = view.grid;
  return (
    <section aria-labelledby="supplements-week" className="mt-[22px]">
      <h2 className="kk zg" id="supplements-week">
        Last 7 days
      </h2>
      <div
        className="zc grid grid-cols-[minmax(0,2.8fr)_repeat(7,minmax(0,1fr))] items-center gap-x-1 gap-y-1.5 text-[13px]"
        role="table"
        aria-label="Supplements taken in the last 7 days"
        data-testid="supplements-grid"
      >
        <div role="row" className="contents">
          <span role="columnheader" />
          {days.map((day) => (
            <span
              key={day.date}
              role="columnheader"
              aria-label={day.date}
              className={cn("text-center font-mono text-[12px]", day.today ? "font-semibold text-ink" : "font-medium text-ink-3")}
            >
              {day.letter}
            </span>
          ))}
        </div>
        {rows.map((row) => (
          <div key={row.routineId} role="row" className="contents" data-testid="grid-row">
            <span role="rowheader" className="truncate pr-1">
              {row.name}
            </span>
            {row.cells.map((cell, i) => (
              <i
                key={days[i].date}
                role="cell"
                aria-label={`${days[i].date}: ${CELL_WORD[cell]}`}
                data-cell={cell}
                className={cn("h-4 rounded-[4px]", CELL[cell])}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-4 text-[12px] text-ink-2" aria-hidden>
        <span className="flex items-center gap-1.5">
          <i className="size-3 rounded-[3px] bg-ink" />
          Taken
        </span>
        <span className="flex items-center gap-1.5">
          <i className="size-3 rounded-[3px] border-[1.5px] border-dashed border-ink-3" />
          Missed
        </span>
        <span className="flex items-center gap-1.5">
          <i className="size-3 rounded-[3px] border-[1.5px] border-line" />
          Later today
        </span>
      </div>
    </section>
  );
}
