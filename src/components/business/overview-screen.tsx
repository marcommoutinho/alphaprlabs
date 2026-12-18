import type { CSSProperties } from "react";
import { ChevronRight, Plus } from "lucide-react";
import Link from "@/components/alpha/link";
import { RecordButton } from "@/components/records/record-provider";
import { money } from "@/lib/alpha/format";
import type { Cash } from "@/lib/business/cash-service";
import type { OverviewData } from "@/lib/business/load";
import { changeWords, marginLine, ordersLabel, sellerShort, type TwelveMonths } from "@/lib/business/overview";
import { monthDayLabel, periodHeader, type Period } from "@/lib/business/period";
import { levelOf, lowItems, reorderLine, stockTotals, vialCount } from "@/lib/business/stock";
import { NO_SELLER } from "@/lib/inventory/seller-screens";
import { CashPanel } from "./cash-panel";
import { BusinessMenu } from "./business-menu";
import { DayChart, Gauge, MonthCharts } from "./charts";
import { SALES_HREF, SIGNAL_MAIN, STOCK_HREF } from "./frame";
import { MonthByMonth } from "./month-by-month";
import { PeriodControl } from "./period-control";
import { StockNavCount } from "./stock-nav-count";
import { EmptyStockPanel } from "./stock-screen";

export function OverviewScreen({
  data,
  cash,
  period,
  today,
  admin,
}: {
  data: OverviewData;
  cash: Cash;
  period: Period;
  today: string;
  admin: { name: string };
}) {
  const first = admin.name.trim().split(/\s+/)[0] || admin.name;
  return (
    <main className={SIGNAL_MAIN} data-testid="business" data-period={period.kind}>
      <StockNavCount low={lowItems(data.stock).length} />
      <header data-testid="business-header-phone">
        <div className="zb">
          <h1 className="zh">Business</h1>
          <i className="sp" />
          <BusinessMenu first={first} />
        </div>
        <div className="kk">
          <span>Admin · {first}</span>
          <span>{periodHeader(period)}</span>
        </div>
      </header>
      <PeriodControl period={period} today={today} />
      {data.kind === "period" ? (
        data.stock.length || data.overview.totals.sales || Number(cash.reserve) || Number(cash.all_time_sales) ? (
          <PeriodSummary data={data} cash={cash} />
        ) : (
          <EmptyStockPanel className="mt-4" />
        )
      ) : (
        <AnnualSummary view={data.months} />
      )}
    </main>
  );
}

function FigureRow({ title, value, id, swatch }: { title: string; value: string; id: string; swatch?: string }) {
  const negative = swatch === "p" && Number(value) < 0;
  return (
    <div className="bro">
      <span>
        {swatch && <i className={"bsw " + swatch} />}
        {title}
      </span>
      <b data-negative={negative || undefined} className={negative ? "m" : undefined} data-testid={id}>
        {money(value)}
      </b>
    </div>
  );
}

