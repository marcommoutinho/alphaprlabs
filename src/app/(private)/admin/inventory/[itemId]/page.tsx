import { notFound } from "next/navigation";
import { StockItemView } from "@/components/admin/inventory-views";
import { requireAdmin } from "@/lib/auth/session";
import { stockLevelOf } from "@/lib/business/service";
import { businessToday } from "@/lib/inventory/screens";
import { getStockItem } from "@/lib/inventory/service";
import { createClient } from "@/lib/supabase/server";

type Params = Promise<{ itemId: string }>;

export default async function StockItemPage({ params }: { params: Params }) {
  const { itemId } = await params;
  await requireAdmin(`/admin/inventory/${encodeURIComponent(itemId)}`);
  const db = await createClient();
  const detail = await getStockItem(db, itemId);
  if (!detail) notFound();
  const level = await stockLevelOf(db, businessToday(), itemId);
  if (!level) notFound();
  return <StockItemView level={level} detail={detail} />;
}
