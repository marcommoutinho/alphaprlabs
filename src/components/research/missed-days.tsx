"use client";

import { useState, useTransition } from "react";
import { ChevronDown } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { skipDayAction, undoDayAction } from "@/app/(private)/app/today/actions";
import { Button } from "@/components/alpha/button";
import { OFFLINE_REASON, useOnline } from "@/components/alpha/online";
import { Sheet, SheetContent } from "@/components/alpha/sheet";
import { useAlphaToast } from "@/components/alpha/toast";
import { clock12, massLabel, shortDate } from "@/lib/alpha/format";
import { SAVE_FAILED_MESSAGE } from "@/lib/app/save";
import { UNDO_FAILED } from "@/lib/doses/rules";
import type { TodayDose, TodayView } from "@/lib/doses/today";

export type DayReview = {
  date: string;
  open: TodayDose[];
  kept: TodayView["keptByDay"][string];
};

type Props = {
  open: TodayDose[];
  kept: TodayView["keptByDay"];
  review: DayReview | null;
  onReview: (date: string | null) => void;
  onSkip: (item: TodayDose) => void;
  onLog: (item: TodayDose) => void;
  busy: boolean;
  doseDisabled: (key: string) => boolean;
  requestKey: (key: string) => string;
  dropKey: (key: string) => void;
};

export function MissedDays({ open, kept, review, onReview, onSkip, onLog, busy, doseDisabled, requestKey, dropKey }: Props) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const groups = new Map<string, TodayDose[]>();
  for (const item of open) {
    const day = groups.get(item.localDate) ?? [];
    day.push(item);
    groups.set(item.localDate, day);
  }
  const online = useOnline();
  const toast = useAlphaToast();
  const [pending, start] = useTransition();
  function undo(ids: string[], snapshot: DayReview) {
    start(async () => {
      try {
        const result = await undoDayAction(ids, ids.map(() => crypto.randomUUID()));
        if (result.error) toast.error({ message: result.error });
        else for (const item of snapshot.open) dropKey(item.key);
      } catch (error) {
        unstable_rethrow(error);
        toast.error({ message: UNDO_FAILED });
      }
    });
  }

  function submit(snapshot: DayReview) {
    start(async () => {
      try {
        const result = await skipDayAction(snapshot.date, snapshot.open.map((item) => ({
          requestKey: requestKey(item.key),
          key: item.key,
          seenScheduledAt: item.scheduledAt,
          seenDoseMg: item.doseMg,
        })));
        onReview(null);
        if ("error" in result) toast.error({ message: result.error });
        else toast.success({
          message: `${result.ids.length} skipped · ${shortDate(snapshot.date)}`,
          action: { label: "Undo", onAction: () => undo(result.ids, snapshot) },
        });
      } catch (error) {
        unstable_rethrow(error);
        toast.error({ message: SAVE_FAILED_MESSAGE });
      }
    });
  }

  return <>
    {open.length > 0 && <section className="open o2o" aria-label="Overdue">
      <h2 className="sr-only">Open {open.length}</h2>
      {Array.from(groups, ([date, entries]) => (
        <div className="od" key={date}>
          <header>
            <span aria-hidden className="dg">
              {kept[date]?.map((entry) => <i key={entry.key} className={entry.state === "taken" ? "g xL" : "g xS"} />)}
              {entries.map((entry) => <i key={entry.key} className="g xM" />)}
            </span>
            <b>{shortDate(date)} <i>{entries.length}</i></b>
            {entries.length > 1 && <button className="bday" disabled={busy || pending} onClick={() => onReview(date)}>Skip day…</button>}
            <button type="button" className="bday" data-openx aria-expanded={!!expanded[date]}
              aria-label={shortDate(date) + " · " + entries.length + " open"} aria-controls={"open-" + date}
              onClick={() => setExpanded((before) => ({ ...before, [date]: !before[date] }))}>
              <ChevronDown aria-hidden />
            </button>
          </header>
          <div id={"open-" + date} hidden={!expanded[date]}>
          {entries.map((item) => (
            <div className="or" data-testid="today-overdue" key={item.key}>
              <div className="nm">
                <b>{item.peptideName}</b>
                <small>{clock12(item.localTime)} · {item.draw.kind === "units" ? `${item.draw.units} units` : massLabel(item.doseMg)}</small>
              </div>
              <button className="bs" disabled={pending || !online || doseDisabled(item.key)} title={online ? undefined : OFFLINE_REASON}
                aria-label={`Skip ${item.peptideName}, ${shortDate(date)}`} onClick={() => onSkip(item)}>Skip</button>
              <button className="bl" disabled={pending || doseDisabled(item.key)}
                aria-label={`Log ${item.peptideName}, ${shortDate(date)}`} onClick={() => onLog(item)}>Log</button>
            </div>
          ))}
          </div>
        </div>
      ))}
    </section>}
    <Sheet open={!!review} onOpenChange={(shown) => { if (!shown && !pending) onReview(null); }}>
      {review && <SheetContent title={shortDate(review.date)} className="signal-day-review" size="auto" footer={<>
        <Button variant="outline" disabled={pending} onClick={() => onReview(null)}>Keep open</Button>
        <Button variant="ink" needsConnection saving={pending} disabled={busy || pending} onClick={() => submit(review)}>
          Skip {review.open.length} items
        </Button>
      </>}>
        <div className="px-1.5">
          <p className="sub">{review.open.length} open · {review.kept.length} kept</p>
          <ul className="rv">
            {review.open.map((item) => <li key={item.key}>
              <i className="g xM" aria-hidden />
              <b>{item.peptideName}
                <small>{item.cycleName} · {clock12(item.localTime)}</small>
              </b>
              <em>Will be skipped</em>
            </li>)}
            {review.kept.map((item) => <li key={item.key} className="k">
              <i className={item.state === "taken" ? "g xL" : "g xS"} aria-hidden />
              <b>{item.name}</b>
              <em>{item.state === "taken" ? "Logged" : "Skipped"} · stays</em>
            </li>)}
          </ul>
          <p className="note">Logged entries and other dates stay as they are.</p>
        </div>
      </SheetContent>}
    </Sheet>
  </>;
}
