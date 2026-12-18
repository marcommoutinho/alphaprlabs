"use client";

import { useEffect, useRef, useState, useTransition, type CSSProperties } from "react";
import { unstable_rethrow } from "next/navigation";
import { Check, Play, Undo2, WifiOff } from "lucide-react";
import { cycleStateAction } from "@/app/(private)/app/cycles/actions";
import Link from "@/components/alpha/link";
import { useOnline, OFFLINE_REASON } from "@/components/alpha/online";
import { useAlphaToast } from "@/components/alpha/toast";
import { clock12, massLabel, shortDate } from "@/lib/alpha/format";
import { SAVE_FAILED_MESSAGE } from "@/lib/app/save";
import { NO_MIXTURE_NOTE, wallOf } from "@/lib/doses/rules";
import type { TodayDose, TodayView } from "@/lib/doses/today";
import { doseStatus, todayArc } from "./today-arc";
import { cn } from "@/lib/utils";

type Props = {
  view: TodayView;
  items: readonly TodayDose[];
  nowMs: number;
  disabled: (key: string) => boolean;
  current: TodayDose | undefined;
  onSelect: (item: TodayDose) => void;
  onUndo?: () => void;
  onLog: (item: TodayDose) => void;
  onSkip: (item: TodayDose) => void;
  onOpen: (key: string) => void;
  onReview: (date: string) => void;
};

function tick(time: string) {
  return clock12(time).replace(":00", "").replace(" AM", "a").replace(" PM", "p");
}

