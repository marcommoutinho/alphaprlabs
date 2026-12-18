"use client";

import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useRef, useState, useTransition, type CSSProperties } from "react";
import { cycleStateAction } from "@/app/(private)/app/cycles/actions";
import { OFFLINE_REASON, useOnline } from "@/components/alpha/online";
import { Sheet, SheetContent } from "@/components/alpha/sheet";
import { useAlphaToast } from "@/components/alpha/toast";
import { shortDate } from "@/lib/alpha/format";
import { SAVE_FAILED_MESSAGE } from "@/lib/app/save";
import { daysBetween, plusDays } from "@/lib/cycles/geometry";
import { MARK_LABELS } from "@/lib/cycles/marks";
import type { CycleScreen } from "@/lib/cycles/screens";

type DialProps = Pick<CycleScreen, "status" | "dial" | "now" | "ticks">;

export function CycleDial({ status, dial, now, ticks }: DialProps) {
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
      <section className="ob-r ob-rc" aria-live="polite" aria-atomic>
        <div className="kk"><span>{shortDate(chosen)}</span>{selected === focus && <time>{current}</time>}</div>
        {items.length ? (
          <ul className="ob-dl">
            {items.map(({ label, mark }, index) => (
              <li key={index}>
                <i className={`g x${mark}`} />
                <b>{dial.labels[label]}</b>
                <em className={mark === "M" ? "m" : ""}>{MARK_LABELS[mark]}</em>
              </li>
            ))}
          </ul>
        ) : <p className="ob-u">{status === "Paused" ? "Paused" : "Nothing due"}</p>}
      </section>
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
              const className = ["ob-y", !marks.length && "gp", i === focus && "td", i === selected && "on", far && "far"].filter(Boolean).join(" ");
              const style = { "--g": `${i * 7}deg` } as CSSProperties;
              const dots = marks.slice(0, 3).map(({ mark }, k) => <i key={k} className={`x${mark}`} />);
              if (far) return <span key={date} className={className} style={style} aria-hidden>{dots}</span>;
              const summary = marks.map(({ label, mark }) => `${dial.labels[label]} ${MARK_LABELS[mark]}`).join(", ");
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
          <b data-wide={ticks.total >= 100 || undefined}>{now.value}<i>{status === "Upcoming" ? now.unit : `/${ticks.total}`}</i></b>
          <span>{now.right}</span>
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
