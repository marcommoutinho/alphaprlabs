"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import { isOnline } from "@/components/alpha/online";
import { Button } from "@/components/alpha/button";
import { Field, Switch, TextArea, TextInput } from "@/components/alpha/field";
import Link from "@/components/alpha/link";
import { ToastSlot, useAlphaToast } from "@/components/alpha/toast";
import { useRefreshWait } from "@/components/alpha/use-refresh-wait";
import { savePeptideAction, type PeptideActionResult } from "@/app/(private)/admin/library/actions";
import {
  addStrength,
  type AdminPeptide,
  formOfPeptide,
  NAME_REQUIRED,
  NAME_TAKEN,
  newPeptideForm,
  type PeptideForm,
  type PeptideProblems,
  peptideProblems,
  peptideState,
  STATE_LINE,
  strengthLabel,
  SUMMARY_REQUIRED,
  usageNote,
} from "@/lib/library/admin";
import { type RecordAttempt, recordAttempt } from "@/lib/records/forms";
import { cn } from "@/lib/utils";
import { LIBRARY_PATH, peptidePath } from "./library-header";

const SAVE_UNSURE = "Couldn't confirm it was saved. Retry sends the same save, so nothing is saved twice.";

/**
 * Save draft keeps a new or draft entry hidden from researchers.
 * Publish (Save and publish) needs the research summary. A published entry
 * never goes back to draft: turning Offered off is how it leaves new cycles.
 * Each save carries a request key (the same key while the entry is
 * unchanged, so a retry replays) and the version the editor opened; a save
 * over someone else's is refused and says who.
 */
