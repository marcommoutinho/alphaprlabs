"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import Link from "@/components/alpha/link";
import { money, shortDate } from "@/lib/alpha/format";
import { bestDayLine, bestMonthLine, type PeriodOverview, type TwelveMonths } from "@/lib/business/overview";
import { vialCount } from "@/lib/business/stock";
import { cn } from "@/lib/utils";
import { LEDGER_HREF } from "./frame";
import { MonthChange } from "./month-by-month";

function point(share: number, r: number) {
  return [(160 - r * Math.cos(Math.PI * share)).toFixed(1), (160 - r * Math.sin(Math.PI * share)).toFixed(1)];
}
function arc(from: number, to: number, r: number) {
  return "M" + point(from, r).join(" ") + "A" + r + " " + r + " 0 0 1 " + point(to, r).join(" ");
}

export function Gauge({ share, amount, id, children }: { share: number; amount: string; id: string; children: ReactNode }) {
  const [x, y] = point(share, 134);
  const value = money(amount);
  const negative = value.startsWith("−");
  return (
    <section className="bg rvl in" aria-label={"Gross profit · CAD, " + value} data-testid="now">
      <div className="bgw" data-figure-box="">
        <svg className="bgs" viewBox="0 0 320 170" width="320" height="170" aria-hidden>
          <path className="tk" pathLength={60} strokeDasharray=".12 .88" d={arc(0, 1, 150)} />
          <path className="tr" d={arc(0, 1, 118)} />
          {share < 1 && <path className="co" d={arc(share, 1, 134)} />}
          {share > 0 && (
            <>
              <path className="pf" pathLength="1" d={arc(0, share, 134)} />
              <circle cx={x} cy={y} r="5" />
            </>
          )}
        </svg>
        <div className="bgc">
          <div className="kk">
            <span>Gross profit · CAD</span>
          </div>
          <p className={cn("bbig", negative && "m")} style={{ "--length": value.length } as CSSProperties}>
            <strong data-testid={id} data-negative={negative || undefined}>
              {value}
            </strong>
          </p>
        </div>
      </div>
      <div className="bgm">{children}</div>
    </section>
  );
}

export function DayChart({ overview }: { overview: PeriodOverview }) {
  const { days, axis, best } = overview;
  const [day, setDay] = useState<string | null>(null);
  const selected = days.find((d) => d.day === day);
  const interactive = days.length <= 31;
  const width = 320 / days.length;
  const label = bestDayLine(overview);
  return (
    <section className="zc bcd rvl in" aria-label="Revenue by day">
      <div className="kk">
        <span>Revenue by day</span>
        <span data-testid="best-day">{label}</span>
      </div>
      <svg
        className="bch"
        data-testid="revenue-by-day"
        viewBox="0 0 320 96"
        width="320"
        height="96"
        role={interactive ? "group" : "img"}
        aria-label={"Revenue by day, " + label}
      >
        <line className="bs" x1="0" y1="90.5" x2="320" y2="90.5" />
        {days.map((d, i) => {
          const x = (i + 0.5) * width;
          const y = 90 - d.height * 78;
          const active = day === d.day;
          const choose = () => setDay(active ? null : d.day);
          return (
            <g
              key={d.day}
              className={cn(best?.day === d.day && "bt", active && "on")}
              data-today={d.today}
              data-zero={d.height === 0}
              role={interactive ? "button" : undefined}
              aria-label={shortDate(d.day) + ", " + money(d.revenue)}
              tabIndex={interactive ? 0 : undefined}
              aria-pressed={interactive ? active : undefined}
              onClick={interactive ? choose : undefined}
              onKeyDown={
                interactive
                  ? (e) => {
                      if (e.key === " " || e.key === "Enter") {
                        e.preventDefault();
                        choose();
                      }
                    }
                  : undefined
              }
            >
              {interactive && <rect className="ht" x={i * width} y={0} width={width} height={96} rx={4} />}
              {d.height > 0 ? (
                <>
                  <line className="st" x1={x} y1="90" x2={x} y2={y} />
                  <circle cx={x} cy={y} r={days.length > 45 ? 1.6 : days.length > 20 ? 2.4 : 3.2} />
                </>
              ) : (
                <circle className="z" cx={x} cy={90} r={1} />
              )}
            </g>
          );
        })}
      </svg>
      <div className="zax">
        <span>{axis[0]}</span>
        <span>{axis[1]}</span>
      </div>
      {selected && (
        <Link className="zr mt-2" href={LEDGER_HREF + "?from=" + selected.day + "&to=" + selected.day}>
          <span className="nm">
            <b>{shortDate(selected.day)}</b>
          </span>
          <span className="v">
            <b>{money(selected.revenue)}</b>
          </span>
          <ChevronRight className="ic" aria-hidden />
        </Link>
      )}
    </section>
  );
}

export function MonthCharts({ view }: { view: TwelveMonths }) {
  const [month, select] = useState<string | null>(null);
  const selected = view.months.find((m) => m.month === month);
  return (
    <>
      <section className="zc bcd rvl in" aria-label="Sales by month">
        <div className="kk">
          <span>Sales by month</span>
          <span>{bestMonthLine(view)}</span>
        </div>
        <div className="bmb" role="group" data-testid="sales-by-month" aria-label="Sales by month">
          {view.months.map((m) => (
            <button
              key={m.month}
              className={m.current ? "cu" : undefined}
              aria-pressed={month === m.month}
              onClick={() => select(m.month === month ? null : m.month)}
              aria-label={m.name + ", revenue " + money(m.revenue) + ", gross profit " + money(m.grossProfit)}
            >
              <i className="p" style={{ height: m.barHeight * (1 - m.costShare) * 128 }} />
              <i className="c" style={{ height: m.barHeight * m.costShare * 128 }} />
              <u>{m.initial}</u>
            </button>
          ))}
        </div>
        <div className="blg">
          <span>
            <i className="bsw f" />
            Gross profit
          </span>
          <span>
            <i className="bsw c" />
            Cost of stock sold
          </span>
          <span>
            <i className="bsw p" />
            {view.months.at(-1)?.label} to date
          </span>
        </div>
        {selected && (
          <div className="bmr mt-2">
            <b>
              {selected.name} {selected.current && <i>to date</i>}
            </b>
            <b className="r">{money(selected.revenue)}</b>
            <small>
              {vialCount(selected.vials)} · cost {money(selected.cost)} · GP {money(selected.grossProfit)}
            </small>
            <MonthChange change={selected.change} />
          </div>
        )}
      </section>
      <section className="zc bcd rvl in" aria-label="Supplier purchases by month">
        <div className="kk">
          <span>Supplier purchases by month</span>
        </div>
        <div className="bmb pu" data-testid="purchases-by-month">
          {view.months.map((m) => (
            <button key={m.month} disabled aria-label={m.name + ", " + money(m.purchases)}>
              <i style={{ height: m.purchasesHeight * 50, boxShadow: m.purchasesHeight ? undefined : "none" }} />
              <u>{m.initial}</u>
            </button>
          ))}
        </div>
        {view.noPurchases && <p className="zfn">{view.noPurchases}</p>}
      </section>
    </>
  );
}
