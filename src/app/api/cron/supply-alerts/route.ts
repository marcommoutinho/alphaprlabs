import { cronAuthorized } from "@/lib/cron-auth";
import { defaultPushDeps } from "@/lib/push/send";
import { dispatchSupplyAlerts, supplyAlertsEnabled } from "@/lib/supplies/alert-dispatch";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!cronAuthorized(request, "supply alerts")) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!supplyAlertsEnabled()) return Response.json({ enabled: false });
  const push = defaultPushDeps();
  if (!push) return Response.json({ enabled: true, error: "push not configured" }, { status: 500 });
  try {
    const summary = await dispatchSupplyAlerts({ db: createAdminClient(), push });
    console.info("Supply alerts", summary);
    return Response.json({ enabled: true, ...summary });
  } catch {
    return Response.json({ enabled: true, error: "supply alert check failed" }, { status: 500 });
  }
}
