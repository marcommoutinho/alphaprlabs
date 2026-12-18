import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { notFound } from "next/navigation";
import Link from "@/components/alpha/link";
import { Tag } from "@/components/alpha/tag";
import { PeptideSections } from "@/components/research/library/peptide-sections";
import { RestoreGate } from "@/components/research/restore-gate";
import { requireResearcher } from "@/lib/auth/session";
import { listCycles } from "@/lib/cycles/service";
import { getPeptideForDetail, listResearchTemplates } from "@/lib/library/research";
import { type Reading, updatedLabel, yourMix } from "@/lib/library/screen";
import { listMixtures, listPersonalVials, getSupplyTracking } from "@/lib/mixtures/service";
import { createClient } from "@/lib/supabase/server";
import PeptideLoading from "./loading";

type Params = Promise<{ peptideId: string }>;

/**
 * R12 Peptide detail: company content for an entry still
 * offered, or for a withdrawn one when a cycle of the caller's own uses it
 * (opened from that cycle; Marco 2026-09-28). Anyone else, a withdrawn entry
 * is not found (it is not browsable, Marco 2026-09-26). "Your mix" shows
 * only when one of the caller's own current cycles uses the peptide: that
 * plan's saved mixture and dose through the calculator. "Add to a cycle"
 * opens the builder with the peptide checked; a withdrawn entry can't start
 * a new cycle, so it has none. Put back by back or forward, it shows the
 * loading placeholders while the server is asked again (RestoreGate).
 */
export default async function PeptidePage({ params }: { params: Params }) {
  const { peptideId } = await params;
  const person = await requireResearcher(`/app/library/peptides/${encodeURIComponent(peptideId)}`);
  const db = await createClient();
  const peptide = await getPeptideForDetail(db, person.id, peptideId);
  if (!peptide) notFound();
  const [cycles, mixtures, templates, tracking] = await Promise.all([
    listCycles(db, person.id),
    listMixtures(db, person.id),
    listResearchTemplates(db, new Map([[peptide.id, peptide]])),
    getSupplyTracking(db, person.id),
  ]);
  const mine = yourMix(peptide.id, cycles, mixtures, new Date());
  const vials = tracking ? (await listPersonalVials(db, person.id)).filter((v) => v.peptideId === peptide.id && !v.finishedAt) : [];
  const related = templates.filter((template) => template.plans.some((plan) => plan.peptideId === peptide.id));

  return (
    <RestoreGate
      id={crypto.randomUUID()}
      placeholder={<PeptideLoading />}
      failed={{ title: "Library", heading: "Couldn't load this peptide", back: { href: "/app/library", label: "Library" } }}
    >
      <main className="signal-research zs">
        <nav aria-label="Peptide" className="zb">
          <Link href="/app/library" className="bk">
            <ChevronLeft size={18} aria-hidden />
            Library
          </Link>
        </nav>
        <header>
          <div className="kk justify-between">
            <span>Library</span>
            <time>{updatedLabel(peptide.updatedAt)}</time>
          </div>
          <h1 className="zh mt-2">{peptide.name}</h1>
          {!peptide.available ? (
            <p className="zld" data-testid="peptide-withdrawn">
              <Tag tone="outline">Not offered</Tag> No longer in the library. It stays in the cycles that use it.
            </p>
          ) : null}
        </header>
        <PeptideSections peptide={peptide} />
        {mine || vials.length ? (
          <section>
            <h2 className="kk zg">
              <span>Your records</span>
            </h2>
            <div className="zl">
              {mine ? (
                <>
                  <Link className="zr" href={"/app/cycles/" + mine.cycleId}>
                    <span className="nm">
                      <b>{mine.cycleName}</b>
                    </span>
                    <ChevronRight size={18} aria-hidden />
                  </Link>
                  <div className="mt-2" data-testid="your-mix">
                    {mine.mix ? (
                      <Link className="zr" href={"/app/calculator?mixture=" + mine.mixtureId}>
                        <span className="nm">
                          <b>Your mix · {mine.mix}</b>
                          <small>{mine.syringe}</small>
                        </span>
                        <ChevronRight size={18} aria-hidden />
                      </Link>
                    ) : (
                      <p className="zld">Your dose · no mix saved. Save a mix in the cycle to see the draw.</p>
                    )}
                    <dl className="zk3">
                      <MixReading term="Strength" reading={mine.strength} />
                      <MixReading term="Your dose" reading={mine.dose} />
                      <MixReading term="Draw" reading={mine.draw} />
                    </dl>
                  </div>
                </>
              ) : null}
              {vials.map((v) => (
                <Link key={v.id} className="zr" href={"/app/supplies?vial=" + v.id}>
                  <span className="nm">
                    <b>{v.label}</b>
                  </span>
                  <span className="v">{v.strengthMg} mg</span>
                  <ChevronRight size={18} aria-hidden />
                </Link>
              ))}
            </div>
          </section>
        ) : null}
        {related.length ? (
          <section>
            <h2 className="kk zg">
              <span>Templates</span>
            </h2>
            <div className="zl">
              {related.map((template) => (
                <Link key={template.id} className="zr" href={"/app/library/templates/" + template.id}>
                  <span className="nm">
                    <b>{template.name}</b>
                  </span>
                  <ChevronRight size={18} aria-hidden />
                </Link>
              ))}
            </div>
          </section>
        ) : null}
        {peptide.available ? (
          <Link href={"/app/cycles/new?peptide=" + peptide.id} className="zx gap-1" data-testid="add-to-cycle">
            <Plus size={18} aria-hidden />
            Add to a cycle
          </Link>
        ) : null}
      </main>
    </RestoreGate>
  );
}

function MixReading({ term, reading }: { term: string; reading: Reading | null }) {
  return (
    <div>
      <dt>
        <small>{term}</small>
      </dt>
      <dd>
        {reading ? (
          <>
            <b>{reading.value}</b> <small>{reading.unit}</small>
          </>
        ) : (
          <b>—</b>
        )}
      </dd>
    </div>
  );
}
