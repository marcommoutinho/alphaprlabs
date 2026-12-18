"use client";

import { useState } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { money } from "@/lib/alpha/format";
import type { MonthRow, Change } from "@/lib/business/overview";
import { vialCount } from "@/lib/business/stock";

export function MonthChange({ change, vs }: { change: Change; vs?: string }) {
  const Icon = { up: ArrowUpRight, down: ArrowDownRight, flat: Minus }[change.direction];
  return (
    <span className="ch">
      {vs && "vs " + vs + " "}
      <Icon className="ic s" aria-hidden />
      <span className="sr-only">{change.direction === "flat" ? "no change" : change.direction} </span>
      {money(change.amount)}
    </span>
  );
}

export function MonthByMonth({ months, vs }: { months: MonthRow[]; vs: string }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <div>
        {[...months]
          .reverse()
          .slice(0, all ? months.length : 6)
          .map((m) => (
            <div className="bmr" key={m.month} data-testid="month-row">
              <b>
                {m.name} {m.current && <i>to date</i>}
              </b>
              <b className={Number(m.grossProfit) < 0 ? "r m" : "r"}>{money(m.grossProfit)}</b>
              <small>
                {vialCount(m.vials)} · rev {money(m.revenue)} · bought {money(m.purchases)}
              </small>
              <MonthChange change={m.change} vs={m.current ? vs : undefined} />
            </div>
          ))}
      </div>
      <button className="zx q" onClick={() => setAll(!all)} aria-expanded={all}>
        {all ? "Show the last 6 months" : "Show all 12 months"}
      </button>
    </>
  );
}
