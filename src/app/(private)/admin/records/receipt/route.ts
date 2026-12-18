import type { NextRequest } from "next/server";
import { listBuyerAccounts, listStock, RECEIPT_COLUMNS, toReceipt, type SaleRow } from "@/lib/inventory/service";
import { createClient } from "@/lib/supabase/server";
import { adminOr403, json } from "../respond";

// Filtered rows carry just one line's quantity and value. Resolve its parent on
// demand so a receipt never changes the totals of the selected item.
export async function GET(request: NextRequest): Promise<Response> {
  const auth = await adminOr403();
  if ("denied" in auth) return auth.denied;
  const sale = request.nextUrl.searchParams.get("sale");
  if (!sale || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(sale)) return json({ error: "invalid" }, 400);
  try {
    const db = await createClient();
    const parent = await db.from("business_sale_items").select("receipt_id").eq("sale_id", sale).maybeSingle();
    if (parent.error) throw parent.error;
    const row = await db
      .from("business_sales")
      .select(RECEIPT_COLUMNS)
      .eq("id", parent.data?.receipt_id ?? sale)
      .maybeSingle()
      .overrideTypes<SaleRow | null, { merge: false }>();
    if (row.error) throw row.error;
    if (!row.data) return json({ error: "missing" }, 404);
    const receipt = toReceipt(row.data);
    const [stock, accounts] = await Promise.all([listStock(db), receipt.buyerType === "outside" ? listBuyerAccounts(db) : []]);
    const labels = new Map(stock.map((s) => [s.id, s.label]));
    return json({
      id: receipt.id,
      buyerName: receipt.buyerName,
      buyerType: receipt.buyerType,
      originalBuyerName: receipt.originalBuyerName,
      sellerName: receipt.sellerName,
      soldOn: receipt.soldOn,
      revenue: receipt.revenue,
      cost: receipt.cost,
      grossProfit: receipt.grossProfit,
      items: (receipt.items ?? [receipt]).map(({ id, stockItemId, quantity, unitPrice, revenue, grossProfit }) => ({
        id,
        stockItemId,
        quantity,
        unitPrice,
        revenue,
        grossProfit,
        item: labels.get(stockItemId) ?? "Stock item",
      })),
      allocations: receipt.allocations.map(({ quantity, unitCost }) => ({ quantity, unitCost })),
      accounts,
    });
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}