export function TodayDial({ view, items, nowMs, disabled, current, onSelect, onUndo, onLog, onSkip, onOpen, onReview }: Props) {
  const toast = useAlphaToast();
  const online = useOnline();
  const [resuming, startResume] = useTransition();
  const open = items.filter((item) => item.kind === "open").reverse();
  const today = items.filter((item) => item.kind === "today");
  const paused = view.pausedCycle;
  const cycle = view.headerCycle;
  const actionable = current && current.kind !== "next" && (current.state === "due" || current.kind === "open");
  const disc = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ width: 390, radius: 390 * 0.56 });
  useEffect(() => {
    const circle = disc.current;
    const viewport = circle?.parentElement;
    if (!circle || !viewport) return;
    const observer = new ResizeObserver(() => {
      setSize({ width: viewport.clientWidth, radius: circle.offsetWidth / 2 });
    });
    observer.observe(circle);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [view.hasCycles]);
  const list = current?.kind === "open" ? open.concat(today) : today;
  if (current?.kind === "next") list.push(current);
  const arc = todayArc(list, current, size);
  const [tone, label] = current ? doseStatus(current, nowMs) : ["", ""];
  const recorded = current && (current.state === "taken" || current.state === "skipped");
  const blocked = !!current && (disabled(current.key) || !online);
  const dayReview = current?.kind === "open" && open.filter((item) => item.localDate === current.localDate).length > 1;
  const heading = cycle ?? paused;
  const resume = () => {
    if (!paused) return;
    startResume(async () => {
      try {
        const result = await cycleStateAction(paused.id, paused.version, "resume");
        if (result.toast) toast.error({ message: result.toast });
      } catch (error) {
        unstable_rethrow(error);
        toast.error({ message: SAVE_FAILED_MESSAGE });
      }
    });
  };

  return (
    <div id="today-focus" className={view.hasCycles ? "fold" : undefined}>
      <header className="top">
        <div className="dt" title={view.timeZone} data-testid="today-date">
          {view.shortDate}
          <small>{clock12(wallOf(new Date(nowMs), view.timeZone).slice(11, 16))}</small>
        </div>
        {heading && (
          <Link href={`/app/cycles/${heading.id}`} className="chip" aria-label={`${heading.name} · ${view.cycleDay ?? "Paused"}`}>
            {cycle && <i className="pg" style={{ "--p": cycle.day / Math.max(1, cycle.total) } as CSSProperties} />}
            <b>{heading.name}</b>
            <span>{cycle ? `${cycle.day}/${cycle.total}` : "Paused"}</span>
          </Link>
        )}
      </header>

      {view.hasCycles && <>
        {current ? (
          <section className={`ob-r gr sw x${tone}`} key={current.key} data-testid="today-hero" aria-live="polite"
            data-mode={current.kind === "today" ? (recorded ? current.state : tone === "D" ? "due" : "later") : current.kind}>
            <div className="kk">
              <span>{label}</span>
              <time>{current.kind === "today" ? "" : `${shortDate(current.localDate)} · `}{clock12(current.localTime)}</time>
            </div>
            <h2 data-testid="hero-name" className={current.peptideName.length > 15 ? "lg" : undefined}>
              {current.kind !== "next" ? <button type="button" disabled={disabled(current.key)} onClick={() => onOpen(current.key)}>{current.peptideName}</button> : current.peptideName}
            </h2>
            <div className="ob-u">
              {recorded ? <>
                <b>{massLabel(current.amountMg ?? current.doseMg)}</b>
                {current.actualAt && " · " + clock12(wallOf(current.actualAt, current.timeZone).slice(11, 16))}
                {current.site && " · " + current.site}
              </> : current.draw.kind === "units" ? <>
                <b><span data-testid="hero-units">{current.draw.units}</span> units</b> · {massLabel(current.doseMg)} · {current.draw.volume} mL
                {current.draw.flag && <p role="alert">{current.draw.flag}</p>}
              </> : <>
                <b data-testid="hero-mg">{massLabel(current.doseMg)}</b>
                <p>{current.draw.kind === "error" ? current.draw.message : NO_MIXTURE_NOTE}{" "}
                  <Link className="underline" href={view.doses[current.key].calculatorHref}>Vial calculator</Link>
                </p>
              </>}
              {!recorded && current.stockNote && <Link data-testid="today-stock" className="block lo" href="/app/supplies">{current.stockNote}</Link>}
            </div>
          </section>
        ) : (
          <section className="ob-r gr" data-testid="today-quiet">
            <div className="kk"><span>{paused ? paused.name : "Today"}</span></div>
            <h2>{paused ? "Paused" : view.nothingDue?.title ?? "All done for today"}</h2>
            {view.nothingDue && !paused && <p className="ob-u">{view.nothingDue.body}</p>}
          </section>
        )}
        <section className={cn("ob", !current && "off")} aria-label="Schedule">
          <div className="ob-m">
            <i ref={disc} className="ob-disc" />
            <div className="ob-w" style={{ "--today-rotation": -arc.center + "deg" } as CSSProperties}>
              <i className="ob-tk" />
              {arc.marks.map(({ item, angle, compact }) => {
                const [state, description] = doseStatus(item, nowMs);
                const on = item === current;
                return (
                  <button type="button" key={item.key}
                    className={cn("ob-n", "x" + state, on && "on", compact && "cl")}
                    aria-label={[item.peptideName, description, shortDate(item.localDate) + " " + clock12(item.localTime)].join(", ")}
                    style={{ "--g": angle + "deg" } as CSSProperties}
                    aria-pressed={on}
                    disabled={item.kind === "next" || disabled(item.key)}
                    onClick={() => on ? onOpen(item.key) : onSelect(item)}>
                    <span className="ob-b" aria-hidden>
                      {state === "L" ? <Check/> : state === "S" ? "–" : !compact && tick(item.localTime)}
                      {state === "D" && on && <u className="pl" />}
                    </span>
                  </button>
                );
              })}
              {arc.labels.map(({ items: group, angle, near, middle, lift, shift, width }) => {
                const first = group[0];
                const last = group[group.length - 1];
                const due = group.filter((item) => doseStatus(item, nowMs)[0] === "D").length;
                const [state, description] = doseStatus(first, nowMs);
                const text = first.kind === "open" ? shortDate(first.localDate) :
                  group.length === 1 ? description : due ? due + " due" : group.length + " items";
                return (
                  <span key={first.key} className={cn("ob-n lb", "x" + (due ? "D" : state), near && "nr", middle && "mid")}
                    aria-hidden style={{ "--g": angle + "deg" } as CSSProperties}>
                    <span className="ob-t" style={{ maxWidth: width, marginLeft: shift, marginBottom: lift }}>
                      <b>{tick(first.localTime)}{first.localTime !== last.localTime && " · " + tick(last.localTime)}</b>
                      <small>{text}</small>
                    </span>
                  </span>
                );
              })}
            </div>
          </div>
          {actionable && <i className="ob-ray" />}
          {actionable ? <>
            <button type="button" className="ob-hub" disabled={blocked} title={online ? undefined : OFFLINE_REASON}
              onClick={() => onLog(current)} aria-label={`Log ${current.peptideName}`} aria-description={online ? undefined : OFFLINE_REASON}>
              {online ? <Check className="i" aria-hidden /> : <WifiOff data-testid="offline-glyph" className="i" aria-hidden />}Log
            </button>
            <button type="button" className="ob-sd r" disabled={blocked} onClick={() => onSkip(current)}>Skip</button>
          </> : recorded && onUndo ?
            <button type="button" className="ob-hub un" disabled={blocked} onClick={onUndo}
              aria-label={"Undo " + current.peptideName} title={online ? undefined : OFFLINE_REASON}>
              <Undo2 className="i" aria-hidden/>Undo
            </button> : !current && paused ?
            <button type="button" className="ob-hub" disabled={!online || resuming} onClick={resume}><Play className="i" aria-hidden />Resume</button> :
            <div className="ob-hub" aria-hidden>{(!current || current.state === "taken") && <Check className="i" />}{current?.state === "skipped" && "–"}</div>}
          {current && dayReview ?
            <button type="button" className="ob-sd l" onClick={() => onReview(current.localDate)}>Skip day…</button> :
            open.length > 0 && current?.kind !== "open" &&
            <button type="button" className="ob-sd l" onClick={() => onSelect(open[open.length - 1])}>Open</button>}
        </section>
      </>}
    </div>
  );
}
