"use client";

import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { openNextAction, setTrackingAction } from "@/app/(private)/app/supplies/actions";
import { lowCounter, useNavCount } from "@/components/alpha/shell/nav-counts";
import Link from "@/components/alpha/link";
import { Button } from "@/components/alpha/button";
import { NEVER_ADDS, SUPPLIES_INTRO, TRACKING_OFF, VIALS_FOOTNOTE } from "@/lib/supplies/rules";
import type { SuppliesView, UnopenedGroup } from "@/lib/supplies/view";
import { cn } from "@/lib/utils";
import { SUPPLIES_MAIN, SuppliesHeader, TrackingNote, TrackingOff, useSheetAction } from "./supplies-shared";
import { AddVialSheet, UnopenedSheet, VialSheet } from "./vial-sheets";
import type { SupplyForecast } from "@/lib/supplies/forecast";
import { shortDate } from "@/lib/alpha/format";
import { AddSpare } from "./add-spare";
import "./supply-warnings.css";
import { vialName } from "@/lib/supplies/name";

/** The strip selects a vial without mutating it. Details, corrections and history
 * stay in the existing sheet, including the confirmation before finishing. */
export function VialsScreen({ view, initialVial, initialShortage, forecast, coverage, leadDays }: {
  view: SuppliesView; initialVial: string | null; initialShortage: string | null; forecast: SupplyForecast; coverage: string | null; leadDays: number;
}) {
  const tracking = useSheetAction(setTrackingAction);
  const swap = useSheetAction(openNextAction);
  const [selectedId, select] = useState(initialVial);
  const [finish, setFinish] = useState(false);
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [group, setGroup] = useState<UnopenedGroup | null>(null);
  const all = [...view.inUse, ...view.unopened.flatMap((g) => g.vials), ...view.finished];
  const selected = all.find((v) => v.id === selectedId) ?? all[0];
  const shortages = forecast.rows.filter(r => r.firstUncovered && r.additionalVials)
    .sort((a,b) => a.firstUncovered!.localeCompare(b.firstUncovered!));
  const [attention, setAttention] = useState(initialShortage);
  const keyOf = (r: SupplyForecast["rows"][number]) => r.peptideId + ":" + r.strengthMg;
  const focus = shortages.find(r => keyOf(r) === attention);
  const low = view.inUse.flatMap(v => {
    if (!v.mixtureId || !(v.tag === "Low" || v.tag === "Empty")) return [];
    const spare = view.unopened.find(g => g.peptideId === v.peptideId && g.strengthMg === v.strengthMg);
    return spare ? [{ current: v, group: spare }] : [];
  });
  const next = low.find(x => x.current.id === selected?.id)?.group.vials[0];
  const selectedVial = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = selectedVial.current;
    const strip = button?.parentElement;
    if (!button || !strip) return;
    const bounds = button.getBoundingClientRect();
    const rail = strip.getBoundingClientRect();
    // Reveal a vial opened from Library or the group picker without moving the page.
    if (bounds.left < rail.left) strip.scrollLeft -= rail.left - bounds.left;
    else if (bounds.right > rail.right) strip.scrollLeft += bounds.right - rail.right;
  }, [selected?.id]);
  const open = view.tracking ? (all.find((v) => v.id === openId) ?? null) : null;
  function openDetails(id: string, askFinish = false) {
    select(id);
    setFinish(askFinish);
    setOpenId(id);
  }
  useNavCount("supplies", view.tracking ? lowCounter(view.lowCount) : null);

  const toggle = (next: boolean) => tracking.run({ enabled: next });
  const unopenedCount = view.unopened.reduce((sum, g) => sum + g.vials.length, 0);

  return (
    <main className={SUPPLIES_MAIN}>
      <SuppliesHeader
        current="vials"
        tracking={view.tracking}
        pending={tracking.pending}
        onToggle={toggle}
      />
      {!view.tracking ? (
        <TrackingOff
          title="Vial tracking is off"
          body={TRACKING_OFF}
          pending={tracking.pending}
          onTurnOn={() => toggle(true)}
          testId="supplies-off"
        />
      ) : (
        <>
          {shortages.map(r => (
            <button type="button" className="wn" key={keyOf(r)} aria-expanded={attention === keyOf(r)}
              data-testid="supply-shortage" onClick={() => {
                setAttention(attention === keyOf(r) ? null : keyOf(r));
                const vial = all.find(v => v.open && v.peptideId === r.peptideId && v.strengthMg === r.strengthMg);
                if (vial) select(vial.id);
              }}>
              <span className="nm"><b>{r.name} · {r.additionalVials} more {r.additionalVials === 1 ? "vial" : "vials"}</b>
                <small>{r.strengthMg} mg · Runs short {shortDate(r.firstUncovered!)}</small></span><ChevronRight aria-hidden />
            </button>
          ))}
          {focus && <AddSpare row={focus} onAdded={() => setAttention(null)} />}
          {!shortages.length && low.map(({ current, group }) => (
            <button type="button" className="wn q" key={current.id} onClick={() => select(current.id)}>
              <span className="nm"><b>{current.peptideName} · open the next vial</b>
                <small>{group.vials.length} unopened on hand</small></span><ChevronRight aria-hidden />
            </button>
          ))}
          {coverage && !view.lowCount && <p className="zld" data-testid="supply-coverage">{coverage}</p>}
          {selected ? (
            <>
              <div className="zv" role="group" aria-label="Vials">
                {all.map((v) => (
                  <button
                    type="button"
                    key={v.id}
                    ref={v.id === selected.id ? selectedVial : null}
                    className={cn("zvl", v.tag && "lo", (!v.open || (!v.units && !v.tag)) && "fn")}
                    aria-pressed={selected.id === v.id}
                    aria-label={v.peptideName + ", " + vialName(v.label) + ", " + v.state}
                    onClick={() => select(v.id)}
                  >
                    <i aria-hidden>
                      <u style={{ "--p": v.open && v.units ? v.percent / 100 : 0 } as React.CSSProperties} />
                    </i>
                    <span>{v.peptideName}</span>
                  </button>
                ))}
              </div>
              <section aria-live="polite" className={cn("zc mt-3", selected.tag && "xM")} data-testid="selected-vial">
                <button
                  type="button"
                  className="block w-full text-left"
                  data-testid={selected.open && (selected.mixtureId || selected.history.length) ? "vial-card" : undefined}
                  data-tag={selected.tag ?? undefined}
                  data-tone={selected.tone}
                  data-open={selected.open}
                  onClick={() => openDetails(selected.id)}
                >
                  <span className="kk justify-between">
                    <span data-testid={selected.tag ? "vial-tag" : undefined}>{selected.tag ?? selected.state}</span>
                    <span>{vialName(selected.label)}</span>
                  </span>
                  <span className="zq2 mt-3">
                    <strong className="reading" data-testid="vial-units" style={{ "--digits": selected.units?.left.length } as React.CSSProperties}>
                      {selected.units?.left ?? "–"}
                      {selected.units ? <small>/{selected.units.total}</small> : null}
                    </strong>
                    <span className="vial-name">
                      <b>{selected.peptideName}</b>
                      {selected.strengthMg} mg
                    </span>
                  </span>
                  <span className="zax gap-2">
                    {selected.units ? <span>Estimated units left</span> : null}
                    <span data-testid="vial-left">{selected.left}</span>
                  </span>
                  <small className="zld block" data-slot="meta">
                    {selected.meta}
                  </small>
                  {selected.forecast ? (
                    <small className="zld block" data-testid="vial-forecast">
                      {selected.forecast}
                    </small>
                  ) : null}
                </button>
                {next && selected.mixtureId && (
                  <button className="zx" type="button" disabled={swap.pending}
                    onClick={() => swap.run({ id: selected.id, next: next.id, mixture: selected.mixtureId!, remaining: selected.remainingMg },
                      () => select(next.id))}>
                    {swap.pending ? "Opening…" : "Open next vial"}
                  </button>
                )}
                <div className="zab">
                  <button type="button" className="zx q" onClick={() => openDetails(selected.id, selected.open)}>
                    {selected.open ? "Finish" : "Reopen"}
                  </button>
                  {selected.units ? (
                    <Link className="zx q" href={"/app/calculator?mixture=" + selected.mixtureId}>
                      Mixture
                    </Link>
                  ) : (
                    <button type="button" className="zx q" onClick={() => openDetails(selected.id)}>
                      Details
                    </button>
                  )}
                </div>
              </section>
            </>
          ) : (
            <p className="zem" data-testid="supplies-empty">
              <b>No vials yet</b>
            </p>
          )}
          <Button className="zx" data-testid="supplies-add" onClick={() => setAdding(true)}>
            Add vial
          </Button>
          {view.unopened.length ? (
            <section aria-labelledby="vials-unopened">
              <h2 id="vials-unopened" className="kk zg">
                Unopened · {unopenedCount}
              </h2>
              <div className="zl">
                {view.unopened.map((g) => (
                  <button
                    key={g.key}
                    type="button"
                    className="zr"
                    onClick={() => (g.vials.length === 1 ? openDetails(g.vials[0].id) : setGroup(g))}
                    data-testid="unopened-row"
                  >
                    <span className="nm">
                      <b>{g.title}</b>
                    </span>
                    <span className="v">× {g.vials.length}</span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
          {view.finished.length ? (
            <section aria-labelledby="vials-finished">
              <h2 id="vials-finished" className="kk zg">
                Finished · {view.finished.length}
              </h2>
              <div className="zl">
                {view.finished.map((v) => (
                  <button key={v.id} type="button" className="zr" onClick={() => openDetails(v.id)} data-testid="finished-row">
                    <span className="nm">
                      <b>{v.title}</b>
                      <small>{v.meta}</small>
                    </span>
                    <ChevronRight size={18} aria-hidden />
                  </button>
                ))}
              </div>
            </section>
          ) : null}
          {view.hasVials ? <p className="zfn">{VIALS_FOOTNOTE}</p> : null}
        </>
      )}
      {tracking.error ? (
        <p role="alert" className="zer">
          {tracking.error}
        </p>
      ) : null}
      <div className="zl mt-4">
        <Link href="/app/supplies/alerts" className="zr">
          <span className="nm"><b>Supply alerts</b></span>
          <span className="v">{leadDays} {leadDays === 1 ? "day" : "days"} ahead</span><ChevronRight aria-hidden />
        </Link>
      </div>
      <TrackingNote note={[SUPPLIES_INTRO, NEVER_ADDS].join(" ")} />
      <AddVialSheet open={adding} view={view} onAdded={select} onClose={() => setAdding(false)} />
      <UnopenedSheet
        group={group}
        onClose={() => setGroup(null)}
        onPick={(id) => {
          setGroup(null);
          openDetails(id);
        }}
      />
      <VialSheet finish={finish} vial={open} view={view} onClose={() => setOpenId(null)} />
    </main>
  );
}
