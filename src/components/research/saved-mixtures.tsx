import { ChevronRight } from "lucide-react";
import Link from "@/components/alpha/link";
import { Button } from "@/components/alpha/button";
import type { LinkablePlan } from "@/lib/mixtures/plans";
import { type Mixture, mixtureDetail, mixtureLabel, NO_MIXTURES } from "@/lib/mixtures/rules";

/** R7 "Saved mixtures": each with its concentration, spacing and use, Load and Delete (a grouped list, §7.5). */
export function SavedMixtures({
  mixtures,
  plans,
  trackedVials,
  nameOf,
  busy,
  onLoad,
  onDelete,
}: {
  mixtures: Mixture[];
  plans: LinkablePlan[];
  trackedVials: Record<string, string>;
  nameOf: (peptideId: string) => string;
  busy: boolean;
  onLoad: (mixture: Mixture) => void;
  onDelete: (mixture: Mixture) => void;
}) {
  return (
    <section aria-labelledby="saved-mixtures" className="zg">
      <div className="flex items-center justify-between gap-3">
        <h2 id="saved-mixtures" className="kk">
          Saved mixtures
        </h2>
        <Link href="/app/supplies" className="flex shrink-0 items-center text-[15px] font-semibold text-signal-ink">
          Personal supplies
          <ChevronRight className="size-4" aria-hidden />
        </Link>
      </div>
      {mixtures.length === 0 ? (
        <p className="zld">{NO_MIXTURES}</p>
      ) : (
        <div className="zl">
          {mixtures.map((mixture) => {
            const usedBy = plans.filter((plan) => plan.mixtureId === mixture.id).map((plan) => plan.cycleName);
            return (
              <div key={mixture.id} className="zr flex-wrap" data-testid="saved-mixture">
                <div className="nm">
                  <b>{mixtureLabel(nameOf(mixture.peptideId), mixture.setup)}</b>
                  <small>{mixtureDetail(mixture.setup, usedBy, trackedVials[mixture.id])}</small>
                </div>
                <div className="flex shrink-0 flex-col gap-2">
                  <Button className="zp" variant="soft" size="sm" onClick={() => onLoad(mixture)}>
                    Load
                  </Button>
                  <Button className="zp" variant="outline" size="sm" disabled={busy} needsConnection onClick={() => onDelete(mixture)}>
                    Delete
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
