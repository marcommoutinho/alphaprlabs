"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { isOnline } from "@/components/alpha/online";
import { Button } from "@/components/alpha/button";
import { Field, TextInput } from "@/components/alpha/field";
import Link from "@/components/alpha/link";
import { Sheet, SheetContent } from "@/components/alpha/sheet";
import { Tag } from "@/components/alpha/tag";
import { ToastSlot, useAlphaToast } from "@/components/alpha/toast";
import { useRefreshWait } from "@/components/alpha/use-refresh-wait";
import { Issues } from "@/components/research/cycles/builder/parts";
import { AxisRow } from "@/components/research/cycles/lanes";
import { saveTemplateAction, type TemplateActionResult } from "@/app/(private)/admin/library/templates/actions";
import { ADMIN_TEMPLATE_CHECKLIST } from "@/lib/auth/terms";
import { barHeight } from "@/lib/cycles/geometry";
import { STATE_LINE } from "@/lib/library/admin";
import { type RecordAttempt, recordAttempt } from "@/lib/records/forms";
import type { Weekday } from "@/lib/schedule/engine";
import {
  draftPlans,
  editorMeta,
  footerNote,
  formOfRow,
  GUIDANCE_LABEL,
  laneAxis,
  newRow,
  type PhaseRow,
  rowOfPhase,
  templateLanes,
  WEEKDAY_TOGGLES,
  withdrawnNotice,
} from "@/lib/templates/display";
import { formOf, type TemplatePeptide, type TemplateRecord, validateTemplate } from "@/lib/templates/rules";
import { cn } from "@/lib/utils";
import { TEMPLATES_PATH } from "./library-header";

const SAVE_UNSURE = "Couldn't confirm it was saved. Retry sends the same save, so nothing is saved twice.";
const HATCH = "repeating-linear-gradient(135deg, var(--line) 0 1.5px, transparent 1.5px 6px)";

type DraftPlan = { key: string; peptideId: string; rows: PhaseRow[] };

let nextKey = 0;
const freshKey = () => `k${++nextKey}`;

/**
 * D7 Template editor (phone: full screen over the tab bar): name and
 * guidance, the timeline of every peptide's lane on one day axis, and a card
 * per peptide with its phases (+ Phase, + Break, Remove). Each peptide
 * appears once. A peptide no longer offered stays in a template that has it
 * and can be saved with it, but can't be added (Marco, 2026-09-26). The
 * shared validation (src/lib/templates/rules.ts) runs as it is edited; a
 * save waits until it passes. Save draft keeps a new or draft template
 * hidden from researchers; Publish (Save and publish) shows it to them;
 * Move to draft hides a published one again (Marco, 2026-09-30: the
 * template draft stage). Draft and publish run the same rules: the
 * difference is visibility only. Cycles already started from it never
 * change. A save carries a request key and the version the editor opened;
 * a save over someone else's is refused.
 */