function PeriodSummary({ data, cash }: { data: Extract<OverviewData, { kind: "period" }>; cash: Cash }) {
  const { overview, stock, recent, sellers } = data;
  const t = overview.totals;
  const held = stockTotals(stock);
  const low = lowItems(stock);
  const labels = new Map(stock.map((item) => [item.id, item.label]));
  return (
    <div data-testid="period-phone">
      <Gauge share={overview.profitShare ?? 0} amount={t.grossProfit} id="figure-gross-profit">
        <span>{vialCount(t.vials)} sold</span>
        <span data-testid="margin">{marginLine(overview)}</span>
      </Gauge>
      <div className="bl3" data-testid="now-rows">
        <FigureRow title="Revenue" swatch="f" value={t.revenue} id="figure-now-revenue" />
        <FigureRow title="Cost of stock sold" swatch="c" value={"-" + t.cost} id="figure-now-cost" />
        <FigureRow title="Gross profit" swatch="p" value={t.grossProfit} id="figure-now-profit" />
      </div>
      <div className="zab">
        <RecordButton kind="sale" className="zx">
          <Plus className="ic" aria-hidden />
          Record sale
        </RecordButton>
        <RecordButton kind="purchase" className="zx q">
          Record purchase
        </RecordButton>
      </div>
      <CashPanel cash={cash} />
      <DayChart overview={overview} />
      <div className="zl mt-3.5">
        <div className="zr" data-testid="tile-stock">
          <span className="nm">
            <b>Stock value</b>
            <small>{vialCount(held.vials)} at cost</small>
          </span>
          <span className="v">
            <b data-testid="figure-stock-value">{money(held.value)}</b>
          </span>
        </div>
        <div className="zr" data-testid="tile-sold">
          <span className="nm">
            <b>Vials sold</b>
            <small>{overview.avgPrice ? "avg " + money(overview.avgPrice) + " each" : "none sold"}</small>
          </span>
          <span className="v">
            <b data-testid="figure-vials-sold">{t.vials.toLocaleString("en-CA")}</b>
          </span>
        </div>
      </div>
      <div className="bh">
        <h2>
          Low stock<em>{low.length}</em>
        </h2>
        <Link className="zp" href={STOCK_HREF + "?filter=low"}>
          Stock
          <ChevronRight className="ic" aria-hidden />
        </Link>
      </div>
      <div className="zl rvl in" data-testid="low-stock">
        {!low.length && <p className="zld">Nothing is below its reorder level.</p>}
        {low.slice(0, 5).map((item) => (
          <Link key={item.id} className="zr lo" href={STOCK_HREF + "/" + item.id} data-testid="low-row">
            <i aria-hidden className="bvl" style={{ "--p": levelOf(item, stock) } as CSSProperties}>
              <u />
            </i>
            <span className="nm bnm">
              <b>
                {item.peptideName} <em>{item.strengthMg} mg</em>
              </b>
              <small className="m">{reorderLine(item.threshold)}</small>
            </span>
            <span className="bq">
              <b>{item.onHand.toLocaleString("en-CA")}</b>
              <small>{money(item.valueAtCost)}</small>
            </span>
          </Link>
        ))}
        {low.length > 5 && (
          <Link href={STOCK_HREF + "?filter=low"} className="zr">
            <span className="nm">
              <b>{low.length - 5} more low</b>
            </span>
            <ChevronRight className="ic" aria-hidden />
          </Link>
        )}
      </div>
      <div className="bh">
        <h2>Recent sales</h2>
        <Link href={SALES_HREF} className="zp">
          All sales
          <ChevronRight className="ic" aria-hidden />
        </Link>
      </div>
      <div className="zl" data-testid="recent-sales">
        {!recent.length && <p className="zld">No sales recorded yet.</p>}
        {recent.map((sale) => (
          <div className="zr" key={sale.id} data-testid="recent-sale">
            <span className="nm">
              <b>
                {sale.items ? sale.items.length + " items" : (labels.get(sale.stockItemId) ?? "Stock item")} ×{" "}
                {sale.quantity.toLocaleString("en-CA")}
              </b>
              <small>
                {monthDayLabel(sale.soldOn)} · {sellerShort(sale.sellerName)} → {sale.buyerName}
              </small>
            </span>
            <span className="v">
              <b>{money(sale.revenue)}</b>
            </span>
          </div>
        ))}
      </div>
      {!!sellers.length && (
        <>
          <div className="bh">
            <h2>By seller</h2>
          </div>
          <div className="zl" data-testid="by-seller">
            {sellers.map((row) => (
              <div key={row.sellerId ?? "none"} className="zr" data-testid="seller-row">
                <span className="nm">
                  <b>{row.sellerName ?? NO_SELLER}</b>
                  <small>
                    {vialCount(row.vials)} · rev {money(row.revenue)} · cost {money(row.cost)}
                  </small>
                </span>
                <span className="v">
                  <b className={Number(row.grossProfit) < 0 ? "text-missed" : ""}>{money(row.grossProfit)}</b>GP
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function AnnualSummary({ view }: { view: TwelveMonths }) {
  const c = view.current;
  const month = view.months.at(-1)!;
  return (
    <div data-testid="twelve-phone">
      <Gauge amount={c.grossProfit} share={Number(month.revenue) > 0 ? 1 - month.costShare : 0} id="figure-month-gross-profit">
        <span>
          {c.name} to date · {vialCount(c.vials)}
        </span>
        <span data-testid="same-days-change">
          {changeWords(c.change)} vs {c.vsLabel} ({money(c.previousGrossProfit)})
        </span>
      </Gauge>
      <div className="bl3">
        <FigureRow title="12-month revenue" value={view.totals.revenue} id="figure-12m-revenue" />
        <FigureRow title="12-month gross profit" value={view.totals.grossProfit} id="figure-12m-gross-profit" />
        <FigureRow title="12-month purchases" value={view.totals.purchases} id="figure-12m-purchases" />
      </div>
      <MonthCharts view={view} />
      <div className="bh">
        <h2>Month by month</h2>
        <span className="zfn">Gross profit · change</span>
      </div>
      <MonthByMonth months={view.months} vs={c.vsLabel} />
      <div className="bh">
        <h2>Purchases by supplier</h2>
        <span className="zfn">12 months</span>
      </div>
      <div className="rvl in" data-testid="suppliers">
        {!view.suppliers.length && <p className="zld">No purchases in these 12 months.</p>}
        {view.suppliers.map((s) => (
          <div className="bsp" key={s.name ?? ""} data-testid="supplier-row">
            <div>
              <span>{s.name ?? "No supplier recorded"}</span>
              <span>{money(s.total)}</span>
            </div>
            <p>
              <u style={{ "--p": s.share } as CSSProperties}>
                <i />
              </u>
              {[s.percent, s.currency, ordersLabel(s.orders)].filter(Boolean).join(" · ")}
            </p>
          </div>
        ))}
      </div>
      <a href="/admin/business/export" download className="zx q">
        Export CSV
      </a>
    </div>
  );
}
