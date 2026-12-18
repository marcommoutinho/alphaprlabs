"use client";

import Decimal from "decimal.js";
import { useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Settings2, ChevronRight, Plus, X } from "lucide-react";
import Link from "@/components/alpha/link";
import { Button } from "@/components/alpha/button";
import { buttonVariants } from "@/components/alpha/button-variants";
import { Field, TextInput } from "@/components/alpha/field";
import { initialsOf } from "@/lib/app/identity";
import { vialCount } from "@/lib/business/stock";
import { usd } from "@/lib/records/forms";
import { PurchaseButton, SaleButton, Total } from "./receipt";
import { Sheet, SheetClose, SheetContent } from "@/components/alpha/sheet";
import { Skeleton } from "@/components/alpha/skeleton";
import { SIGNAL_MAIN, LEDGER_HREF, OUTSIDE_HREF } from "@/components/business/frame";
import { money } from "@/lib/alpha/format";
import type { Redistribution } from "@/lib/business/cash-service";
import { checkCustomRange, CUSTOM_MAX_DAYS, type DateRange } from "@/lib/business/period";
import {
  byDay,
  byMonth,
  checkMonthRange,
  dayPresets,
  dayShort,
  dayTitle,
  entryTitle,
  gpLabel,
  LEDGER_EMPTY,
  LEDGER_MONTHS_MAX,
  ledgerHref,
  monthPresets,
  monthRange,
  monthTitle,
  NO_SELLER,
  purchaseTotals,
  rangeHeader,
  saleTotals,
  supplierSummary,
  type LedgerPurchase,
  type LedgerSale,
  type LedgerView,
  type MonthGroup,
  type MonthItem,
  type Totals,
} from "@/lib/records/ledger";
import { cn } from "@/lib/utils";
import { useJson } from "./parts";
import { RecordButton } from "./record-provider";

export type LedgerSeller = {
  key: string;
  email: string | null;
  name: string | null;
  vials: number;
  revenue: string;
  cost: string;
  grossProfit: string;
};

export type LedgerData = {
  history: Redistribution[];
  today: string;
  view: LedgerView;
  /** Each seller's totals for the range (and item): the seller menu. */
  sellers: LedgerSeller[];
  stock: { id: string; label: string }[];
  itemLabel: string | null;
  /** Day view: the range's sales or purchases, newest first. */
  entries: LedgerSale[] | LedgerPurchase[] | null;
  /** Month view: per month and item. */
  months: MonthItem[] | null;
};

export function LedgerScreen({ data }: { data: LedgerData }) {
  const { view, today } = data;
  const sales = view.tab === "sales";
  const totals = totalsOf(data);
  const seller = data.sellers.find((s) => s.key === view.seller);
  const sellerName = view.seller === NO_SELLER ? "Seller not recorded" : (seller?.name ?? "One seller");
  return (
    <main className={SIGNAL_MAIN} data-testid="ledger" data-tab={view.tab} data-group={view.group}>
      <header className="zb">
        <h1 className="zh">Ledger</h1>
        <i className="sp" />
        <RecordButton
          kind={sales ? "sale" : "purchase"}
          aria-label={sales ? "Record sale" : "Record purchase"}
          size="icon"
          className="zi a"
        >
          <Plus className="ic" aria-hidden />
        </RecordButton>
      </header>
      <nav className="zq f" aria-label="Sales or purchases">
        {(["sales", "purchases"] as const).map((tab) => (
          <Link
            key={tab}
            href={ledgerHref(view, { tab })}
            data-testid={"ledger-tab-" + tab}
            aria-current={view.tab === tab ? "page" : undefined}
          >
            {tab === "sales" ? "Sales" : "Purchases"}
          </Link>
        ))}
      </nav>
      <div className="lct">
        <RangeChip view={view} today={today} />
        <ViewOptions key={ledgerHref(view)} data={data} sellerName={sellerName} />
      </div>
      {(view.seller || view.item) && (
        <div className="bcp">
          {view.seller && (
            <Link className="zp" href={ledgerHref(view, { seller: null })} aria-label="Remove the seller filter">
              <span>{sellerName}</span>
              <X className="ic s" aria-hidden />
            </Link>
          )}
          {view.item && (
            <Link
              className="zp"
              href={ledgerHref(view, { item: null })}
              data-testid="item-chip"
              aria-label={"Remove the item filter " + (data.itemLabel ?? "")}
            >
              <span>{data.itemLabel ?? "One item"}</span>
              <X className="ic s" aria-hidden />
            </Link>
          )}
        </div>
      )}
      <section className="lhr rvl in" data-testid="ledger-summary" aria-label={sales ? "Revenue" : "Total cost"}>
        <div className="kk">
          <span>{sales ? "Revenue" : "Total cost"} · CAD</span>
        </div>
        <Total amount={sales ? totals.revenue : totals.total} />
        <p className="lsm">
          {countLine(sales, totals)}
          {sales && view.item && " · this item’s share of each sale"}
        </p>
        {sales && (
          <div className="b2">
            <div>
              <small>Cost</small>
              <b>{money("-" + totals.cost)}</b>
            </div>
            <div>
              <small>Gross profit</small>
              <b className={Number(totals.grossProfit) < 0 ? "m" : undefined}>{money(totals.grossProfit)}</b>
            </div>
          </div>
        )}
      </section>
      {view.group === "day" ? <DayView data={data} /> : <MonthView data={data} />}
    </main>
  );
}

