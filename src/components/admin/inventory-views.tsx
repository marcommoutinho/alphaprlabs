import Link from "@/components/alpha/link";
import { Button } from "@/components/alpha/button";
import type { CSSProperties } from "react";
import type { StockLevel } from "@/lib/business/service";
import { ItemLevel } from "@/components/business/stock-screen";
import { BackBar } from "@/components/alpha/back-bar";
import { SIGNAL_MAIN, OUTSIDE_HREF, STOCK_HREF } from "@/components/business/frame";
import { SaleButton } from "@/components/records/receipt";
import { money } from "@/lib/alpha/format";
import { ChevronRight } from "lucide-react";
import { RecordButton } from "@/components/records/record-provider";
import { formatCurrency, formatDate } from "@/lib/format";
import {
  lotNote,
  NO_PURCHASES,
  NO_SALES,
  PURCHASES_CAPTION,
  SALES_CAPTION,
  stockSalesTruncatedNote,
  usdConversionLine,
  vials,
} from "@/lib/inventory/screens";
import { OUTSIDE_LINK_NOTE, OUTSIDE_TITLE } from "@/lib/inventory/seller-screens";
import type { StockItemDetail } from "@/lib/inventory/service";
import { cn } from "@/lib/utils";

/** A4 Stock item: on hand, its purchase lots (FIFO order) and its sales (newest first). */
export function StockItemView({ detail, level }: { level: StockLevel; detail: StockItemDetail }) {
  const { item, lots, sales } = detail;
  return (
    <main className={SIGNAL_MAIN} data-testid="stock-item">
      <BackBar href={STOCK_HREF} label="Stock" />
      <div className="kk">
        <span>Stock item</span>
      </div>
      <h1 className="zh mt-1">{item.label}</h1>
      <ItemLevel item={level} />
      <div className="zab">
        {level.onHand > 0 ? (
          <RecordButton kind="sale" itemId={item.id} className="zx">
            Record sale
          </RecordButton>
        ) : (
          <Button className="zx" disabled>
            Record sale
          </Button>
        )}
        <RecordButton kind="purchase" itemId={item.id} className="zx q">
          Record purchase
        </RecordButton>
      </div>

      <div className="mt-7 grid gap-7 laptop:grid-cols-2 laptop:gap-4">
        <section aria-labelledby="purchases-title" data-testid="purchases" className="min-w-0">
          <SectionHead id="purchases-title" title="Purchases" caption={PURCHASES_CAPTION} />
          {lots.length === 0 ? (
            <Empty>{NO_PURCHASES}</Empty>
          ) : (
            <Entries>
              {lots.map((lot) => (
                <div key={lot.id} className={cn("slt", !lot.remaining && "x")} data-testid="purchase-row">
                  <div>
                    <b>{formatDate(lot.receivedOn)}</b>
                    <span>{vials(lot.remaining)} left</span>
                  </div>
                  <span className="smt" aria-hidden style={{ "--p": lot.remaining / lot.quantity } as CSSProperties}>
                    <u />
                  </span>
                  <p>
                    {vials(lot.quantity)} at {formatCurrency(lot.unitCost)} · {formatCurrency(lot.totalCost)}
                  </p>
                  {lot.usd && (
                    <p className="c" data-testid="purchase-conversion">
                      {usdConversionLine({ unitCost: lot.unitCost, usd: lot.usd })}
                    </p>
                  )}
                  <p data-testid="lot-note">{lotNote(lot)}</p>
                </div>
              ))}
            </Entries>
          )}
        </section>
        <section aria-labelledby="sales-title" data-testid="sales" className="min-w-0">
          <SectionHead id="sales-title" title="Sales" caption={SALES_CAPTION} />
          {sales.length === 0 ? (
            <Empty>{NO_SALES}</Empty>
          ) : (
            <Entries>
              {sales.map((sale) => (
                <SaleButton key={sale.id} id={sale.id} filter={item.id} testId="sale-row">
                  <span className="nm">
                    <b>{sale.buyerName}</b>
                    <small>
                      {formatDate(sale.soldOn)} · {vials(sale.quantity)}
                      {sale.buyerType === "outside" && " · outside"}
                    </small>
                  </span>
                  <span className="v">
                    <b>{money(sale.revenue)}</b>
                  </span>
                  <ChevronRight className="ic" aria-hidden />
                </SaleButton>
              ))}
            </Entries>
          )}
          {detail.salesTruncated ? (
            <p className="mt-3 px-5 text-[13px] leading-[18px] text-ink-2 laptop:px-0">
              {stockSalesTruncatedNote(sales.length)} <OutsideBuyersLink />
            </p>
          ) : null}
        </section>
      </div>
    </main>
  );
}

function SectionHead({ id, title, caption }: { id: string; title: string; caption: string }) {
  return (
    <div className="mb-1.5">
      <h2 id={id} className="text-[20px] leading-6 font-semibold tracking-[-0.015em]">
        {title}
      </h2>
      <p className="mt-1 text-[13px] leading-[18px] text-ink-3">{caption}</p>
    </div>
  );
}

function Entries({ children }: { children: React.ReactNode }) {
  return <div className="zl">{children}</div>;
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="mx-3 mt-3 rounded-group border-[1.5px] border-dashed border-ink-3 px-4 py-4 text-[15px] leading-5 text-ink-2 laptop:mx-0">
      {children}
    </p>
  );
}

/** `Find a past outside buyer's sales to link them to an account: Outside buyers` (every one, however old). */
function OutsideBuyersLink() {
  return (
    <>
      {OUTSIDE_LINK_NOTE}{" "}
      <Link href={OUTSIDE_HREF} className="font-semibold text-signal-ink">
        {OUTSIDE_TITLE}
      </Link>
    </>
  );
}