export function PeptideEditor({ entry, takenNames }: { entry: AdminPeptide | null; takenNames: string[] }) {
  const router = useRouter();
  const toast = useAlphaToast();
  const refreshWait = useRefreshWait();
  const [form, setForm] = useState<PeptideForm>(() => (entry ? formOfPeptide(entry) : newPeptideForm()));
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState<"draft" | "publish" | null>(null);
  // A new entry was saved but its page never came: it exists, this page doesn't know its id (see save).
  const [reloadNeeded, setReloadNeeded] = useState(false);
  const locked = saving !== null || reloadNeeded;
  // The attempt in flight or unanswered: a ref, so a toast's Retry (a closure from an earlier render) resends the same key.
  const pending = useRef<RecordAttempt | null>(null);
  const [notice, setNotice] = useState<{ message: string; changed?: boolean } | null>(null);
  const [serverProblems, setServerProblems] = useState<PeptideProblems>({});
  const [open, setOpen] = useState({ cyclingOff: Boolean(form.cyclingOff), supplement: Boolean(form.supplement) });

  const published = entry?.publishedAt != null;
  const state = entry ? peptideState(entry) : "draft";
  const nameTaken = takenNames.includes(form.name.trim().toLowerCase());
  const problemsFor = (publish: boolean): PeptideProblems => ({
    ...peptideProblems(form, publish),
    ...(nameTaken ? { name: NAME_TAKEN } : {}),
  });
  const draftProblems = problemsFor(false);
  const publishProblems = problemsFor(true);
  const canDraft = !published && Object.keys(draftProblems).length === 0;
  const canPublish = Object.keys(publishProblems).length === 0;
  const summaryMissing = !form.information.trim();

  const shown: PeptideProblems = { ...draftProblems, ...serverProblems };
  if (shown.name === NAME_REQUIRED && !touched) delete shown.name;

  const set = <K extends keyof PeptideForm>(key: K, value: PeptideForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setServerProblems((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key as keyof PeptideProblems];
      return next;
    });
  };

  async function save(publish: boolean) {
    // Offline, a save waits for the connection (the button is disabled; this covers Enter and keyboard submits).
    if (!isOnline()) return;
    if (reloadNeeded) return;
    setTouched(true);
    if (Object.keys(problemsFor(publish)).length) return;
    const submission = { ...form, publish };
    const attempt = recordAttempt(pending.current, submission, () => crypto.randomUUID());
    pending.current = attempt;
    setSaving(publish ? "publish" : "draft");
    setNotice(null);
    let result: PeptideActionResult;
    try {
      result = await savePeptideAction({ ...submission, requestKey: attempt.key });
    } catch {
      result = { error: SAVE_UNSURE, unsure: true };
    }
    if (result.saved) {
      // Keep the editor inert until the list opens. Give up after the bounded
      // refresh wait, keeping a new entry locked to prevent a duplicate save.
      pending.current = null;
      toast.success({ message: result.toast ?? "Saved." });
      refreshWait.start({
        lead: "Saved.",
        load: () => router.push(LIBRARY_PATH),
        reloadTo: LIBRARY_PATH,
        onGiveUp: () => {
          setSaving(null);
          // A new entry: saving this form again would add a second one. It stays locked; Reload opens the saved entry.
          if (!entry) setReloadNeeded(true);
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
    if (result.problems) setServerProblems(result.problems);
    if (result.gone) {
      toast.error({ message: result.error ?? "This entry no longer exists." });
      router.push(LIBRARY_PATH);
      return;
    }
    setNotice({ message: result.error ?? "This entry could not be saved.", changed: result.changed });
  }

  const title = form.name.trim() || (entry ? entry.name : "New peptide");

  return (
    <div
      className="fixed inset-0 z-[60] mx-auto flex max-w-[430px] flex-col bg-paper pt-[env(safe-area-inset-top)]"
      data-testid="peptide-editor"
      data-state={entry ? state : "new"}
    >
      <div className="zb px-5">
        <Link href={LIBRARY_PATH} className="text-signal-ink">
          Cancel
        </Link>
        <i className="sp" />
        {entry && (
          <Link href={peptidePath(entry.id) + "/preview"} className="zp" data-testid="peptide-preview">
            Preview as researcher
          </Link>
        )}
      </div>
      <div className="zs nn min-h-0 flex-1 overflow-y-auto overscroll-contain" inert={locked}>
        <div className="kk w" data-testid="peptide-state-line">
          <span>{entry ? STATE_LINE[state] : "New · not visible to researchers until published"}</span>
        </div>
        <h1 className="zh mt-1">{title}</h1>
        <form
          className="flex flex-col gap-3.5 pt-3.5 pb-6"
          onSubmit={(event) => {
            event.preventDefault();
            void save(true);
          }}
        >
          <Field label="Name" error={shown.name}>
            <TextInput
              value={form.name}
              onChange={(event) => set("name", event.currentTarget.value)}
              onBlur={() => setTouched(true)}
              autoComplete="off"

              data-testid="peptide-name"
            />
          </Field>

          <Strengths list={form.strengths} onChange={(list) => set("strengths", list)} error={shown.strengths} />

          <Field label="Short description" error={shown.shortDescription}>
            <TextInput
              value={form.shortDescription}
              onChange={(event) => set("shortDescription", event.currentTarget.value)}
              placeholder="Shown under the name in the library"

              data-testid="peptide-short"
            />
          </Field>

          <Field
            label={
              <span className="flex items-baseline justify-between gap-3">
                Research summary
                {summaryMissing ? (
                  <span className="text-missed" data-testid="summary-required">
                    {SUMMARY_REQUIRED}
                  </span>
                ) : null}
              </span>
            }
            error={shown.information}
          >
            <TextArea
              value={form.information}
              onChange={(event) => set("information", event.currentTarget.value)}
              placeholder="Researchers see this on the peptide page."
              className={cn("h-[116px] text-base leading-[1.45]", summaryMissing && "border-missed shadow-[inset_0_0_0_1px_var(--missed)]")}
              data-testid="peptide-summary-input"
            />
          </Field>

          <div className={open.cyclingOff && open.supplement ? "hidden" : "bchs"}>
            {open.cyclingOff ? null : <OptionalButton label="Cycling off" onOpen={() => setOpen((o) => ({ ...o, cyclingOff: true }))} />}
            {open.supplement ? null : <OptionalButton label="Supplements" onOpen={() => setOpen((o) => ({ ...o, supplement: true }))} />}
          </div>
          <Field label="Cycling-off guidance" optional error={shown.cyclingOff} className={cn(!open.cyclingOff && "hidden")}>
            <TextArea
              value={form.cyclingOff}
              onChange={(event) => set("cyclingOff", event.currentTarget.value)}
              className="h-[88px] min-h-[88px] text-base"
              data-testid="peptide-cycling-off-input"
            />
          </Field>
          <Field label="Supplement guidance" optional error={shown.supplement} className={cn(!open.supplement && "hidden")}>
            <TextArea
              value={form.supplement}
              onChange={(event) => set("supplement", event.currentTarget.value)}
              className="h-[88px] min-h-[88px] text-base"
              data-testid="peptide-supplement-input"
            />
          </Field>

          <div className="zrow">
            <div>
              <b id="offered-phone">Offered for new cycles</b>
              <p data-testid="usage-note">{usageNote(entry)}</p>
            </div>
            <Switch
              className="shrink-0 whitespace-nowrap"
              checked={form.offered}
              onCheckedChange={(on) => set("offered", on)}
              aria-labelledby="offered-phone"
            />
          </div>
          {published && <p className="zfn">A published entry stays published. Turn off Offered to keep it out of new cycles.</p>}
          <button type="submit" hidden aria-hidden tabIndex={-1} />
        </form>
      </div>

      <ToastSlot open footer />
      <footer className="flex-none border-t border-line bg-paper px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">
        {reloadNeeded ? (
          <p role="status" className="mb-3 text-[14px] font-medium text-ink-2" data-testid="peptide-reload-note">
            Saved. Reload to open it and keep editing.
          </p>
        ) : null}
        {notice ? (
          <div role="alert" className="mb-3 flex items-center gap-3 text-[14px] font-medium text-missed" data-testid="peptide-notice">
            <span className="min-w-0 flex-1">{notice.message}</span>
            {notice.changed ? (
              <Button variant="outline" size="sm" className="h-9 text-[14px]" onClick={() => router.refresh()}>
                Load latest
              </Button>
            ) : null}
          </div>
        ) : null}
        <div className="flex items-center gap-3">
          {published ? null : (
            <Button
              needsConnection
              variant="outline"
              size="lg"
              className="min-w-0 flex-1 whitespace-normal px-2 text-sm"
              disabled={!canDraft || locked}
              saving={saving === "draft"}
              onClick={() => void save(false)}
              data-testid="save-draft"
            >
              Save draft
            </Button>
          )}
          <Button
            needsConnection
            variant="ink"
            size="lg"
            className="min-w-0 flex-1 whitespace-normal px-2 text-sm"
            disabled={!canPublish || locked}
            saving={saving === "publish"}
            onClick={() => void save(true)}
            data-testid="save-publish"
          >
            Save and publish
          </Button>
        </div>
      </footer>
    </div>
  );
}

function OptionalButton({ label, onOpen }: { label: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="zp">
      {label}
      <span className="text-[12px] text-ink-3">optional</span>
    </button>
  );
}

/** Vial strengths: mono chips with ×, "+ Strength" opens a small mg field (Enter adds, Escape closes). */
function Strengths({ list, onChange, error }: { list: string[]; onChange: (list: string[]) => void; error?: string }) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (adding) input.current?.focus();
  }, [adding]);

  const add = () => {
    if (!text.trim()) {
      setAdding(false);
      return;
    }
    const result = addStrength(list, text);
    if (!result.ok) {
      setProblem(result.error);
      return;
    }
    onChange(result.list);
    setText("");
    setProblem(null);
    setAdding(false);
  };

  const shownError = problem ?? error ?? null;
  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5" data-testid="strengths">
      <legend className="kk mb-1.5">Vial strengths</legend>
      <div className="bstr">
        {list.map((mg) => (
          <span key={mg} data-testid="strength-chip">
            {strengthLabel(mg)}
            <button
              type="button"
              aria-label={`Remove ${strengthLabel(mg)}`}
              onClick={() => onChange(list.filter((item) => item !== mg))}
              className="flex size-8 items-center justify-center rounded-full text-ink-3"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </span>
        ))}
        {adding ? (
          <span className="add">
            <input
              ref={input}
              value={text}
              onChange={(event) => {
                setText(event.currentTarget.value);
                setProblem(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  add();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setAdding(false);
                  setText("");
                  setProblem(null);
                }
              }}
              inputMode="decimal"
              aria-label="Strength in mg"
              placeholder="10"
              className="w-[72px] bg-transparent font-mono text-base font-semibold outline-none placeholder:text-ink-3"
              data-testid="strength-input"
            />
            <small>mg</small>
            <button
              type="button"
              onClick={add}
              className="ml-1 h-8 rounded-[8px] bg-ink px-2.5 text-[13px] font-semibold text-surface"
              data-testid="strength-add"
            >
              Add
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setAdding(true)} className="zp border border-dashed border-ink-3" data-testid="strength-new">
            <Plus className="size-3.5" aria-hidden />
            Strength
          </button>
        )}
      </div>
      {shownError ? (
        <p role="alert" className="text-[13px] font-medium text-missed">
          {shownError}
        </p>
      ) : null}
    </fieldset>
  );
}
