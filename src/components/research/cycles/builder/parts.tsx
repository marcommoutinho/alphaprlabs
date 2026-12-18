"use client";

import { Info } from "lucide-react";
import { firstIssue } from "@/lib/cycles/builder";

/**
 * R4c's validation: the first issue, plus "(+N more)", which opens the whole
 * list in order. role="alert" so a failed Continue is announced.
 */
export function Issues({ issues, open, onOpenChange }: { issues: readonly string[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const summary = firstIssue(issues);
  if (!summary) return null;
  return (
    <div role="alert" className="rounded-[14px] bg-missed-tint px-3.5 py-2.5 text-[14px] leading-5" data-testid="builder-issues">
      <p className="flex items-start gap-2">
        <Info className="mt-0.5 size-[15px] shrink-0 text-missed" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="font-semibold" data-testid="builder-issue">
            {summary.first}
          </span>
          {summary.more ? (
            <>
              {" "}
              <button type="button" className="font-semibold text-signal-ink underline-offset-2 hover:underline" aria-expanded={open} onClick={() => onOpenChange(!open)}>
                {open ? "(show less)" : summary.more}
              </button>
            </>
          ) : null}
        </span>
      </p>
      {open && issues.length > 1 ? (
        <ul className="mt-1.5 ml-[23px] list-disc pl-4 text-ink-2" aria-label="Everything to fix">
          {issues.map((issue, i) => (
            <li key={i}>{issue}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
