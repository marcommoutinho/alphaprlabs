import Form from "next/form";
import { ChevronRight, Search } from "lucide-react";
import Link from "@/components/alpha/link";
import { BackBar } from "@/components/alpha/back-bar";
import { SIGNAL_MAIN, LEDGER_HREF, OUTSIDE_HREF } from "@/components/business/frame";
import { LinkSaleSheet } from "@/components/records/link-sheet";
import { money, shortDate } from "@/lib/alpha/format";
import {
  OUTSIDE_EMPTY,
  OUTSIDE_SEARCH_LABEL,
  OUTSIDE_SEARCH_SUBMIT,
  OUTSIDE_SUBTITLE,
  OUTSIDE_TITLE,
  outsideBuyerLine,
  outsideNameEmpty,
  outsideNoMatch,
  sellerLine,
} from "@/lib/inventory/seller-screens";
import type { OutsideBuyer } from "@/lib/inventory/sellers";
import type { BuyerAccount, SaleRecord } from "@/lib/inventory/service";

export const OUTSIDE_PATH = OUTSIDE_HREF;
const namePath = (name: string) => `${OUTSIDE_PATH}?${new URLSearchParams({ name })}`;

/**
 * Outside buyers (Marco, 2026-09-27; restyled in design v3 for V6): every
 * outside buyer name not yet linked, however old its sales, found by name.
 * Each name opens its sales. Reached from the Ledger.
 */
export function OutsideBuyersView({ buyers, search }: { buyers: OutsideBuyer[]; search: string }) {
  return (
    <main className={SIGNAL_MAIN} data-testid="outside">
      <BackBar href={LEDGER_HREF} label="Ledger" />
      <header>
        <h1 className="zh">{OUTSIDE_TITLE}</h1>
        <p className="zld">{OUTSIDE_SUBTITLE}</p>
      </header>
      <Form action={OUTSIDE_PATH} role="search" className="bfl">
        <label className="zsr">
          <Search className="size-[18px] shrink-0" aria-hidden />
          <span className="sr-only">{OUTSIDE_SEARCH_LABEL}</span>
          <input
            name="q"
            type="search"
            autoComplete="off"
            defaultValue={search}
            placeholder="Name or reference"
            aria-label={OUTSIDE_SEARCH_LABEL}
            className="h-full min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-3"
          />
        </label>
        <button type="submit" className="zp">
          {OUTSIDE_SEARCH_SUBMIT}
        </button>
      </Form>
      {buyers.length === 0 ? (
        <p className="zld mt-5">{search.trim() ? outsideNoMatch(search) : OUTSIDE_EMPTY}</p>
      ) : (
        <div className="zl mt-2.5" data-testid="outside-buyers">
          {buyers.map((buyer) => (
            <Link key={buyer.name} href={namePath(buyer.name)} className="zr" data-testid="outside-buyer">
              <span className="nm">
                <b>{buyer.name}</b>
                <small>{outsideBuyerLine(buyer, shortDate(buyer.lastSold))}</small>
              </span>
              <span className="v">
                <b>{money(buyer.revenue)}</b>
              </span>
              <ChevronRight className="size-[18px] shrink-0 text-ink-3" aria-hidden />
            </Link>
          ))}
        </div>
      )}
    </main>
  );
}

/** One outside buyer's sales, newest first, each with "Link to account…" (and the same-name option). */
export function OutsideSalesView({
  name,
  sales,
  itemLabels,
  accounts,
}: {
  name: string;
  sales: SaleRecord[];
  itemLabels: Map<string, string>;
  accounts: BuyerAccount[];
}) {
  return (
    <main className={SIGNAL_MAIN} data-testid="outside-sales">
      <BackBar href={OUTSIDE_PATH} label={OUTSIDE_TITLE} />
      <header>
        <div className="kk">Outside buyer</div>
        <h1 className="mt-0.5 zh">{name}</h1>
        <p className="zld">{OUTSIDE_SUBTITLE}</p>
      </header>
      {sales.length === 0 ? (
        <p className="zld mt-5">{outsideNameEmpty(name)}</p>
      ) : (
        <div className="zl mt-2.5" data-testid="sales-list">
          {sales.map((sale) => (
            <div key={sale.id} className="ble" data-testid="sale-row">
              <div>
                <span>
                  <b>
                    {(sale.items ?? [sale])
                      .map((item) => (itemLabels.get(item.stockItemId) ?? "—") + " × " + item.quantity.toLocaleString("en-CA"))
                      .join(" · ")}
                  </b>
                </span>
                <span>{money(sale.revenue)}</span>
              </div>
              <p data-testid="sale-line">
                {shortDate(sale.soldOn)} · {sellerLine(sale)}
                {!sale.items && " · " + money(sale.unitPrice) + " ea"} · GP {money(sale.grossProfit)}
              </p>
              {sale.buyerType === "outside" && <LinkSaleSheet saleId={sale.id} buyerName={sale.buyerName} accounts={accounts} />}
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
