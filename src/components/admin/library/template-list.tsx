import Link from "@/components/alpha/link";
import { massLabel } from "@/lib/alpha/format";
import { STATE_LABEL } from "@/lib/library/admin";
import { templateLanes, templateDays, usageLine, withdrawnLine } from "@/lib/templates/display";
import type { TemplatePeptide, TemplateRecord } from "@/lib/templates/rules";
import { cn } from "@/lib/utils";
import { NEW_TEMPLATE_PATH, templatePath } from "./library-header";

export function TemplateList({ templates, peptides }: { templates: TemplateRecord[]; peptides: TemplatePeptide[] }) {
  const byId = new Map(peptides.map((peptide) => [peptide.id, peptide]));
  if (!templates.length) {
    return (
      <div
        className="mx-3 mt-4 rounded-group border border-line bg-surface px-5 py-6 laptop:mx-0 laptop:max-w-[560px]"
        data-testid="templates-empty"
      >
        <p className="text-[17px] font-semibold">No templates yet</p>
        <p className="mt-1 text-[15px] text-ink-2">A template is a starting point researchers copy into their own cycle and adjust.</p>
        <Link href={NEW_TEMPLATE_PATH} className="mt-3 inline-block text-[15px] font-semibold text-signal-ink">
          Add a template
        </Link>
      </div>
    );
  }
  const sorted = [...templates].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || a.id.localeCompare(b.id));
  return (
    <ul className="rvl in mt-1.5" aria-label="Templates">
      {sorted.map((template) => {
        const { lanes } = templateLanes(template);
        const withdrawn = withdrawnLine(template, byId);
        const published = !!template.publishedAt;
        const days = templateDays(template);
        return (
          <li key={template.id}>
            <Link
              href={templatePath(template.id)}
              className="ltc"
              data-testid="template-card"
              data-withdrawn={withdrawn ? "" : undefined}
              data-state={published ? "published" : "draft"}
            >
              <span className={cn("lps", published ? "on" : "df")} data-testid={published ? undefined : "template-draft"}>
                <i />
                {published ? "Published" : STATE_LABEL.draft}
              </span>
              <span className="lth">
                <b>{template.name}</b>
                <strong>
                  {days} <small>{days === 1 ? "day" : "days"}</small>
                </strong>
              </span>
              {lanes.map((lane, i) => {
                const peptide = byId.get(lane.peptideId);
                const phase = template.plans[i].phases.find((p) => p.kind === "active");
                return (
                  <span className={cn("lln", !peptide?.available && "no")} key={lane.peptideId + "-" + i}>
                    <span>
                      <b>{peptide?.name ?? "Unknown"}</b>
                      {phase && (
                        <em>
                          {massLabel(phase.doseMg)} ·{" "}
                          {phase.schedule.type === "weekdays"
                            ? "Weekdays"
                            : phase.schedule.everyDays === 1
                              ? "Daily"
                              : "Every " + phase.schedule.everyDays + " days"}
                        </em>
                      )}
                    </span>
                    <span className="zpb" aria-hidden>
                      {lane.bars.map((bar) => (
                        <i
                          key={bar.from}
                          className={bar.kind === "break" ? "k" : undefined}
                          style={{ left: bar.left + "%", width: "calc(" + bar.width + "% - 2px)" }}
                        />
                      ))}
                    </span>
                  </span>
                );
              })}
              {days > 0 && (
                <span className="zax">
                  <span>1</span>
                  <span>{days}</span>
                </span>
              )}
              <small data-testid="template-usage">{usageLine(template)}</small>
              {withdrawn && (
                <small className="m" data-testid="template-withdrawn">
                  {withdrawn}
                </small>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
