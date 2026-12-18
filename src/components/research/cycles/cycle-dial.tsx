"use client";

import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useId, useRef, useState, useTransition, type CSSProperties } from "react";
import { cycleStateAction } from "@/app/(private)/app/cycles/actions";
import { OFFLINE_REASON, useOnline } from "@/components/alpha/online";
import { Sheet, SheetClose, SheetContent } from "@/components/alpha/sheet";
import { useAlphaToast } from "@/components/alpha/toast";
import { shortDate } from "@/lib/alpha/format";
import { SAVE_FAILED_MESSAGE } from "@/lib/app/save";
import { daysBetween, plusDays } from "@/lib/cycles/geometry";
import { MARK_LABELS, type DayMark } from "@/lib/cycles/marks";
import type { CycleScreen } from "@/lib/cycles/screens";
import { RecordBody } from "./history";

type DialProps = Pick<CycleScreen, "status" | "dial" | "now" | "ticks"> & { adherence: CycleScreen["tiles"]["adherence"] };
type Slot = DialProps["dial"]["days"][string][number];
const dayLabels = { ...MARK_LABELS, F: "Scheduled" };
const order: DayMark[] = ["M", "D", "S", "L", "N", "H", "F"];

function SelectedDay({ items, date, labels, current }: {
  items: Slot[];
  date: string;
  labels: string[];
  current?: string;
}) {
  const [expanded, expand] = useState(false);
  const [record, showRecord] = useState<string>();
  const [open, setOpen] = useState(false);
  const list = useId();
  const toast = useAlphaToast();
  const keyOf = (slot: Slot) => slot.record?.key ?? `${date}:${slot.label}`;
  const selected = items.find((item) => keyOf(item) === record);
  const groups = order.map((mark) => ({ mark, entries: items.filter((item) => item.mark === mark) }))
    .filter(({ entries }) => entries.length);
  const summary = groups.map(({ mark, entries }) => `${entries.length} ${dayLabels[mark].toLowerCase()}`).join(" · ");
  const different = items.filter(({ record }) => record?.planned).length;
  const paused = groups.length === 1 && groups[0].mark === "H";

  return (
    <>
      <section className="ob-r ob-rc dayc">
        <div aria-live="polite" aria-atomic>
          <div className="kk"><span>{shortDate(date)}</span>{current && <time>{current}</time>}</div>
          <button className="dsum" disabled={!items.length} aria-expanded={!!items.length && expanded}
            aria-controls={items.length ? list : undefined} onClick={() => expand(!expanded)}>
            <span className="dg" aria-hidden>{items.map((slot) => <i key={keyOf(slot)} className={`g x${slot.mark}`} />)}</span>
            <b>
              {paused ? "Paused" : summary || "Nothing due"}
              {different > 0 && <> · <span>{different} {different === 1 ? "differs" : "differ"}</span></>}
            </b>
            {items.length > 0 && <ChevronRight size={18} aria-hidden />}
          </button>
        </div>
        {items.length > 0 && (
          <ul className="dlist" id={list} hidden={!expanded}>
            {groups.map(({ mark, entries }) => (
              <li key={mark} className={mark === "M" ? "m" : undefined}>
                <span><i className={`g x${mark}`} aria-hidden /><em>{dayLabels[mark]}</em></span>
                <div>
                  {entries.map((item) => (
                    <button key={keyOf(item)} aria-haspopup="dialog" onClick={() => {
                      toast.dismiss();
                      showRecord(keyOf(item));
                      setOpen(true);
                    }}>
                      {labels[item.label]}
                      {item.record?.planned && <u> {item.record.amount} of {item.record.planned}</u>}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Sheet open={open && !!selected} onOpenChange={setOpen}>
        {selected && (
          <SheetContent size="auto" className="cycle-day-sheet" title={<span className="cycle-title">{labels[selected.label]}</span>}
            context={
              <div className={`signal-cycles x${selected.mark}`}>
                <div className="kk"><span>{dayLabels[selected.mark]}</span><time>{shortDate(date)}</time></div>
              </div>
            }>
            <div className="signal-cycles px-2">
              <RecordBody {...selected} scheduledDate={date} />
              {!selected.record?.logHref && <SheetClose className="zx q">Close</SheetClose>}
            </div>
          </SheetContent>
        )}
      </Sheet>
    </>
  );
}

export function CycleDial({ status, dial, now, ticks, adherence }: DialProps) {
  const focus = daysBetween(dial.start, dial.focus);
  const [selected, select] = useState(focus);
  const last = daysBetween(dial.start, dial.end);
  const chosen = plusDays(dial.start, selected);
  const items = dial.days[chosen] ?? [];
  // Limit the rendered arc so a long cycle cannot overlap itself on the wheel.
  const firstMark = Math.max(0, selected - 11);
  const lastMark = Math.min(last, selected + 11);
  const current = status === "Active" || status === "In break" ? "Today" : status;
  return (
    <>
      <SelectedDay date={chosen} items={items} labels={dial.labels} current={selected === focus ? current : undefined} />
      <section className={`ob cy${status === "Paused" ? " hold" : ""}`} aria-label="Cycle days">
        <div className="ob-m">
          <i className="ob-disc" />
          <div className="ob-w" style={{ "--cycle-angle": `${-selected * 7}deg` } as CSSProperties}>
            <i className="ob-tk" />
            {Array.from({ length: lastMark - firstMark + 1 }, (_, offset) => {
              const i = offset + firstMark;
              const date = plusDays(dial.start, i);
              const marks = dial.days[date] ?? [];
              const far = Math.abs(selected - i) > 6;
              const layout = marks.length > 6 ? "dense" : marks.length > 3 ? "six" : !marks.length ? "gp" : "";
              const className = ["ob-y", layout, i === focus && "td", i === selected && "on", far && "far"].filter(Boolean).join(" ");
              const style = { "--g": `${i * 7}deg` } as CSSProperties;
              const dots = marks.map(({ mark }, k) => <i key={k} className={`x${mark}`} />);
              if (far) return <span key={date} className={className} style={style} aria-hidden>{dots}</span>;
              const summary = marks.map(({ label, mark }) => `${dial.labels[label]} ${dayLabels[mark]}`).join(", ");
              return (
                <button key={date} className={className} style={style} onClick={() => select(i)}
                  aria-label={`${shortDate(date)}: ${summary || "Nothing due"}`} aria-pressed={i === selected}>
                  {dots}
                </button>
              );
            })}
          </div>
        </div>
        <i className="ob-ray" />
        <div className="ob-hub cy" data-testid="cycle-now">
          <small>{now.label}</small>
          {status === "Ended" ? (
            <><b>{adherence.value}<i>{adherence.unit}</i></b><span>Adherence</span></>
          ) : (
            <><b data-wide={ticks.total >= 100 || undefined}>{now.value}<i>{status === "Upcoming" ? now.unit : `/${ticks.total}`}</i></b>
              <span>{now.right}</span></>
          )}
        </div>
        {selected > 0 && (
          <button className="ob-sd l st" aria-label={`Previous day, ${shortDate(plusDays(chosen, -1))}`} onClick={() => select(selected - 1)}>
            <ChevronLeft aria-hidden />
          </button>
        )}
        {selected < last && (
          <button className="ob-sd r st" aria-label={`Next day, ${shortDate(plusDays(chosen, 1))}`} onClick={() => select(selected + 1)}>
            <ChevronRight aria-hidden />
          </button>
        )}
      </section>
    </>
  );
}

type ActionProps = Pick<CycleScreen, "id" | "name" | "version" | "logged" | "status" | "ticks"> & { remaining: number; end: string };

export function CycleActions({ id, name, version, logged, status, ticks, remaining, end }: ActionProps) {
  const [confirm, setConfirm] = useState(false);
  const [busy, start] = useTransition();
  const saving = useRef(false);
  const online = useOnline();
  const toast = useAlphaToast();
  const paused = status === "Paused";

  function change(action: "pause" | "resume" | "end") {
    if (saving.current || !online) return;
    saving.current = true;
    start(async () => {
      try {
        const result = await cycleStateAction(id, version, action);
        if (!result.saved) return toast.error({ message: result.toast ?? SAVE_FAILED_MESSAGE });
        setConfirm(false);
        const text = action === "pause" ? "paused · reminders off" : action === "resume" ? "resumed" : "ended · history kept";
        toast.success({ message: `${name} ${text}` });
      } catch (error) {
        unstable_rethrow(error);
        toast.error({ message: SAVE_FAILED_MESSAGE });
      } finally {
        saving.current = false;
      }
    });
  }

  if (status === "Ended") {
    return <div className="cacts"><p className="endn">Ended {shortDate(end)} · reminders off · history kept</p></div>;
  }
  const disabled = busy || !online;
  return (
    <div className="cacts">
      {status !== "Upcoming" && (
        <button className={paused ? "bp go" : "bp"} disabled={disabled} onClick={() => change(paused ? "resume" : "pause")}>
          {paused ? <Play className="i f" aria-hidden /> : <Pause className="i f" aria-hidden />}{paused ? "Resume" : "Pause"}
        </button>
      )}
      <button className={status === "Upcoming" ? "be col-span-2" : "be"} disabled={disabled} onClick={() => { toast.dismiss(); setConfirm(true); }}>End cycle</button>
      {!online && <p className="endn" role="status">{OFFLINE_REASON}</p>}
      <Sheet open={confirm} onOpenChange={(open) => { if (!busy) setConfirm(open); }}>
        <SheetContent size="auto" title={`End ${name}?`}>
          <div className="signal-cycles">
            <p className="sub">{status === "Upcoming" ? status : `Day ${ticks.day} of ${ticks.total}`}</p>
            <ul className="rv">
              <li><b>Reminders</b><em>Stop now</em></li>
              <li><b>History</b><em>{logged} logged · kept</em></li>
              <li><b>Not yet due</b><em>{remaining} removed</em></li>
            </ul>
            <div className="btns">
              <button className="b2" disabled={busy} onClick={() => setConfirm(false)}>Keep cycle</button>
              <button className="b1 dz" disabled={disabled} onClick={() => change("end")}>End cycle</button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