function countLine(sales: boolean, totals: Totals) {
  const noun = sales ? "sale" : "order";
  return totals.entries.toLocaleString("en-CA") + " " + noun + (totals.entries === 1 ? "" : "s") + " · " + vialCount(totals.vials);
}

type Panel = "View" | "Seller" | "Item" | "Redistributions";

function ViewOptions({ data, sellerName }: { data: LedgerData; sellerName: string }) {
  const { view, stock, sellers, history } = data;
  const [panel, setPanel] = useState<Panel | null>(null);
  const sales = view.tab === "sales";
  const filters = Number(!!view.seller) + Number(!!view.item);
  const choose = (label: Panel, value?: string) => (
    <button className="zr" onClick={() => setPanel(label)}>
      <span className="nm">
        <b>
          {label}
          {label === "Redistributions" && " · " + history.length}
        </b>
      </span>
      {value && <span className="v">{value}</span>}
      <ChevronRight className="ic" aria-hidden />
    </button>
  );
  const close = () => setPanel(null);
  const exportUrl = ledgerHref(view, { range: view.range }).replace(LEDGER_HREF, LEDGER_HREF + "/export");
  return (
    <>
      <button className="zp" aria-haspopup="dialog" onClick={() => setPanel("View")} data-testid="ledger-view">
        <Settings2 className="ic s" aria-hidden />
        View {!!filters && <i className="bdg">{filters}</i>}
      </button>
      <Sheet
        open={!!panel}
        onOpenChange={(next) => {
          if (!next) close();
        }}
      >
        <SheetContent
          key={panel}
          className="biz"
          title={panel}
          size="auto"
          context={panel === "Redistributions" ? rangeHeader(view) : undefined}
          footer={
            <SheetClose className="zp" aria-pressed="true">
              Done
            </SheetClose>
          }
        >
          <div className="mx-2">
            {panel === "View" && (
              <>
                <div className="kk mb-1.5">
                  <span>Group by</span>
                </div>
                <nav className="zq f" aria-label="Group by">
                  {(["day", "month"] as const).map((group) => (
                    <Link
                      key={group}
                      href={ledgerHref(view, { group })}
                      aria-current={group === view.group ? "page" : undefined}
                      data-testid={"ledger-group-" + group}
                      onClick={close}
                    >
                      {group === "day" ? "Day" : "Month"}
                    </Link>
                  ))}
                </nav>
                <div className="zl mt-3.5">
                  {sales && choose("Seller", view.seller ? sellerName : "All sellers")}
                  {choose("Item", view.item ? (data.itemLabel ?? "One item") : "All items")}
                  <a className="zr" href={exportUrl} download>
                    <span className="nm">
                      <b>Export CSV</b>
                    </span>
                    <ChevronRight className="ic" aria-hidden />
                  </a>
                  {choose("Redistributions")}
                  {sales && (
                    <Link className="zr" href={OUTSIDE_HREF} data-testid="outside-link">
                      <span className="nm">
                        <b>Outside buyers</b>
                      </span>
                      <ChevronRight className="ic" aria-hidden />
                    </Link>
                  )}
                </div>
              </>
            )}
            {panel === "Seller" && (
              <div className="zl">
                <Link className="zr" href={ledgerHref(view, { seller: null })} onClick={close}>
                  All sellers
                </Link>
                {sellers.map((row) => (
                  <Link
                    key={row.key}
                    className="zr"
                    data-testid="seller-option"
                    href={ledgerHref(view, { seller: row.key })}
                    onClick={close}
                  >
                    <span className="nm">
                      <b>{row.name ?? "Seller not recorded"}</b>
                      {row.email && <small>{row.email}</small>}
                      <small>
                        {vialCount(row.vials)} · {money(row.revenue)} · {costLabel(row.cost)} · {gpLabel(row.grossProfit)}
                      </small>
                    </span>
                    <ChevronRight className="ic" aria-hidden />
                  </Link>
                ))}
              </div>
            )}
            {panel === "Item" && (
              <div className="zl">
                <Link className="zr" href={ledgerHref(view, { item: null })} onClick={close}>
                  All items
                </Link>
                {stock.map((item) => (
                  <Link key={item.id} href={ledgerHref(view, { item: item.id })} className="zr" onClick={close}>
                    <span className="nm">
                      <b>{item.label}</b>
                    </span>
                    <ChevronRight className="ic" aria-hidden />
                  </Link>
                ))}
              </div>
            )}
            {panel === "Redistributions" && <CashHistory rows={history} />}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

const cashDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Toronto",
  dateStyle: "medium",
  timeStyle: "short",
});

