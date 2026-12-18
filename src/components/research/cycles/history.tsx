"use client";

import { ChevronRight } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { skipDoseAction, undoDoseAction } from "@/app/(private)/app/today/actions";
import Link from "@/components/alpha/link";
import { isOnline, useOnline } from "@/components/alpha/online";
import { useAlphaToast } from "@/components/alpha/toast";
import { SAVE_FAILED_MESSAGE } from "@/lib/app/save";
import { MARK_LABELS } from "@/lib/cycles/marks";
import type { HistoryItem } from "@/lib/cycles/screens";
import { skippedToast, UNDO_FAILED, undoneToast } from "@/lib/doses/rules";

const marks = { taken: "L", skipped: "S", due: "D", missed: "M" } as const;
const filters = { all: "All", taken: "Logged", missed: "Open", skipped: "Skipped" } as const;
type Filter = keyof typeof filters;
type HistoryProps = { items: HistoryItem[]; history: string; heldDays: number };

function byDate(items: HistoryItem[], filter: Filter = "all") {
  const groups = new Map<string, HistoryItem[]>();
  for (const item of items) {
    if (filter !== "all" && item.state !== filter) continue;
    const group = groups.get(item.localDate);
    if (group) group.push(item);
    else groups.set(item.localDate, [item]);
  }
  return [...groups.entries()].sort(([a], [b]) => b.localeCompare(a));
}

function Dots({ items }: { items: HistoryItem[] }) {
  return <span className="dg" aria-hidden>{items.map((item) => <i key={item.key} className={`g x${marks[item.state]}`} />)}</span>;
}

function Gap({ days }: { days: number }) {
  return days > 0 ? <p className="zgp">Paused · {days} {days === 1 ? "day" : "days"} · nothing missed</p> : null;
}

