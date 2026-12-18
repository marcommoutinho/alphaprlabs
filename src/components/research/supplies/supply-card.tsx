"use client";

import { unstable_rethrow } from "next/navigation";
import { useId, useState, useTransition, type CSSProperties } from "react";
import { setTrackingAction } from "@/app/(private)/app/supplies/actions";
import Link from "@/components/alpha/link";
import { OFFLINE_REASON, useOnline } from "@/components/alpha/online";
import { Sheet, SheetClose, SheetContent } from "@/components/alpha/sheet";
import { useAlphaToast } from "@/components/alpha/toast";
import { shortDate } from "@/lib/alpha/format";
import { SAVE_FAILED_MESSAGE } from "@/lib/app/save";
import type { SupplyForecast, SupplyRow } from "@/lib/supplies/forecast";
import { AddSpare } from "./add-spare";
import "./supply-card.css";

const vials = (n: number) => `${n} ${n === 1 ? "vial" : "vials"}`;
const monthDay = (date: string | null) => date ? shortDate(date).slice(5) : "";
const invalid = (row: SupplyRow) => row.issues.includes("invalid-plan");
// The whole plan and the remaining stock projection can fail independently.
// Neither missing information nor an oversized entry means "covered".
const uncounted = (row: SupplyRow) => invalid(row) || row.requiredVials == null || row.issues.includes("exceeds-vial");

export function onHand(row: SupplyRow) {
  return (row.unopened ?? 0) + (row.openMg != null && Number(row.openMg) > 0 ? 1 : 0);
}

type CardProps = {
  forecast: SupplyForecast;
  onPlan?: (peptideId: string) => void;
  editHref?: string;
};

function TrackVials({ onSaved }: { onSaved?: () => void }) {
  const online = useOnline();
  const [pending, start] = useTransition();
  const toast = useAlphaToast();
  return (
    <button className="zx q" disabled={pending || !online} title={online ? undefined : OFFLINE_REASON}
      onClick={() => start(async () => {
        try {
          const result = await setTrackingAction({ enabled: true });
          if (result.saved) onSaved?.();
          else toast.error({ message: result.toast ?? SAVE_FAILED_MESSAGE });
        } catch (error) {
          unstable_rethrow(error);
          toast.error({ message: SAVE_FAILED_MESSAGE });
        }
      })}>
      {onSaved ? "Track vials" : "Track my vials"}
    </button>
  );
}

function Breakdown({ row, tracking, close, draft, editHref }: {
  row: SupplyRow;
  tracking: boolean;
  close: () => void;
  draft: boolean;
  editHref?: string;
}) {
  const more = row.additionalVials ?? 0;
  return (
    <SheetContent size="auto" title={row.name} context={row.strengthMg && `${row.strengthMg} mg vials`}>
      <div className="signal-cycles supply-breakdown px-2">
        <div className="z2">
          <div><small>Plan calls for</small><b>{row.requiredVials == null ? "—" : vials(row.requiredVials)}</b></div>
          <div><small>{more ? "More needed" : "On hand"}</small>
            <b className={more ? "x" : undefined}>{!tracking ? "Not tracked" : more ? vials(more) : vials(onHand(row))}</b>
          </div>
        </div>
        <ul className="rv">
          <li><b>Planned total</b><em>{row.plannedMg} mg · {row.entries} {row.entries === 1 ? "entry" : "entries"}</em></li>
          {row.firstDate && row.lastDate && <li><b>{shortDate(row.firstDate)} → {shortDate(row.lastDate)}</b></li>}
          {tracking && (
            <>
              <li><b>Open vial</b><em>{Number(row.openMg) > 0 ? `${row.openMg} mg left` : "None"}</em></li>
              <li><b>Unopened</b><em>{row.unopened ?? "—"}</em></li>
              {row.firstUncovered ? (
                <li><b>First entry not covered</b><em className="x">{shortDate(row.firstUncovered)}</em></li>
              ) : !uncounted(row) && row.lastDate && row.additionalVials === 0 && (
                <li><b>Covered to</b><em>{shortDate(row.lastDate)}</em></li>
              )}
            </>
          )}
        </ul>
        <div className="zab">
          <SheetClose className="zx q">Close</SheetClose>
          {uncounted(row) && editHref ? <Link className="zx" href={editHref}>Add strength</Link>
            : !tracking ? <TrackVials onSaved={close} /> : more > 0 ? <AddSpare row={row} compact onAdded={close} />
            : draft ? <a className="zx" target="_blank" rel="noopener noreferrer" href="/app/supplies">Update stock</a>
            : <Link className="zx" href="/app/supplies">Update stock</Link>}
        </div>
      </div>
    </SheetContent>
  );
}

