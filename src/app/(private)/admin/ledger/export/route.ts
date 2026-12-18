import type { NextRequest } from "next/server";
import { readLedgerView, unitCostLabel, rateLabel } from "@/lib/records/ledger";
import { ledgerPurchases, ledgerSales } from "@/lib/records/ledger-service";
import { businessToday } from "@/lib/inventory/screens";
import { createClient } from "@/lib/supabase/server";
import { CSV_TYPE, csvText, csvField } from "@/lib/progress/csv";
import { adminOr403, json, noStore } from "../../records/respond";

// One row per matching line, so filtering to a strength exports its own totals.
export async function GET(request: NextRequest): Promise<Response> {
  const auth = await adminOr403();
  if ("denied" in auth) return auth.denied;
  const params = Object.fromEntries(request.nextUrl.searchParams);
  const view = readLedgerView(params, businessToday());
  if ((params.item && !view.item) || (params.seller && !view.seller) || ((params.from || params.to) && !view.custom))
    return json({ error: "invalid" }, 400);
  const filter = { ...view.range, seller: view.seller, item: view.item };
  try {
    const db = await createClient();
    const rows: string[] = [];
    if (view.tab === "sales") {
      rows.push("Sold,Item,Vials,Seller,Buyer,Price,Revenue,Gross profit");
      for (const sale of await ledgerSales(db, filter)) {
        for (const item of sale.items ?? [sale]) {
          rows.push(
            [
              item.soldOn,
              csvText(item.item),
              item.quantity,
              csvText(item.sellerName ?? "Seller not recorded"),
              csvText(item.buyerName),
              item.unitPrice,
              item.revenue,
              item.grossProfit,
            ].join(","),
          );
        }
      }
    } else {
      rows.push("Received,Item,Vials,Unit cost,Rate,Total CAD");
      for (const item of await ledgerPurchases(db, filter)) {
        rows.push(
          [item.receivedOn, csvText(item.item), item.quantity, csvField(unitCostLabel(item)), rateLabel(item), item.totalCost].join(","),
        );
      }
    }
    return new Response("\ufeff" + rows.join("\r\n") + "\r\n", {
      headers: {
        ...noStore,
        "Content-Type": CSV_TYPE,
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": 'attachment; filename="alpha-' + view.tab + "_" + view.range.from + "_to_" + view.range.to + '.csv"',
      },
    });
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}