export function CycleTabs({ items, heldDays, history, children }: HistoryProps & { children: ReactNode }) {
  const [active, setActive] = useState("Plan");
  const [expanded, expand] = useState("");
  return (
    <>
      <div className="tabs" role="tablist" aria-label="Cycle">
        {["Plan", "History"].map((label) => (
          <button role="tab" key={label} id={`tab-${label}`} aria-selected={active === label}
            tabIndex={active === label ? 0 : -1} aria-controls="cycle-panel" onClick={() => setActive(label)}
            onKeyDown={(event) => {
              if (!["ArrowRight", "ArrowLeft"].includes(event.key)) return;
              event.preventDefault();
              const next = label === "Plan" ? "History" : "Plan";
              setActive(next);
              document.getElementById(`tab-${next}`)?.focus();
            }}>
            {label}
          </button>
        ))}
      </div>
      <div id="cycle-panel" role="tabpanel" aria-labelledby={`tab-${active}`}>
        {active === "Plan" ? children : (
          <div className="hist">
            <Gap days={heldDays} />
            {!items.length && <p className="zem"><b>No records yet</b></p>}
            {byDate(items).map(([date, group]) => {
              const open = group.filter((item) => item.state === "missed").length;
              const logged = group.filter((item) => item.state === "taken").length;
              return (
                <div key={date}>
                  <button className="hb" aria-expanded={expanded === date} onClick={() => expand(expanded === date ? "" : date)}>
                    <time>{group[0].date}</time><Dots items={group} />
                    <em className={open ? "m" : ""}>{open ? `${open} open` : `${logged}/${group.length} logged`}</em>
                  </button>
                  {expanded === date && (
                    <div className="hn">
                      {group.map((item) => (
                        <Link key={item.key} href={`${history}?record=${encodeURIComponent(item.key)}`}>
                          <p>
                            <i className={`g x${marks[item.state]}`} /><b>{item.peptide}</b>
                            <span className={item.state === "missed" ? "m" : ""}>{MARK_LABELS[marks[item.state]]}</span>
                          </p>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}

export function CycleHistory({ items, history, heldDays }: HistoryProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const groups = byDate(items, filter);
  return (
    <>
      <div className="zq f mt-3.5" role="group" aria-label="History filter">
        {(Object.keys(filters) as Filter[]).map((key) => (
          <button key={key} aria-pressed={key === filter} onClick={() => setFilter(key)}>{filters[key]}</button>
        ))}
      </div>
      {filter === "all" && <Gap days={heldDays} />}
      {!groups.length && <div className="zem"><b>{items.length ? "Nothing here" : "No records yet"}</b></div>}
      {groups.map(([day, group]) => (
        <section className="zdy" key={day}>
          <header><b>{group[0].date}</b><Dots items={group} /></header>
          {group.map((item) => {
            const mark = marks[item.state];
            return (
              <Link className="zr" href={`${history}?record=${encodeURIComponent(item.key)}`} key={item.key}
                data-testid="history-row" data-state={item.state}>
                <i className={`g x${mark}`} />
                <span className="nm"><b>{item.peptide}</b></span>
                <span className={mark === "M" ? "v m" : "v"}>{MARK_LABELS[mark]}</span><ChevronRight aria-hidden />
              </Link>
            );
          })}
        </section>
      ))}
    </>
  );
}

type SkipDetails = { seenScheduledAt: string; seenDoseMg: string };

function SkipRecord({ item, skip }: { item: HistoryItem; skip: SkipDetails }) {
  const request = useRef<string | null>(null);
  const [pending, start] = useTransition();
  const online = useOnline();
  const toast = useAlphaToast();
  async function undo(entryId: string) {
    if (!isOnline()) return;
    try {
      const result = await undoDoseAction({ requestKey: crypto.randomUUID(), entryId });
      if (result.outcome === "undone") toast.success({ message: undoneToast(item.peptide) });
      else toast.error({ message: result.error ?? UNDO_FAILED });
    } catch (error) {
      unstable_rethrow(error);
      toast.error({ message: UNDO_FAILED });
    }
  }
  function submit() {
    if (pending || !isOnline()) return;
    start(async () => {
      request.current ??= crypto.randomUUID();
      try {
        const result = await skipDoseAction({ requestKey: request.current, key: item.key, ...skip });
        const entryId = result.skipId;
        if (result.outcome === "skipped" && entryId) {
          toast.success({ message: skippedToast(item.peptide, item.scheduledTime), action: { label: "Undo", onAction: () => undo(entryId) } });
        } else if (result.toast || result.error) {
          toast.error({ message: result.toast ?? result.error ?? SAVE_FAILED_MESSAGE });
        }
      } catch (error) {
        unstable_rethrow(error);
        toast.error({ message: SAVE_FAILED_MESSAGE });
      }
    });
  }
  return <button className="zx q" disabled={!online || pending} onClick={submit}>Skip</button>;
}

export function HistoryRecord({ item, skip }: { item: HistoryItem; skip?: SkipDetails }) {
  const mark = marks[item.state];
  return (
    <>
      <section className={`zrc x${mark}`}>
        <div className="kk"><span>{MARK_LABELS[mark]}</span><time>{item.date}</time></div>
        <h1>{item.peptide}</h1>
      </section>
      <div className="z2">
        <div><small>Scheduled</small><b>{item.scheduledTime}</b></div>
        <div><small>Actual</small><b>{mark === "L" ? item.time : "–"}</b></div>
      </div>
      <div className="zl">
        <div className="zr"><span className="nm"><b>Amount</b>{item.planned && <small>Planned {item.planned}</small>}</span><span className="v">{item.amount}</span></div>
        {item.site && <div className="zr"><span className="nm"><b>Site</b></span><span className="v">{item.site}</span></div>}
        {item.note && <div className="zr"><span className="nm"><b>Notes</b><small className="whitespace-pre-wrap">{item.note}</small></span></div>}
      </div>
      {item.logHref && (
        <div className={skip ? "zab" : undefined}>
          {skip && <SkipRecord key={item.key} item={item} skip={skip} />}
          <Link className="zx" href={item.logHref}>Log</Link>
        </div>
      )}
    </>
  );
}
