import Link from "@/components/alpha/link";
import { ChevronRight, FlaskConical, Plus } from "lucide-react";
import type { CycleCard, CycleGroup } from "@/lib/cycles/screens";

export const CYCLES_MAIN =
  "mx-auto flex w-full max-w-[1200px] flex-col pb-[calc(96px+env(safe-area-inset-bottom))] laptop:px-8 laptop:pt-6 laptop:pb-16";

export function CyclesHeader() {
  return (
    <header className="zb">
      <h1 className="zh">Cycles</h1>
      <i className="sp" />
      <Link href="/app/calculator" className="zi" aria-label="Vial calculator" data-testid="cycles-calculator">
        <FlaskConical aria-hidden />
      </Link>
      <Link href="/app/cycles/templates" aria-label="New cycle" className="zi a">
        <Plus aria-hidden />
      </Link>
    </header>
  );
}

export function CyclesList({ groups }: { groups: { group: CycleGroup; label: string; cards: CycleCard[] }[] }) {
  return (
    <main className="signal-cycles">
      <div className="zs">
        <CyclesHeader />
        {!groups.length && (
          <div className="zem">
            <b>No cycles yet</b>
            <Link className="zp" href="/app/cycles/templates">New cycle</Link>
          </div>
        )}
        {groups.map(({ group, label, cards }) => (
          <section key={group} aria-label={label} data-testid="cycle-group" data-group={group}>
            {group === "active" ? cards.map((card) => <ActiveCard key={card.id} card={card} />) : (
              <>
                <h2 className="zg kk">{group === "upcoming" ? "Planned" : "Ended"}</h2>
                <div className="zl">
                  {cards.map((card) => (
                    <Link key={card.id} href={`/app/cycles/${card.id}`} className="zr" data-testid="cycle-card" data-status={card.status}>
                      <span className="nm">
                        <b data-slot="name">{card.name}</b>
                        <small>{group === "ended" ? card.rangeLabel : `${card.startsLabel} · ${card.lengthLabel}`}</small>
                      </span>
                      <span className="v">{group === "ended" ? `${card.logged} logged` : `${card.planCount} peptide${card.planCount === 1 ? "" : "s"}`}</span>
                      <ChevronRight aria-hidden />
                    </Link>
                  ))}
                </div>
              </>
            )}
          </section>
        ))}
      </div>
    </main>
  );
}

function ActiveCard({ card }: { card: CycleCard }) {
  const left = card.total - card.day;
  return (
    <Link href={`/app/cycles/${card.id}`} className="zcy" data-testid="cycle-card" data-status={card.status}>
      <div className="kk">
        <span>{card.status}</span>
        <time>{card.pausedSince ? `Since ${card.pausedSince}` : `Ends ${card.endLabel}`}</time>
      </div>
      <h2 data-slot="name">{card.name}</h2>
      <div className="zq2">
        <strong data-slot="day" aria-label={card.dayLabel}>{card.day}<small>/{card.total}</small></strong>
        <p>
          <b>{card.pausedSince ? "Reminders off" : left === 0 ? "Last day" : `${left} day${left === 1 ? "" : "s"} left`}</b>
          {card.logged} logged · {card.missed} open
        </p>
      </div>
      <div className="rw" aria-hidden>
        {card.runway.map((day, i) => (
          <div className="rc" key={i}>{day.map((mark, j) => <u key={j} className={`x${mark}`} />)}</div>
        ))}
      </div>
    </Link>
  );
}
