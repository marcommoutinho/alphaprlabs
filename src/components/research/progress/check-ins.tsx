import { useId, useState } from "react";
import { MARK_LABELS } from "@/lib/cycles/marks";
import { comparisonRows, differences, type DoseComparison } from "@/lib/progress/comparisons";
import type { CheckInRow } from "@/lib/progress/screen";

function Comparison({ row }: { row: CheckInRow }) {
  const { individual, matching } = comparisonRows(row.comparisons);
  return (
    <table className="cmp" aria-label={row.date}>
      <thead>
        <tr>
          <th scope="col">Peptide</th>
          <th scope="col">Plan</th>
          <th scope="col">Recorded</th>
        </tr>
      </thead>
      <tbody>
        {individual.map((dose) => (
          <tr key={dose.key} className={dose.asPlanned ? undefined : "x"}>
            <td>
              {dose.name}
              {dose.note && <small>{dose.note}</small>}
            </td>
            <td><span>{dose.plan}</span></td>
            <td><span>{dose.recorded ?? MARK_LABELS[dose.mark]}</span></td>
          </tr>
        ))}
        {Array.from(matching, ([plan, names]) => (
          <tr key={plan}>
            <td>
              <span>{names.length} logged as planned</span>
              <small>{names.join(" · ")}</small>
            </td>
            <td><span>{plan}</span></td>
            <td><span>{plan}</span></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Exceptions({ doses }: { doses: DoseComparison[] }) {
  const summary = differences(doses);
  if (!summary) return null;
  const count = doses.filter((dose) => dose.recorded && !dose.asPlanned).length;
  return (
    <span className="x">
      {count > 0 && <span className="sr-only">{count === 1 ? "1 differs" : `${count} differ`} · </span>}
      {summary}
    </span>
  );
}

/** Only one comparison opens at a time. The edit action stays separate from disclosure. */
export function CheckIns({ rows, commonPlan, onEdit }: { rows: CheckInRow[]; commonPlan: string | null; onEdit: () => void }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const id = useId();
  return (
    <>
      {commonPlan && rows.some((row) => row.comparisons.length) && (
        <p className="zld">Plan {commonPlan} each · only differences are listed</p>
      )}
      <ol aria-label="Check-ins in this range">
        {rows.map((row) => {
          const open = expanded === row.day;
          const panel = `${id}-${row.day}`;
          const details = [row.effects, row.measure].filter(Boolean).join(" · ");
          const expandable = row.comparisons.length > 0 || row.context || row.note || details || row.today;
          const summary = (
            <span className="r">
              <b><time dateTime={row.day}>{row.date}</time></b>
              {row.comparisons.length > 0 && (
                <span className="dg" aria-hidden>
                  {row.comparisons.map((dose) => <i key={dose.key} className={`g x${dose.mark}`} />)}
                </span>
              )}
              <span className="f" data-slot="feeling">{row.feelingText}</span>
            </span>
          );
          return (
            <li key={row.day} className="ck" data-testid="progress-row" data-day={row.day}>
              {expandable ? (
                <>
                  <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setExpanded(open ? null : row.day)}>
                    {summary}
                    <Exceptions doses={row.comparisons} />
                  </button>
                  <div id={panel} hidden={!open}>
                    {open && row.comparisons.length > 0 && <Comparison row={row} />}
                    {row.context && <p data-slot="beside">{row.context}</p>}
                    {row.note && <p>{row.note}</p>}
                    {details && <p>{details}</p>}
                    {row.today && <button type="button" className="zp mt-2" onClick={onEdit}>{"Edit today's check-in"}</button>}
                  </div>
                </>
              ) : summary}
            </li>
          );
        })}
      </ol>
    </>
  );
}