function Coverage({ row, tracking, show }: { row: SupplyRow; tracking: boolean; show: () => void }) {
  const unknown = uncounted(row);
  const short = (row.additionalVials ?? 0) > 0;
  const ratio = row.remainingEntries && row.coveredEntries != null ? row.coveredEntries / row.remainingEntries : 0;
  const detail = invalid(row) ? "Finish its schedule" : row.issues.includes("exceeds-vial") ? "One entry is more than a whole vial" :
    unknown ? "Vial strength missing" : !tracking ? `${vials(row.requiredVials!)} needed` :
    short && row.firstUncovered ? `${row.additionalVials} more needed, first short ${shortDate(row.firstUncovered)}` : "Covered";
  return (
    <button className="vl" aria-label={`${row.name}, ${detail}`} onClick={show}>
      <b>{row.name}</b>
      {unknown || !tracking ? <span className="cv unk" /> : (
        <span className="cv" style={{ "--p": ratio } as CSSProperties}><i />{short && <u />}</span>
      )}
      <em className={short || unknown ? "x" : undefined}>
        {unknown ? "—" : tracking ? `${onHand(row)}/${row.requiredVials}` : row.requiredVials}
      </em>
    </button>
  );
}

/** One forecast for the current builder draft and the saved cycle. */
export function SupplyCard({ forecast, onPlan, editHref }: CardProps) {
  const { rows, tracking, firstDate, lastDate } = forecast;
  const [expanded, setExpanded] = useState(false);
  const [selected, select] = useState<string>();
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!rows.some(row => !invalid(row) && row.entries > 0)) return null;

  const selectedRow = rows.find(row => row.peptideId === selected);
  const missing = rows.filter(uncounted);
  const incomplete = missing.find(invalid);
  const counted = rows.length - missing.length;
  const known = rows.filter(row => !uncounted(row));
  const needed = known.reduce((n, row) => n + (row.requiredVials ?? 0), 0);
  const available = known.reduce((n, row) => n + Math.max(0, (row.requiredVials ?? 0) - (row.additionalVials ?? 0)), 0);
  const additional = rows.reduce((n, row) => n + (row.additionalVials ?? 0), 0);
  const shortages = rows.filter(row => row.firstUncovered && row.additionalVials)
    .sort((a, b) => a.firstUncovered!.localeCompare(b.firstUncovered!));
  const first = shortages[0];
  const task = first ? undefined : incomplete ?? missing[0];
  const label = task && (invalid(task) ? `Finish ${task.name}` : `Add ${task.name} vial strength`);
  const count = `${counted} of ${rows.length}`;
  const names = missing.map(row => row.name).join(", ");
  const dateRange = <time>{monthDay(firstDate)} → {monthDay(lastDate)}</time>;
  const action = task && (onPlan ?
    <button className="zx q" onClick={() => onPlan(task.peptideId)}>{label}</button> :
    editHref && <Link href={editHref} className="zx q">{label}</Link>);

  return (
    <section className={`zc vp supply-card${first ? " sh" : ""}`} aria-label="Vials for this cycle" data-testid="supply-card">
      <div className="kk"><span>Vials</span>{dateRange}</div>
      <div className={first ? "ans x" : "ans"} aria-live="polite" aria-atomic>
        {incomplete && !first ? (
          <><strong>{count} counted</strong><p>{incomplete.name} needs its amount and days</p></>
        ) : !tracking ? (
          <><strong>{needed}<small>{needed === 1 ? "vial" : "vials"}</small></strong><p>needed for this cycle</p></>
        ) : first ? (
          <>
            <strong>{additional} more<small>{additional === 1 ? "vial" : "vials"}</small></strong>
            <p>{shortages.length === 1 ? first.name : `${shortages.length} peptides`} · runs short <time>{shortDate(first.firstUncovered!)}</time></p>
          </>
        ) : missing.length ? (
          <><strong>{count} covered</strong><p>{names} can’t be counted yet</p></>
        ) : (
          <><strong>Covered</strong>{lastDate && <p>by your own vials to <time>{shortDate(lastDate)}</time></p>}</>
        )}
      </div>
      {(!incomplete || first) && (missing.length > 0 || !tracking) && (
        <p className="meta">{[missing.length ? `${count} peptides counted` : "", !tracking ? "Your own vials aren't tracked" : ""].filter(Boolean).join(" · ")}</p>
      )}
      {first ? <AddSpare row={first} /> : incomplete || tracking ? action : <TrackVials />}
      {(!incomplete || first) && (
        <>
          <button className="zlk" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Hide peptides" : <>
              {counted === 1 ? "1 peptide" : `All ${counted} peptides`} · {tracking ? `${available} of ${needed} vials` : vials(needed)}
            </>}
          </button>
          <div id={id} hidden={!expanded}>
            <div className="vhd"><span>Peptide</span><span><i>{monthDay(firstDate)}</i><i>{monthDay(lastDate)}</i></span><span>{tracking ? "Have/need" : "Need"}</span></div>
            <div className="vls">
              {rows.map(row => <Coverage key={row.peptideId} row={row} tracking={tracking} show={() => {
                if (uncounted(row) && onPlan) return onPlan(row.peptideId);
                select(row.peptideId);
                setOpen(true);
              }} />)}
            </div>
          </div>
        </>
      )}
      <Sheet open={open && !!selectedRow} onOpenChange={setOpen}>
        {selectedRow && <Breakdown row={selectedRow} tracking={tracking} close={() => setOpen(false)}
          draft={!!onPlan} editHref={editHref} />}
      </Sheet>
    </section>
  );
}
