import Link from "@/components/alpha/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { shortDate } from "@/lib/alpha/format";
import { CYCLE_FROM_TEMPLATE_NOTE } from "@/lib/auth/terms";
import type { CycleScreen, PlanView } from "@/lib/cycles/screens";
import { CycleActions, CycleDial } from "./cycle-dial";
import type { SupplyForecast } from "@/lib/supplies/forecast";
import { SupplyCard } from "../supplies/supply-card";
import "./cycle-detail.css";

export function CycleDetail({ screen, forecast }: { screen: CycleScreen; forecast: SupplyForecast }) {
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
    <main className="signal-cycles cycle-detail pb-[calc(var(--navh)+72px)]">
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
      <CycleDial key={`${version}-${dial.focus}`} status={status} dial={dial} now={now} ticks={ticks} adherence={tiles.adherence} />
      <div className="stats">
        {counts.map(([key, label, count]) => (
          <div key={key} className="sx"><i className={`g x${key}`} /><b>{count}</b><span>{label}</span></div>
        ))}
      </div>
      <CycleActions {...{ id, version, status, name, ticks, logged }} remaining={dial.remaining} end={dial.end} />
      {!stopped && forecast.rows.length > 0 && (
        <div className="zs edit-cycle" style={{ paddingTop: 6, paddingBottom: 0 }}>
          <SupplyCard forecast={forecast} editHref={`/app/cycles/${id}/edit`} />
        </div>
      )}
      <section className="zl zm cycle-plans">
        <h2 className="kk"><span>Plan</span><span>{plans.length} {plans.length === 1 ? "peptide" : "peptides"}</span></h2>
        {bySchedule(plans).map((group) => (
          <PlanRow key={group[0].planId} plans={group} status={status} />
        ))}
      </section>
      <div className="zl zm">
        <Link className="zr" href={history} data-testid="history-all">
          <span className="nm"><b>History</b></span>
          <span className="v">{logged} logged · {tiles.missed.count} open</span>
          <ChevronRight aria-hidden />
        </Link>
        <Link className="zr" href="/app/calculator">
          <span className="nm"><b>Vial calculator</b></span><span className="v">{saved} saved</span><ChevronRight aria-hidden />
        </Link>
        <details className="zl">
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
      </div>
    </main>
  );
}

/** Group only identical, effective schedules. Preserve each plan's own
 * phases, saved mix, supplied guidance and peptide links in its disclosure. */
function bySchedule(plans: PlanView[]) {
  const groups = new Map<string, PlanView[]>();
  for (const plan of plans) {
    const key = plan.schedule ? [plan.schedule, plan.starts].join("|") : plan.planId;
    const group = groups.get(key);
    if (group) group.push(plan);
    else groups.set(key, [plan]);
  }
  return [...groups.values()].sort((a, b) => b.length - a.length);
}

function PlanRow({ plans, status }: { plans: PlanView[]; status: CycleScreen["status"] }) {
  const first = plans[0];
  const parts = first.schedule.split(" · ");
  const time = parts.length > 1 ? parts.pop() : "";
  const line = (
    <>
      <span data-slot="schedule">{parts.join(" · ")}</span>
      {time && <> · <time>{time}</time></>}
      {first.starts && <> · from {shortDate(first.starts)}</>}
    </>
  );
  const shared = plans.length > 1;
  return (
    <details data-testid="cycle-plan-card">
      <summary className="zr">
        <span className="nm">
          <b>{shared ? line : first.name}</b>
          <small>{shared ? [plans.length, ...plans.map((plan) => plan.name)].join(" · ") : line}</small>
        </span>
        {status === "Paused" && <span className="v">On hold</span>}
        {status === "Ended" && <span className="v">Ended</span>}
        <ChevronRight aria-hidden />
      </summary>
      {plans.map((plan) => (
        <div className="zl" key={plan.planId}>
          {plan.peptideId ? (
            <Link href={`/app/library/peptides/${plan.peptideId}`} className="zr" data-testid="plan-peptide-link">
              <span className="nm"><b>{plan.name}</b>{plan.notOffered && <small>Not offered</small>}</span>
              <span className="v" data-slot="count">{plan.count}</span><ChevronRight size={18} aria-hidden />
            </Link>
          ) : (
            <div className="zr">
              <span className="nm"><b>{plan.name}</b></span><span className="v" data-slot="count">{plan.count}</span>
            </div>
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
      ))}
    </details>
  );
}
