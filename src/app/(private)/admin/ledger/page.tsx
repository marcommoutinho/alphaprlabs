import { LedgerScreen, type LedgerData } from "@/components/records/ledger-screen";
import { OpenRecordFromUrl } from "@/components/records/record-provider";
import { requireAdmin } from "@/lib/auth/session";
import { redistributions } from "@/lib/business/cash-service";
import { listStock } from "@/lib/inventory/service";
import { businessToday } from "@/lib/inventory/screens";
import { sellerRowEmail } from "@/lib/inventory/seller-screens";
import { listSellerTotals } from "@/lib/inventory/sellers";
import { recordKindOf } from "@/lib/records/forms";
import { ledgerHref, NO_SELLER, readLedgerView } from "@/lib/records/ledger";
import { ledgerMonthItems, ledgerPurchases, ledgerSales } from "@/lib/records/ledger-service";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Ledger · Alpha PR Labs" };

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

export default async function LedgerPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const today = businessToday();
  const view = readLedgerView(params, today);
  await requireAdmin(ledgerHref(view));
  const db = await createClient();
  const filter = { ...view.range, seller: view.seller, item: view.item };

  const [sellerTotals, entries, months, stock, history] = await Promise.all([
    listSellerTotals(db, { from: view.range.from, to: view.range.to, stockItemId: view.item }),
    view.group === "day" ? (view.tab === "sales" ? ledgerSales(db, filter) : ledgerPurchases(db, filter)) : Promise.resolve(null),
    view.group === "month" ? ledgerMonthItems(db, view.tab, filter) : Promise.resolve(null),
    listStock(db),
    redistributions(db, view.range),
  ]);

  const sellers = sellerTotals.map((row) => ({
    key: row.sellerId ?? NO_SELLER,
    name: row.sellerName,
    email: sellerRowEmail(row, sellerTotals),
    vials: row.vials,
    revenue: row.revenue,
    cost: row.cost,
    grossProfit: row.grossProfit,
  }));
  const data: LedgerData = {
    history,
    today,
    view,
    sellers,
    stock: stock.map(({ id, label }) => ({ id, label })),
    itemLabel: stock.find((item) => item.id === view.item)?.label ?? null,
    entries,
    months,
  };
  const record = recordKindOf(params.record);
  return (
    <>
      <LedgerScreen data={data} />
      <OpenRecordFromUrl kind={record} itemId={typeof params.recordItem === "string" ? params.recordItem : null} />
    </>
  );
}
