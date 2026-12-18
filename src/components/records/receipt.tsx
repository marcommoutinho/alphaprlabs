"use client";

import { useState, type ReactNode, type CSSProperties } from "react";
import Decimal from "decimal.js";
import { Sheet, SheetClose, SheetContent } from "@/components/alpha/sheet";
import Link from "@/components/alpha/link";
import { Skeleton } from "@/components/alpha/skeleton";
import { STOCK_HREF } from "@/components/business/frame";
import { money } from "@/lib/alpha/format";
import { formatDate } from "@/lib/format";
import { allocationSummary } from "@/lib/inventory/screens";
import { sellerLine } from "@/lib/inventory/seller-screens";
import type { SaleRecord, BuyerAccount } from "@/lib/inventory/service";
import { usd } from "@/lib/records/forms";
import { type LedgerPurchase, NO_SUPPLIER, rateLabel } from "@/lib/records/ledger";
import { LinkSaleSheet } from "./link-sheet";
import { useJson } from "./parts";

type Line = Pick<SaleRecord, "id" | "stockItemId" | "quantity" | "unitPrice" | "revenue" | "grossProfit"> & { item: string };
type Receipt = Pick<
  SaleRecord,
  "id" | "buyerName" | "buyerType" | "originalBuyerName" | "sellerName" | "soldOn" | "revenue" | "cost" | "grossProfit"
> & {
  items: Line[];
  allocations: { quantity: number; unitCost: string }[];
  accounts: BuyerAccount[];
};

export function Total({ amount, unit = false }: { amount: string; unit?: boolean }) {
  const text = money(amount);
  return (
    <p className="bbig lf" style={{ "--length": text.length + (unit ? 2 : 0) } as CSSProperties}>
      <strong>{text}</strong>
      {unit && <small>CAD</small>}
    </p>
  );
}

export function SaleButton({ id, filter, children, testId }: { id: string; filter?: string | null; children: ReactNode; testId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="zr" onClick={() => setOpen(true)} data-testid={testId} aria-haspopup="dialog">
        {children}
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        {open && <SaleReceipt id={id} filter={filter} close={() => setOpen(false)} />}
      </Sheet>
    </>
  );
}

function SaleReceipt({ id, filter, close }: { id: string; filter?: string | null; close: () => void }) {
  const [load, retry] = useJson<Receipt>("/admin/records/receipt?sale=" + encodeURIComponent(id));
  const sale = load?.status === "ready" ? load.data : null;
  return (
    <SheetContent
      title={sale?.buyerName || "Sale"}
      context={sale ? "Sale · " + formatDate(sale.soldOn) : undefined}
      size="auto"
      className="biz"
      footer={
        <>
          {sale && <ReceiptLink sale={sale} onLinked={close} />}
          <SheetClose className="zp" aria-pressed="true">
            Done
          </SheetClose>
        </>
      }
    >
      {sale ? (
        <SaleDetails sale={sale} filter={filter} />
      ) : load?.status === "error" ? (
        <p role="alert">
          Couldn&apos;t load these entries.{" "}
          <button className="zp" onClick={retry}>
            Try again
          </button>
        </p>
      ) : (
        <Skeleton className="h-24" aria-label="Loading" />
      )}
    </SheetContent>
  );
}

export function SaleDetails({ sale, filter }: { sale: Receipt; filter?: string | null }) {
  const share = sale && sale.items.length > 1 ? sale.items.find((line) => line.stockItemId === filter) : null;
  return (
    <div className="mx-2" data-testid="sale-receipt">
      <p className="zld">
        <span data-testid="sale-buyer">
          {sale.buyerType === "outside"
            ? "Outside buyer"
            : sale.originalBuyerName
              ? "Account · recorded as " + sale.originalBuyerName
              : "Account"}
        </span>{" "}
        · <span data-testid="sale-seller">{sellerLine(sale)}</span>
      </p>
      <Total amount={sale.revenue} unit />
      <div className="brb mt-3.5">
        {sale.items.map((item) => (
          <p key={item.id} data-testid="receipt-item" className={share === item ? "t" : undefined}>
            <span>
              {item.item} · {item.quantity} × {money(item.unitPrice)}
            </span>
            <span>{money(item.revenue)}</span>
          </p>
        ))}
        <p>
          <span>Cost</span>
          <span>{money("-" + sale.cost)}</span>
        </p>
        <p className="t">
          <span>Gross profit</span>
          <span className={Number(sale.grossProfit) < 0 ? "m" : undefined}>{money(sale.grossProfit)}</span>
        </p>
      </div>
      {share && (
        <p className="zfn" data-testid="sale-share">
          {share.item} · {money(share.revenue)} · Gross profit {money(share.grossProfit)}
        </p>
      )}
      <p className="zfn">Cost {allocationSummary(sale.allocations)} · cost locked</p>
    </div>
  );
}

export function ReceiptLink({ sale, onLinked }: { sale: Receipt; onLinked: () => void }) {
  if (sale.buyerType !== "outside" || !sale.accounts.length) return null;
  return <LinkSaleSheet saleId={sale.id} buyerName={sale.buyerName} accounts={sale.accounts} onLinked={onLinked} />;
}

export function PurchaseButton({ purchase: p, children, testId }: { purchase: LedgerPurchase; children: ReactNode; testId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="zr" onClick={() => setOpen(true)} data-testid={testId} aria-haspopup="dialog">
        {children}
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          title={p.item}
          context={"Purchase · " + formatDate(p.receivedOn)}
          size="auto"
          className="biz"
          footer={
            <>
              <Link href={STOCK_HREF + "/" + p.itemId} className="zp whitespace-normal">
                Purchases and sales
              </Link>
              <SheetClose className="zp" aria-pressed="true">
                Done
              </SheetClose>
            </>
          }
        >
          <div className="mx-2" data-testid="purchase-receipt">
            <p className="zld">{p.supplier ?? NO_SUPPLIER}</p>
            <Total amount={p.totalCost} unit />
            <div className="brb mt-3.5">
              <p>
                <span>Vials received</span>
                <span>{p.quantity}</span>
              </p>
              {p.usdUnitCost && (
                <>
                  <p>
                    <span>In USD</span>
                    <span>
                      {p.quantity} × {usd(p.usdUnitCost)} = {usd(new Decimal(p.usdUnitCost).times(p.quantity))}
                    </span>
                  </p>
                  <p>
                    <span>Bank of Canada rate {p.fxRateDate && " · " + formatDate(p.fxRateDate)}</span>
                    <span>{rateLabel(p)}</span>
                  </p>
                </>
              )}
              <p>
                <span>Per vial in CAD</span>
                <span>{money(p.unitCost)}</span>
              </p>
              <p className="t">
                <span>Total cost</span>
                <span>{money(p.totalCost)}</span>
              </p>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
