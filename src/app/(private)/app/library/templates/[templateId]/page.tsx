import { ChevronLeft, TriangleAlert } from "lucide-react";
import { notFound } from "next/navigation";

import Link from "@/components/alpha/link";

import { Notice } from "@/components/alpha/notice";
import { Tag } from "@/components/alpha/tag";

import { requireResearcher } from "@/lib/auth/session";
import { TEMPLATE_NOTICE } from "@/lib/auth/terms";
import { getResearchTemplate } from "@/lib/library/research";
import { phaseText, phaseWhen, TEMPLATE_INTRO, templateDays, WITHDRAWN_NOTE, withdrawnNotice } from "@/lib/library/research-view";
import { createClient } from "@/lib/supabase/server";

type Params = Promise<{ templateId: string }>;

/**
 * A supplied template: what a copy would receive, and
 * "Use as starting point" into the builder. Not blocked by a peptide no
 * longer offered (Marco, 2026-09-26): the copy keeps it, and it shows here
 * by name with the builder's note, and a notice at the top names every
 * such peptide (Marco, 2026-09-26). Templates are browsed from Cycles ›
 * Templates.
 */
export default async function TemplatePage({ params }: { params: Params }) {
  const { templateId } = await params;
  await requireResearcher(`/app/library/templates/${encodeURIComponent(templateId)}`);
  const db = await createClient();
  const template = await getResearchTemplate(db, templateId);
  if (!template) notFound();
  const peptides = new Map(template.peptides.map((peptide) => [peptide.id, peptide]));
  const days = templateDays(template);
  const notice = withdrawnNotice(template, peptides);

  return (
    <main className="signal-research zs">
      <nav aria-label="Template" className="zb">
        <Link href="/app/cycles/templates" className="bk">
          <ChevronLeft size={18} aria-hidden />
          Templates
        </Link>
      </nav>
      <header>
        <div className="kk">
          <span>Template</span>
          <span>
            {days} {days === 1 ? "day" : "days"}
          </span>
        </div>
        <h1 className="zh mt-2">{template.name}</h1>
        <p className="zld">{TEMPLATE_INTRO}</p>
      </header>
      <Notice className="mt-4" testId="template-reference-notice">
        {TEMPLATE_NOTICE}
      </Notice>
      {notice ? (
        <p
          role="note"
          className="mx-3 mt-2 flex gap-2.5 rounded-[18px] bg-low-tint px-4 py-3 text-[14px] leading-5 text-ink"
          data-testid="template-withdrawn-notice"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-low" aria-hidden />
          <span>{notice}</span>
        </p>
      ) : null}
      {days > 0 ? (
        <section className="zc mt-[18px]" aria-hidden="true">
          {template.plans.map((plan) => (
            <div className="zlane" key={plan.peptideId}>
              <b>{peptides.get(plan.peptideId)?.name ?? "Unknown peptide"}</b>
              <div className="zpb relative">
                {plan.phases.map((phase) => (
                  <i
                    key={phase.offset}
                    className={phase.kind === "break" ? "o" : undefined}
                    style={{
                      position: "absolute",
                      height: "100%",
                      left: (phase.offset / days) * 100 + "%",
                      width: "calc(" + (phase.len / days) * 100 + "% - 2px)",
                    }}
                  />
                ))}
              </div>
            </div>
          ))}
          <div className="zax">
            <span>Day 1</span>
            <span>Day {days}</span>
          </div>
        </section>
      ) : null}
      {template.plans.map((plan) => {
        const peptide = peptides.get(plan.peptideId);
        return (
          <section key={plan.peptideId} data-testid="template-plan">
            <h2 className="kk zg">
              <span>{peptide?.name ?? "Unknown peptide"}</span>
              {peptide && !peptide.available ? <Tag tone="outline">{WITHDRAWN_NOTE}</Tag> : null}
            </h2>
            <div className="zl">
              {plan.phases.map((phase) => (
                <div key={phase.offset} className="zr">
                  <span className="nm">
                    <b>{phaseWhen(phase)}</b>
                    <small>{phaseText(phase)}</small>
                  </span>
                </div>
              ))}
            </div>
          </section>
        );
      })}
      {template.guidance ? (
        <section>
          <h2 className="kk zg">Guidance</h2>
          <p className="zld whitespace-pre-line">{template.guidance}</p>
        </section>
      ) : null}
      <Link href={"/app/cycles/new?template=" + template.id} className="zx">
        Use as starting point
      </Link>
    </main>
  );
}
