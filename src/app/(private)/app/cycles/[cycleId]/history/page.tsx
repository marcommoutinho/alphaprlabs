import Link from "@/components/alpha/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { shortDate } from "@/lib/alpha/format";
import { CycleHistory, HistoryRecord } from "@/components/research/cycles/history";
import { requireResearcher } from "@/lib/auth/session";
import { cycleScreen } from "@/lib/cycles/screens";
import { cycleOccurrences } from "@/lib/cycles/schedule";
import { getCycle } from "@/lib/cycles/service";
import { cycleConfirmations } from "@/lib/doses/service";
import { peptidesByIds } from "@/lib/library/research";
import { createClient } from "@/lib/supabase/server";

type Params = Promise<{ cycleId: string }>;

/**
 * R3's "See all" (D2's "All"): the cycle's whole history, newest first, the
 * owner's only. Missed doses link to their log-late sheet on Today.
 */
export default async function CycleHistoryPage({ params, searchParams }: { params: Params; searchParams: Promise<{ record?: string }> }) {
  const { cycleId } = await params;
  const person = await requireResearcher(`/app/cycles/${encodeURIComponent(cycleId)}/history`);
  const db = await createClient();
  const cycle = await getCycle(db, cycleId);
  if (!cycle || cycle.ownerId !== person.id) notFound();
  const ids = cycle.revisions.flatMap((revision) => revision.plans.map((plan) => plan.peptideId));
  const [library, confirmations] = await Promise.all([peptidesByIds(db, ids), cycleConfirmations(db, cycle.id)]);
  const screen = cycleScreen(cycle, confirmations, new Map(library.map((peptide) => [peptide.id, peptide])), new Map(), new Date());
  const back = `/app/cycles/${cycle.id}`;

  const { record } = await searchParams;
  const item = record ? screen.history.find((entry) => entry.key === record) : null;
  const slot = item?.logHref && screen.status !== "Ended"
    ? cycleOccurrences(cycle.revisions, confirmations).find((o) => o.key === item.key) : undefined;
  const history = back + "/history";
  return (
    <main className="signal-cycles">
      <div className="zs">
        <nav className="zb" aria-label="History">
          <Link href={item ? history : back} className="bk min-w-0">
            <ChevronLeft aria-hidden /><span className="truncate">{item ? "History" : cycle.name}</span>
          </Link>
        </nav>
        {item ? <HistoryRecord item={item} skip={slot && { seenScheduledAt: slot.scheduledAt, seenDoseMg: slot.doseMg }} /> : (
          <>
            <h1 className="zh">History</h1>
            <p className="zld">{cycle.name} · {shortDate(screen.dial.start)} → {shortDate(screen.dial.focus)}</p>
            <CycleHistory items={screen.history} history={history} heldDays={screen.heldDays} />
          </>
        )}
      </div>
    </main>
  );
}
