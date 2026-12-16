import { Suspense } from "react";
import { OverviewScreen } from "@/components/business/overview-screen";
import { OverviewSkeleton } from "@/components/business/overview-skeleton";
import { requireAdmin } from "@/lib/auth/session";
import { loadCash } from "@/lib/business/cash-service";
import { loadOverview } from "@/lib/business/load";
import { periodQuery, readPeriod, type Period } from "@/lib/business/period";
import { businessToday } from "@/lib/inventory/screens";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Business · Alpha PR Labs" };

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

/**
 * A1 / A2 Business overview and A13 / D9 12 months (admins only; every read
 * is also checked in the database). `?range=week|12m`, or `?from=&to=` for a
 * custom range; this month to date by default. Dates are business dates in
 * America/Toronto; all figures are CAD.
 *
 * The skeleton is this page's own Suspense fallback, keyed by the period, not
 * a loading.tsx. The route's loading boundary stays on screen across a period
 * change, and under it Next.js 16.2 (React 19.3 canary) sometimes never
 * committed the new period: a tap on Week or 12 months fetched the page, then
 * React stayed suspended until another tap (about 1 in 20 under load). Keyed,
 * each period mounts a fresh boundary that may show its skeleton: 0 in 200.
 */
export default async function BusinessPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const today = businessToday();
  const period = readPeriod({ range: params.range, from: params.from, to: params.to }, today);
  const query = periodQuery(period);
  return (
    <Suspense key={query} fallback={<OverviewSkeleton />}>
      <Overview period={period} query={query} today={today} />
    </Suspense>
  );
}

async function Overview({ period, query, today }: { period: Period; query: string; today: string }) {
  const admin = await requireAdmin(`/admin/business${query ? `?${query}` : ""}`);
  const db = await createClient();
  const [data, cash] = await Promise.all([loadOverview(db, period, today), loadCash(db)]);
  return <OverviewScreen data={data} cash={cash} period={period} today={today} admin={{ name: admin.name }} />;
}
