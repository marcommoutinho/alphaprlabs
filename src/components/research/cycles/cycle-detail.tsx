import Link from "@/components/alpha/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { CSSProperties } from "react";
import { shortDate } from "@/lib/alpha/format";
import { CYCLE_FROM_TEMPLATE_NOTE } from "@/lib/auth/terms";
import type { CycleScreen, PlanView } from "@/lib/cycles/screens";
import { CycleActions, CycleDial } from "./cycle-dial";
import { CycleTabs } from "./history";

export function CycleDetail({ screen }: { screen: CycleScreen }) {
  const { id, version, status, name, now, ticks, dial, tiles, logged, plans } = screen;
  const saved = plans.filter((plan) => plan.mix).length;
  const stopped = status === "Paused" || status === "Ended";
  const counts = [
    ["L", "Logged", logged],
    ["S", "Skipped", tiles.skipped.count],
    ["M", "Open", tiles.missed.count],
    ["R", "Left", dial.remaining],
  ] as const;
  const history = `/app/cycles/${id}/history`;

  return (
    <main className="signal-cycles pb-[calc(var(--navh)+72px)]">
      <div className="zbx">
        <nav className="zb" aria-label="Cycle">
          <Link className="bk" href="/app/cycles"><ChevronLeft aria-hidden />Cycles</Link>
          <i className="sp" />
          {!stopped && <Link className="zp" href={`/app/cycles/${id}/edit`} aria-label="Edit future plan">Edit</Link>}
        </nav>
      </div>
      <header className="ch1">
        <div>
          <h1>{name}</h1>
          <p data-testid="cycle-subtitle">{shortDate(dial.start)} → {shortDate(dial.end)}</p>
        </div>
        <span className={`stt s${status[0]}`} data-testid="cycle-status" data-status={status}>{status}</span>
      </header>
      {screen.fromTemplate && <p className="zcn" role="note" data-testid="cycle-template-note">{CYCLE_FROM_TEMPLATE_NOTE}</p>}
      <CycleDial key={`${version}-${dial.focus}`} status={status} dial={dial} now={now} ticks={ticks} />
      <div className="stats">
        <div className="sbar" aria-hidden>
          {counts.map(([key, , count]) => count > 0 && <i key={key} className={`x${key}`} style={{ flex: count }} />)}
        </div>
        {counts.map(([key, label, count]) => (
          <div key={key} className="sx"><i className={`g x${key}`} /><b>{count}</b><span>{label}</span></div>
        ))}
      </div>
      <CycleActions {...{ id, version, status, name, ticks, logged }} remaining={dial.remaining} end={dial.end} />
      <CycleTabs items={screen.history} history={history} heldDays={screen.heldDays}>
        <ul className="plan">
          {plans.map((plan, i) => (
            <PlanRow key={plan.planId} plan={plan} index={i} status={status} />
          ))}
        </ul>
      </CycleTabs>
      <div className="zl zm">
        <Link className="zr" href={history} data-testid="history-all">
          <span className="nm"><b>History</b></span>
          <span className="v">{logged} logged · {tiles.missed.count} open</span>
          <ChevronRight aria-hidden />
        </Link>
        <Link className="zr" href="/app/calculator">
          <span className="nm"><b>Vial calculator</b></span><span className="v">{saved} saved</span><ChevronRight aria-hidden />
        </Link>
      </div>
      <details className="zl zm">
        <summary className="zr"><span className="nm"><b>About this cycle</b></span><ChevronRight aria-hidden /></summary>
        {[
          ["Goal", screen.goal || "—"], ["Baseline", screen.baseline || "Not set"], ["Time zone", screen.timeZone],
          ["Adherence", tiles.adherence.value + tiles.adherence.unit], ["Template", screen.from],
        ].map(([label, value]) => value && (
          <div className="zr" key={label}><span className="nm"><b>{label}</b><small>{value}</small></span></div>
        ))}
        <Link href={`/app/progress?cycle=${id}`} className="zr">
          <span className="nm"><b>Results</b></span><ChevronRight aria-hidden />
        </Link>
      </details>
    </main>
  );
}

/** Keep phases, mix and supplied guidance accessible without repeating them on every row. */
function PlanRow({ plan, status, index }: { plan: PlanView; status: CycleScreen["status"]; index: number }) {
  const parts = plan.schedule.split(" · ");
  const time = parts.length > 1 ? parts.pop() : "";
  if (plan.mix?.units) parts.splice(1, 0, plan.mix.units);
  return (
    <li data-testid="cycle-plan-card">
      <details className="col-span-full">
        <summary>
          <i className="tk" style={{ "--i": index % 3 } as CSSProperties} />
          <span className="nm"><b>{plan.name}</b><small data-slot="schedule">{parts.join(" · ")}</small></span>
          <time>{status === "Paused" ? "On hold" : status === "Ended" ? "Ended" : time}</time>
        </summary>
        <div className="zl">
          {plan.peptideId && (
            <Link href={`/app/library/peptides/${plan.peptideId}`} className="zr" data-testid="plan-peptide-link">
              <span className="nm"><b>{plan.name}</b>{plan.notOffered && <small>Not offered</small>}</span>
              <span className="v" data-slot="count">{plan.count}</span><ChevronRight size={18} aria-hidden />
            </Link>
          )}
          {plan.phases.map((phase) => (
            <div className="zr" key={phase.key} data-testid="phase-row" data-when={phase.when}>
              <span className="nm"><b>{phase.days}</b><small>{phase.dates}</small></span>
              <span className="v">{phase.amount}{phase.when === "now" && status === "Active" && " · Now"}</span>
            </div>
          ))}
          <Link className="zr" href={`/app/calculator?plan=${plan.planId}`} data-slot="saved-mixture">
            <span className="nm"><b>Vial calculator</b><small>{plan.mix?.setup ?? "Set one up"}</small>{plan.mix?.draw && <small>{plan.mix.draw}</small>}</span>
            <ChevronRight size={18} aria-hidden />
          </Link>
          {plan.guidance && <p className="zno pb-3" data-slot="guidance"><b>Cycling off · supplied guidance. </b>{plan.guidance}</p>}
        </div>
      </details>
    </li>
  );
}