function CashHistory({ rows }: { rows: Redistribution[] }) {
  return (
    <div data-testid="cash-history">
      {!rows.length && <p className="zld">No redistributions in this range.</p>}
      {rows.map((row) => (
        <div key={row.request_key} className="lhs">
          <div className="kk">
            <time dateTime={row.recorded_at}>{cashDate.format(new Date(row.recorded_at))}</time>
          </div>
          <p className="zfn">{row.recorded_by_name}</p>
          <div className="brb">
            <p>
              <span>Collected this period</span>
              <span>{money(row.collected)}</span>
            </p>
            <p>
              <span>Prior reserve (kept)</span>
              <span>{money(row.previous_reserve)}</span>
            </p>
            <p>
              <span>Reserve held</span>
              <span>{money(row.final_reserve)}</span>
            </p>
            <p className="t">
              <span>Distributed</span>
              <span>{money(row.distributed)}</span>
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

function totalsOf(data: LedgerData): Totals {
  if (data.entries)
    return data.view.tab === "sales" ? saleTotals(data.entries as LedgerSale[]) : purchaseTotals(data.entries as LedgerPurchase[]);
  return byMonth(data.months ?? []).reduce<Totals>(
    (sum, month) => ({
      entries: sum.entries + month.totals.entries,
      vials: sum.vials + month.totals.vials,
      revenue: add(sum.revenue, month.totals.revenue),
      cost: add(sum.cost, month.totals.cost),
      grossProfit: add(sum.grossProfit, month.totals.grossProfit),
      total: add(sum.total, month.totals.total),
    }),
    { entries: 0, vials: 0, revenue: "0.00", cost: "0.00", grossProfit: "0.00", total: "0.00" },
  );
}

/** Exact sum of two money strings. */
const add = (a: string, b: string) => new Decimal(a).plus(b).toFixed(2);

/** "cost $427.90": the FIFO cost of the vials sold. */
const costLabel = (cost: string) => `cost ${money(cost)}`;

function emptyText(view: LedgerView): string {
  if (view.tab === "purchases") return LEDGER_EMPTY.purchases;
  return view.seller ? LEDGER_EMPTY.salesSeller : LEDGER_EMPTY.sales;
}

// ── Filters ───────────────────────────────────────────────────────────────

/** The range chip ("Sep 1–24 ▾"): presets and a custom From / To in a sheet. */
function RangeChip({ view, today }: { view: LedgerView; today: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={`Range ${rangeHeader(view)}, change`}
        data-testid="range-chip"
        className="zp lrg"
      >
        <span>{rangeHeader(view)}</span>
        <ChevronDown className="size-3.5 text-ink-3" aria-hidden />
      </button>
      <RangeSheet key={`${view.group}:${view.range.from}:${view.range.to}`} open={open} onOpenChange={setOpen} view={view} today={today} />
    </>
  );
}

function RangeSheet({
  open,
  onOpenChange,
  view,
  today,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  view: LedgerView;
  today: string;
}) {
  const router = useRouter();
  const [from, setFrom] = useState(view.range.from);
  const [to, setTo] = useState(view.range.to);
  const [error, setError] = useState<string | null>(null);
  const months = view.group === "month";
  const presets = months ? monthPresets(today) : dayPresets(today);

  const go = (range: DateRange) => {
    onOpenChange(false);
    router.push(ledgerHref(view, { range }));
  };
  const show = () => {
    const checked = months ? checkMonthRange(from, to, today) : checkCustomRange(from, to, today);
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setError(null);
    go(checked.range);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        className="biz"
        title="Range"
        size="auto"
        footer={
          <>
            <SheetClose className={cn(buttonVariants({ variant: "outline", size: "lg" }), "w-[100px] laptop:h-12")}>Cancel</SheetClose>
            <Button size="lg" className="laptop:h-12" onClick={show}>
              Show range
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-2 px-2">
          {presets.map((preset) => (
            <button
              key={preset.key}
              type="button"
              onClick={() => go(preset.range)}
              className="flex h-11 cursor-pointer items-center justify-center rounded-[12px] border border-line bg-surface text-[15px] font-medium"
            >
              {preset.label}
            </button>
          ))}
        </div>
        <form
          className="flex flex-col gap-3 px-2"
          onSubmit={(event) => {
            event.preventDefault();
            show();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="From">
              <TextInput
                type="date"
                value={from}
                max={today}
                onChange={(event) => setFrom(event.currentTarget.value)}
                mono
                data-testid="range-from"
              />
            </Field>
            <Field label="To">
              <TextInput
                type="date"
                value={to}
                max={today}
                onChange={(event) => setTo(event.currentTarget.value)}
                mono
                data-testid="range-to"
              />
            </Field>
          </div>
          <p className="text-[13px] text-ink-3">
            {months
              ? `Business dates in Toronto time. Whole months, up to ${LEDGER_MONTHS_MAX}.`
              : `Business dates in Toronto time, up to ${CUSTOM_MAX_DAYS} days. Longer spans: group by month.`}
          </p>
          {error ? (
            <p role="alert" className="text-[13px] font-medium text-missed">
              {error}
            </p>
          ) : null}
          <button type="submit" hidden />
        </form>
      </SheetContent>
    </Sheet>
  );
}

// ── A7 / D5 by day ────────────────────────────────────────────────────────

function DayView({ data }: { data: LedgerData }) {
  const entries = data.entries ?? [];
  if (entries.length === 0) return <Empty text={emptyText(data.view)} />;
  const days = byDay(entries as (LedgerSale | LedgerPurchase)[]);
  const sales = data.view.tab === "sales";
  return (
    <>
      <div data-testid="ledger-days">
        {days.map((day) => (
          <section className="zdy" key={day.day} aria-label={dayTitle(day.day)} data-testid="ledger-day">
            <header>
              <span>{dayTitle(day.day)}</span>
              <span data-testid="ledger-day-total">{money(sales ? day.totals.revenue : day.totals.total)}</span>
            </header>
            <div className="zl">
              {day.entries.map((entry) =>
                "soldOn" in entry ? (
                  <SaleButton key={entry.id} id={entry.id} filter={data.view.item} testId="ledger-sale-row">
                    <i className={cn("bav sv", !entry.sellerName && "iv")} aria-hidden>
                      {entry.sellerName ? initialsOf(entry.sellerName) : ""}
                    </i>
                    <span className="nm">
                      <b>{entry.buyerName || "Outside buyer"}</b>
                      <small>
                        {entry.items ? entry.items.length + " items" : entryTitle(entry)}
                        <span className="sr-only"> · {entry.sellerName ? "Sold by " + entry.sellerName : "Seller not recorded"}</span>
                      </small>
                    </span>
                    <span className="v">
                      <b>{money(entry.revenue)}</b>
                    </span>
                  </SaleButton>
                ) : (
                  <PurchaseButton key={entry.id} purchase={entry} testId="ledger-purchase-row">
                    <span className="nm">
                      <b>{entry.item}</b>
                      <small>
                        {vialCount(entry.quantity)} · {entry.supplier || "No supplier recorded"}
                      </small>
                    </span>
                    <span className="v">
                      <b>{money(entry.totalCost)}</b>
                      {entry.usdUnitCost && usd(new Decimal(entry.usdUnitCost).times(entry.quantity))}
                    </span>
                  </PurchaseButton>
                ),
              )}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

function MonthView({ data }: { data: LedgerData }) {
  const months = byMonth(data.months ?? []);
  if (!months.length) return <Empty text={emptyText(data.view)} />;
  const max = months.reduce((max, m) => Math.max(max, Number(m.totals.total)), 1);
  return (
    <div data-testid="ledger-months" className="rvl in">
      {months.map((month, index) => (
        <MonthCard key={month.month} month={month} data={data} max={max} initiallyOpen={index === 0} />
      ))}
    </div>
  );
}

function MonthCard({ month, data, initiallyOpen, max }: { month: MonthGroup; data: LedgerData; initiallyOpen: boolean; max: number }) {
  const [open, setOpen] = useState(initiallyOpen);
  const [item, setItem] = useState<MonthItem | null>(null);
  const sales = data.view.tab === "sales";
  return (
    <section className="lmo" data-testid="ledger-month">
      <button className="brh" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>
          <b data-testid="ledger-month-title">{monthTitle(month.month, data.today)}</b>
          <b data-testid="ledger-month-total">
            {money(month.totals.total)}
            <ChevronDown className="ic" aria-hidden />
          </b>
        </span>
        <i className="lbar" style={{ "--p": Number(month.totals.total) / max } as CSSProperties}>
          <u />
        </i>
        <small data-testid="ledger-month-line">{countLine(sales, month.totals)}</small>
      </button>
      {open && (
        <div className="zl">
          {month.items.map((row) => (
            <button className="zr" key={row.key} data-testid="ledger-month-item" onClick={() => setItem(row)}>
              <span className="nm">
                <b>{row.item}</b>
                <small>
                  {vialCount(row.vials)}
                  {!sales && " · " + supplierSummary(row)}
                </small>
              </span>
              <span className="v">
                <b>{money(row.total)}</b>
              </span>
              <ChevronRight className="ic" aria-hidden />
            </button>
          ))}
        </div>
      )}
      <Sheet
        open={!!item}
        onOpenChange={(next) => {
          if (!next) setItem(null);
        }}
      >
        {item && (
          <SheetContent
            className="biz"
            title={item.item}
            size="auto"
            context={monthTitle(month.month, data.today) + " · " + (sales ? "Sales" : "Purchases")}
            footer={
              <SheetClose className="zp" aria-pressed="true">
                Done
              </SheetClose>
            }
          >
            <div className="mx-2">
              <p className="zld">
                {vialCount(item.vials)} · {money(item.total)}
              </p>
              <MonthEntries item={item} data={data} />
            </div>
          </SheetContent>
        )}
      </Sheet>
    </section>
  );
}

/** An item's entries in a month, read when it's opened. */
function MonthEntries({ item, data }: { item: MonthItem; data: LedgerData }) {
  const range = monthRange(item.month, data.view.range);
  const query = new URLSearchParams({ tab: data.view.tab, from: range.from, to: range.to, item: item.itemId });
  if (data.view.seller) query.set("seller", data.view.seller);
  const [load, retry] = useJson<LedgerSale[] | LedgerPurchase[]>(`/admin/records/ledger-entries?${query}`);
  if (!load || load.status === "loading") {
    return (
      <div className="px-4 pb-3" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-12 rounded-[12px]" />
      </div>
    );
  }
  if (load.status === "error") {
    return (
      <p className="px-4 pb-3 text-[14px] text-missed" role="alert">
        Couldn&apos;t load these entries.{" "}
        <button type="button" onClick={retry} className="cursor-pointer font-semibold text-signal-ink">
          Try again
        </button>
      </p>
    );
  }
  return (
    <div className="zl" data-testid="ledger-month-entries">
      {load.data.map((entry) =>
        "soldOn" in entry ? (
          <SaleButton key={entry.id} id={entry.id} filter={item.itemId} testId="ledger-month-entry">
            <span className="nm">
              <b>
                {dayShort(entry.soldOn)} · × {entry.quantity}
              </b>
              <small>{entry.buyerName}</small>
            </span>
            <span className="v">
              <b>{money(entry.revenue)}</b>
            </span>
            <ChevronRight className="ic" aria-hidden />
          </SaleButton>
        ) : (
          <PurchaseButton key={entry.id} purchase={entry} testId="ledger-month-entry">
            <span className="nm">
              <b>
                {dayShort(entry.receivedOn)} · × {entry.quantity}
              </b>
              <small>{entry.supplier || "No supplier recorded"}</small>
            </span>
            <span className="v">
              <b>{money(entry.totalCost)}</b>
            </span>
            <ChevronRight className="ic" aria-hidden />
          </PurchaseButton>
        ),
      )}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <p className="mx-5 mt-6 text-[15px] text-ink-2 laptop:mx-0" data-testid="ledger-empty">
      {text}
    </p>
  );
}
