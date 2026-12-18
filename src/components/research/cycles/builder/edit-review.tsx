"use client";

import { useRef } from "react";
import { Sheet, SheetContent } from "@/components/alpha/sheet";
import { shortDate } from "@/lib/alpha/format";
import type { EditChange } from "@/lib/cycles/edit-summary";

export function EditReview({ changes, nameOf, effective, save, leave, discard, keep, close, pending, cycleName }: {
  changes: EditChange[];
  nameOf: (id: string) => string;
  effective?: string;
  save: React.ReactNode;
  leave: () => void;
  discard: boolean;
  keep: () => void;
  close: () => void;
  pending: boolean;
  cycleName: string;
}) {
  const review = useRef<HTMLDivElement>(null);
  const count = `${changes.length} unsaved ${changes.length === 1 ? "change" : "changes"}`;
  const date = effective && <time dateTime={effective}>from {shortDate(effective)}</time>;
  return (
    <>
      {changes.length > 0 && (
        <div className="edit-changes" ref={review} tabIndex={-1} data-testid="edit-review">
          <div className="kk"><span>{count}</span>{date}</div>
          <table aria-label={count}>
            <tbody>
              {changes.map(({ peptideId, label, before, after }, i) => (
                <tr key={i}>
                  <th scope="row">{peptideId ? <>{nameOf(peptideId)}<small>{label}</small></> : label}</th>
                  <td>{before || "—"} → {after || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="edit-save">
        <div role="status">
          {changes.length > 0 && <button onClick={() => {
            review.current?.focus({ preventScroll: true });
            review.current?.scrollIntoView({ block: "start" });
          }}>{count}{date && <> · {date}</>}</button>}
        </div>
        <div className="zab">
          <button className="zx q" onClick={leave}>Cancel</button>
          {save}
        </div>
      </div>
      <Sheet open={discard} onOpenChange={open => { if (!open) keep(); }}>
        <SheetContent size="auto" title={`Discard ${count}?`}>
          <div className="signal-cycles">
            <p className="sub">{cycleName} stays as it was saved.</p>
            <div className="btns">
              <button className="b2" onClick={keep}>Keep editing</button>
              <button className="b1 dz" disabled={pending} onClick={close}>Discard changes</button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
