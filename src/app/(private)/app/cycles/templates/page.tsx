import Link from "@/components/alpha/link";
import { ChevronLeft } from "lucide-react";
import { requireResearcher } from "@/lib/auth/session";
import { TEMPLATE_NOTICE } from "@/lib/auth/terms";
import { listCyclePeptides } from "@/lib/cycles/service";
import { listResearchTemplates } from "@/lib/library/research";
import { includesWithdrawn, NO_TEMPLATES, TEMPLATE_CARD_WARNING, templateDays } from "@/lib/library/research-view";
import { createClient } from "@/lib/supabase/server";

export default async function CycleTemplatesPage() {
  await requireResearcher("/app/cycles/templates");
  const db = await createClient();
  const readable = await listCyclePeptides(db);
  const templates = await listResearchTemplates(db, new Map(readable.map((peptide) => [peptide.id, peptide])));

  return (
    <main className="signal-cycles">
      <div className="zs">
        <nav className="zb" aria-label="Templates">
          <Link href="/app/cycles" className="bk"><ChevronLeft aria-hidden />Cycles</Link>
        </nav>
        <h1 className="zh">New cycle</h1>
        <Link href="/app/cycles/new" className="zcy" style={{ marginTop: 16 }}>
          <div className="kk"><span>Custom</span></div><h2 style={{ marginBottom: 0 }}>Start blank</h2>
        </Link>
        <h2 className="zg kk">Start from a template</h2>
        <p className="zno" style={{ marginTop: 6 }}>{TEMPLATE_NOTICE}</p>
        {templates.length ? (
          <div className="mt-2.5">
            {templates.map((template) => {
              const names = new Map(template.peptides.map((peptide) => [peptide.id, peptide]));
              const days = templateDays(template);
              return (
                <Link key={template.id} href={`/app/library/templates/${template.id}`} className="ztp" data-testid="cycle-template">
                  <b>{template.name}</b>
                  <small>{days} {days === 1 ? "day" : "days"} · {template.plans.length} {template.plans.length === 1 ? "peptide" : "peptides"}</small>
                  {includesWithdrawn(template, names) && <small>{TEMPLATE_CARD_WARNING}</small>}
                  {days > 0 && template.plans.map((plan) => (
                    <span key={plan.peptideId} className="zpb relative" aria-hidden>
                      {plan.phases.map((phase) => (
                        <i key={phase.offset} className={phase.kind === "break" ? "o" : undefined}
                          style={{ position: "absolute", height: "100%", left: `${phase.offset / days * 100}%`, width: `calc(${phase.len / days * 100}% - 2px)` }} />
                      ))}
                    </span>
                  ))}
                </Link>
              );
            })}
          </div>
        ) : <div className="zem"><b>{NO_TEMPLATES}</b></div>}
      </div>
    </main>
  );
}