export function TemplateEditor({ template, peptides }: { template: TemplateRecord | null; peptides: TemplatePeptide[] }) {
  const router = useRouter();
  const toast = useAlphaToast();
  const refreshWait = useRefreshWait();
  const byId = useMemo(() => new Map(peptides.map((peptide) => [peptide.id, peptide])), [peptides]);
  const kept = useMemo(() => new Set(template?.plans.map((plan) => plan.peptideId) ?? []), [template]);
  const [name, setName] = useState(template?.name ?? "");
  const [guidance, setGuidance] = useState(template?.guidance ?? "");
  const [plans, setPlans] = useState<DraftPlan[]>(() =>
    template
      ? formOf(template).plans.map((plan) => ({
          key: freshKey(),
          peptideId: plan.peptideId,
          rows: plan.phases.map((phase) => rowOfPhase(phase, freshKey())),
        }))
      : [],
  );
  const [touched, setTouched] = useState(false);
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState<"draft" | "publish" | null>(null);
  // A new template was saved but its page never came: it exists, this page doesn't know its id (see save).
  const [reloadNeeded, setReloadNeeded] = useState(false);
  const locked = saving !== null || reloadNeeded;
  const published = template?.publishedAt != null;
  const [notice, setNotice] = useState<{ message: string; changed?: boolean } | null>(null);
  const pending = useRef<RecordAttempt | null>(null);

  const form = {
    id: template?.id ?? null,
    version: template?.version ?? null,
    name,
    guidance,
    plans: plans.map((plan) => ({ peptideId: plan.peptideId, phases: plan.rows.map(formOfRow) })),
  };
  const validation = validateTemplate(form, peptides, kept);
  const issues = validation.ok ? [] : validation.errors;
  const drafted = draftPlans(plans);
  const { total, lanes } = templateLanes({ plans: drafted });
  const axis = laneAxis(lanes, total);
  const notOffered = withdrawnNotice({ plans: drafted }, byId);
  const addable = peptides
    .filter((peptide) => peptide.available && !plans.some((plan) => plan.peptideId === peptide.id))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));

  const edit = (fn: (plans: DraftPlan[]) => DraftPlan[]) => {
    setTouched(true);
    setPlans(fn);
  };
  const editRow = (planKey: string, rowKey: string, patch: Partial<PhaseRow>) =>
    edit((all) =>
      all.map((plan) =>
        plan.key !== planKey ? plan : { ...plan, rows: plan.rows.map((row) => (row.key === rowKey ? { ...row, ...patch } : row)) },
      ),
    );

  /** `publish`: the state it is left in (true published, false a draft). */
  async function save(publish: boolean) {
    // Offline, a save waits for the connection (the button is disabled; this covers Enter and keyboard submits).
    if (!isOnline()) return;
    if (reloadNeeded) return;
    setTouched(true);
    if (!validation.ok) {
      setIssuesOpen(true);
      return;
    }
    const submission = { ...form, publish };
    const attempt = recordAttempt(pending.current, submission, () => crypto.randomUUID());
    pending.current = attempt;
    setSaving(publish ? "publish" : "draft");
    setNotice(null);
    let result: TemplateActionResult;
    try {
      result = await saveTemplateAction({ ...submission, requestKey: attempt.key });
    } catch {
      result = { error: SAVE_UNSURE, unsure: true };
    }
    if (result.saved) {
      // Keep the editor inert until the list opens. Give up after the bounded
      // refresh wait, keeping a new entry locked to prevent a duplicate save.
      pending.current = null;
      toast.success({ message: result.toast ?? "Template saved." });
      refreshWait.start({
        lead: "Saved.",
        load: () => router.push(TEMPLATES_PATH),
        reloadTo: TEMPLATES_PATH,
        onGiveUp: () => {
          setSaving(null);
          // A new template: saving this form again would add a second one. It stays locked; Reload opens the saved template.
          if (!template) setReloadNeeded(true);
        },
      });
      return;
    }
    setSaving(null);
    if (result.unsure) {
      toast.error({ message: result.error ?? SAVE_UNSURE, action: { label: "Retry", onAction: () => void save(publish) } });
      return;
    }
    pending.current = null;
    if (result.gone) {
      toast.error({ message: result.error ?? "This template no longer exists." });
      router.push(TEMPLATES_PATH);
      return;
    }
    setNotice({ message: result.error ?? "This template could not be saved.", changed: result.changed });
  }

  const title = name.trim() || template?.name || "New template";
  const note = footerNote(template);

  return (
    <div
      className="fixed inset-0 z-[60] mx-auto flex max-w-[430px] flex-col bg-paper pt-[env(safe-area-inset-top)]"
      data-testid="template-editor"
      data-state={template ? (published ? "published" : "draft") : "new"}
    >
      <div className="zb px-5">
        <Link href={TEMPLATES_PATH} className="text-signal-ink">
          Cancel
        </Link>
      </div>
      <div className="zs nn min-h-0 flex-1 overflow-y-auto overscroll-contain" inert={locked}>
        <header>
          {published ? null : (
            <div className="kk w" data-testid="template-state-line">
              {template ? STATE_LINE.draft : "New · not visible to researchers until published"}
            </div>
          )}
          <h1 className="zh mt-1">{title}</h1>
          {template ? (
            <div className="kk mt-2" data-testid="template-meta">
              {editorMeta(template)}
            </div>
          ) : null}
        </header>

        <div className="flex flex-col gap-3.5 pt-3.5">
          <Field label="Name">
            <TextInput
              compact
              value={name}
              onChange={(event) => {
                setTouched(true);
                setName(event.currentTarget.value);
              }}
              autoComplete="off"
              className="bg-surface"
              data-testid="template-name"
            />
          </Field>
          <div className="flex flex-col gap-2.5">
            <Field label={GUIDANCE_LABEL} optional>
              <TextInput
                compact
                value={guidance}
                onChange={(event) => setGuidance(event.currentTarget.value)}
                autoComplete="off"
                data-testid="template-guidance"
              />
            </Field>
            <div className="zno" data-testid="template-writing-rules">
              <p className="font-semibold text-ink">{ADMIN_TEMPLATE_CHECKLIST.title}</p>
              <ul>
                {ADMIN_TEMPLATE_CHECKLIST.items.map((item) => (
                  <li key={item} className="mt-0.5">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        {plans.length ? (
          <section aria-label="Timeline" className="zc mt-4" data-testid="template-timeline">
            <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-x-4 gap-y-2.5">
              <span />
              <AxisRow labels={axis} />
              {plans.map((plan, i) => {
                const lane = lanes[i];
                const peptide = byId.get(plan.peptideId);
                return (
                  <span key={plan.key} className="contents">
                    <span className={cn("truncate text-[14px] font-semibold", !peptide?.available && "text-ink-2")}>
                      {peptide?.name ?? "Unknown peptide"}
                    </span>
                    <span className="relative h-[22px]" aria-hidden>
                      {lane?.bars.map((bar, j) => (
                        <i
                          key={j}
                          className={cn("absolute bottom-0 rounded-[6px]", bar.kind === "active" ? "bg-ink" : "border border-ink-3")}
                          style={{
                            left: `${bar.left}%`,
                            width: `max(3px, calc(${bar.width}% - 3px))`,
                            height: barHeight(bar, { min: 12, max: 22, equal: 22 }),
                            ...(bar.kind === "break" ? { background: HATCH } : {}),
                          }}
                        />
                      ))}
                    </span>
                  </span>
                );
              })}
            </div>
          </section>
        ) : null}

        {notOffered ? (
          <p className="zer mt-3" data-testid="template-withdrawn-notice">
            {notOffered}
          </p>
        ) : null}

        <div className="flex flex-col pb-6">
          {plans.map((plan) => (
            <PeptideCard
              key={plan.key}
              plan={plan}
              peptide={byId.get(plan.peptideId)}
              onAdd={(kind) =>
                edit((all) => all.map((p) => (p.key === plan.key ? { ...p, rows: [...p.rows, newRow(kind, p.rows, freshKey())] } : p)))
              }
              onRemove={() => edit((all) => all.filter((p) => p.key !== plan.key))}
              onRemoveRow={(rowKey) =>
                edit((all) => all.map((p) => (p.key === plan.key ? { ...p, rows: p.rows.filter((row) => row.key !== rowKey) } : p)))
              }
              onEditRow={(rowKey, patch) => editRow(plan.key, rowKey, patch)}
            />
          ))}
          {plans.length === 0 ? (
            <div className="rounded-group border border-dashed border-ink-3 px-5 py-6 text-center">
              <p className="text-[15px] text-ink-2">Add the peptides researchers start with. Each one gets its own phases.</p>
            </div>
          ) : null}
          <Button variant="outline" size="md" className="bad" onClick={() => setPicking(true)} data-testid="add-peptide-phone">
            + Add peptide
          </Button>
        </div>
      </div>

      <ToastSlot open footer />
      <footer className="flex-none border-t border-line bg-paper px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
        {touched && issues.length ? (
          <div className="mb-3">
            <Issues issues={issues} open={issuesOpen} onOpenChange={setIssuesOpen} />
          </div>
        ) : null}
        {reloadNeeded ? (
          <p role="status" className="mb-3 text-[14px] font-medium text-ink-2" data-testid="template-reload-note">
            Saved. Reload to open it and keep editing.
          </p>
        ) : null}
        {notice ? (
          <div role="alert" className="mb-3 flex items-center gap-3 text-[14px] font-medium text-missed" data-testid="template-notice">
            <span className="min-w-0 flex-1">{notice.message}</span>
            {notice.changed ? (
              <Button variant="outline" size="sm" className="h-9 text-[14px]" onClick={() => router.refresh()}>
                Load latest
              </Button>
            ) : null}
          </div>
        ) : null}
        <div className="flex items-center gap-2">
          <Button
            needsConnection
            variant="outline"
            size="lg"
            className="min-w-0 flex-1 whitespace-normal px-2 text-sm"
            disabled={locked || (touched && !validation.ok)}
            saving={saving === "draft"}
            onClick={() => void save(false)}
            data-testid={published ? "move-to-draft" : "save-draft"}
          >
            {published ? "Move to draft" : "Save draft"}
          </Button>
          <Button
            needsConnection
            variant="ink"
            size="lg"
            className="min-w-0 flex-1 whitespace-normal px-2 text-sm"
            disabled={locked || (touched && !validation.ok)}
            saving={saving === "publish"}
            onClick={() => void save(true)}
            data-testid="save-publish"
          >
            Save and publish
          </Button>
        </div>
        {note ? (
          <p className="zfn" data-testid="template-footer-note">
            {note}
          </p>
        ) : null}
      </footer>

      <Sheet open={picking} onOpenChange={setPicking}>
        <SheetContent title="Add a peptide" className="biz" context="Offered peptides not in this template" size="auto">
          <div className="px-3 pb-[calc(16px+env(safe-area-inset-bottom))]">
            {addable.length ? (
              <ul className="divide-y divide-line overflow-hidden rounded-group border border-line bg-surface" data-testid="peptide-picker">
                {addable.map((peptide) => (
                  <li key={peptide.id}>
                    <button
                      type="button"
                      className="flex h-[52px] w-full items-center px-4 text-left text-base font-semibold"
                      onClick={() => {
                        edit((all) => [...all, { key: freshKey(), peptideId: peptide.id, rows: [newRow("active", [], freshKey())] }]);
                        setPicking(false);
                      }}
                    >
                      {peptide.name}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-2 text-[15px] text-ink-2">Every offered peptide is already in this template.</p>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function PeptideCard({
  plan,
  peptide,
  onAdd,
  onRemove,
  onRemoveRow,
  onEditRow,
}: {
  plan: DraftPlan;
  peptide: TemplatePeptide | undefined;
  onAdd: (kind: "active" | "break") => void;
  onRemove: () => void;
  onRemoveRow: (rowKey: string) => void;
  onEditRow: (rowKey: string, patch: Partial<PhaseRow>) => void;
}) {
  const name = peptide?.name ?? "Unknown peptide";
  return (
    <section aria-label={name} className="zbp" data-testid="template-peptide">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold">
          {name}
          {peptide?.available ? null : <Tag tone="outline">Not offered</Tag>}
        </h3>
        <span className="bchs">
          <button type="button" className="zp" onClick={() => onAdd("active")} data-testid="add-phase">
            + Phase
          </button>
          <button type="button" className="zp" onClick={() => onAdd("break")} data-testid="add-break">
            + Break
          </button>
          <button type="button" className="zp d" onClick={onRemove} data-testid="remove-peptide">
            Remove
          </button>
        </span>
      </div>
      {plan.rows.length === 0 ? <p className="py-3 text-[14px] text-ink-2">No phases yet. Add one.</p> : null}
      {plan.rows.map((row, i) => (
        <PhaseRowView
          key={row.key}
          row={row}
          index={i}
          peptide={name}
          onChange={(patch) => onEditRow(row.key, patch)}
          onRemove={() => onRemoveRow(row.key)}
        />
      ))}
    </section>
  );
}

function PhaseRowView({
  row,
  index,
  peptide,
  onChange,
  onRemove,
}: {
  row: PhaseRow;
  index: number;
  peptide: string;
  onChange: (patch: Partial<PhaseRow>) => void;
  onRemove: () => void;
}) {
  const label = `${peptide}, phase ${index + 1}`;
  const active = row.kind === "active";
  const toggleDay = (day: Weekday) =>
    onChange({
      days: row.days.includes(day) ? row.days.filter((d) => d !== day) : [...row.days, day].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)),
    });
  return (
    <div role="group" aria-label={label} className="zphs" data-testid="phase-row" data-kind={row.kind}>
      <div className="r1">
        <b>{active ? "Active" : "Break"}</b>
        <button type="button" aria-label={"Remove " + label} onClick={onRemove} className="zi" data-testid="remove-phase">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <div className="r2">
        <label className="zf">
          <span>First day</span>
          <input
            aria-label={label + ": first day"}
            inputMode="numeric"
            value={row.from}
            onChange={(e) => onChange({ from: e.currentTarget.value })}
            data-testid="phase-from"
          />
        </label>
        <label className="zf">
          <span>Last day</span>
          <input
            aria-label={label + ": last day"}
            inputMode="numeric"
            value={row.to}
            onChange={(e) => onChange({ to: e.currentTarget.value })}
            data-testid="phase-to"
          />
        </label>
        {active && (
          <>
            <label className="zf">
              <span>Dose</span>
              <input
                aria-label={label + ": dose"}
                inputMode="decimal"
                value={row.amount}
                placeholder="250"
                onChange={(e) => onChange({ amount: e.currentTarget.value })}
                data-testid="phase-dose"
              />
            </label>
            <label className="zf">
              <span>Time</span>
              <input
                type="time"
                aria-label={label + ": time"}
                value={row.time}
                onChange={(e) => onChange({ time: e.currentTarget.value })}
                data-testid="phase-time"
              />
            </label>
          </>
        )}
      </div>
      {active && (
        <>
          <div role="group" aria-label={label + ": dose unit"} className="zq mt-2" data-testid="phase-unit">
            {(["mcg", "mg"] as const).map((unit) => (
              <button type="button" key={unit} aria-pressed={row.unit === unit} onClick={() => onChange({ unit })}>
                {unit}
              </button>
            ))}
          </div>
          <div className="kk mt-3 mb-1.5">
            <span>Schedule</span>
          </div>
          <div role="group" aria-label={label + ": schedule"} className="zq" data-testid="phase-schedule">
            {(
              [
                ["daily", "Daily"],
                ["every", "Every N days"],
                ["weekdays", "Weekdays"],
              ] as const
            ).map(([frequency, name]) => (
              <button
                type="button"
                key={frequency}
                aria-pressed={row.frequency === frequency}
                onClick={() => onChange({ frequency, every: frequency === "every" && row.every.trim() === "1" ? "2" : row.every })}
              >
                {name}
              </button>
            ))}
          </div>
          {row.frequency === "every" && (
            <div className="r2 max-w-[140px]">
              <label className="zf">
                <span>
                  Every <em>days</em>
                </span>
                <input
                  aria-label={label + ": every how many days"}
                  inputMode="numeric"
                  value={row.every}
                  onChange={(e) => onChange({ every: e.currentTarget.value })}
                  data-testid="phase-every"
                />
              </label>
            </div>
          )}
          {row.frequency === "weekdays" && (
            <div className="bwd" role="group" aria-label={label + ": days of the week"}>
              {WEEKDAY_TOGGLES.map((day) => (
                <button
                  key={day.day}
                  type="button"
                  aria-pressed={row.days.includes(day.day as Weekday)}
                  aria-label={day.label}
                  onClick={() => toggleDay(day.day as Weekday)}
                >
                  {day.letter}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
