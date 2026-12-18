"use client";

import { isOnline } from "@/components/alpha/online";
import Link from "@/components/alpha/link";
import { unstable_rethrow, usePathname, useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, Pill } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  confirmDoseAction,
  type ConfirmActionResult,
  skipDoseAction,
  type SkipActionResult,
  undoDoseAction,
} from "@/app/(private)/app/today/actions";
import { Button } from "@/components/alpha/button";
import { TodayDial } from "./today-dial";
import { MissedDays, type DayReview } from "./missed-days";
import { doseStatus, focusedDose, type Selection } from "./today-arc";
import "./today-density.css";
import { lowCounter, useNavCount } from "@/components/alpha/shell/nav-counts";
import { useAlphaToast } from "@/components/alpha/toast";
import { useRefreshWait } from "@/components/alpha/use-refresh-wait";
import { SAVE_FAILED_MESSAGE } from "@/lib/app/save";
import { AppBadge } from "@/components/push/app-badge";
import { clock12, massLabel, shortDate, untilLabel } from "@/lib/alpha/format";
import { dayRail } from "@/lib/doses/board";
import {
  ALREADY_SKIPPED,
  DOSE_ALREADY_TAKEN,
  DOSE_CHANGED_LEAD,
  ENDED_NOTE,
  loggedToast,
  skippedToast,
  UNDO_FAILED,
  undoneToast,
  wallOf,
} from "@/lib/doses/rules";
import type { DoseDetail, TodayDose, TodayView } from "@/lib/doses/today";
import { type SupplementDetail, type SupplementRow, type SupplementToday, todayNotes } from "@/lib/supplements/view";
import type { LowVialRow } from "@/lib/supplies/view";
import type { SyringeCapacity } from "@/lib/calculator/calculator";
import { cn } from "@/lib/utils";
import { FEELING_WORDS } from "@/lib/progress/rules";
import { CheckInSheet, type CheckInContext } from "./check-in-sheet";
import { LogSheet, type SheetSubmission, SupplementSheet } from "./log-sheet";
import { useTakeSupplement } from "./supplement-taken";
import { rememberLoaded } from "./today-loaded";
import type { SupplyNotices } from "@/lib/supplies/notices";
import { vialName } from "@/lib/supplies/name";

/** Today's check-in, as R1's card and R6 need it. */
export type TodayCheckIn = CheckInContext & { done: boolean };

type Props = {
  view: TodayView;
  supplements: SupplementToday;
  lowVials: readonly LowVialRow[];
  supply: SupplyNotices;
  checkIn: TodayCheckIn;
  /** R8's default syringe: the log sheet's syringe when no saved mixture says otherwise. */
  defaultSyringe?: SyringeCapacity;
};

type Busy = { key: string; kind: "confirm" | "skip" } | null;

/** A dose's save, made while another was running: it waits its turn (see enqueue). */
type Save = { key: string; kind: "confirm" | "skip"; run: () => Promise<void> };

/**
 * A one-tap Taken (the dial or T) or Mark skipped, shown at
 * once while it is saved in the background: the tick, or the overdue row
 * gone. It stays until the server has answered and the page from the server
 * shows it too (a refreshed page that stalls leaves it shown: it was saved).
 * A refusal or a failure takes it back, and says why as before.
 */
type Shown = { key: string; kind: "taken" | "skipped"; at: string; site: string; amountMg?: string; answered: boolean };

/** What the server recorded for a Taken (a replay of an earlier request included): it replaces what was shown. */
type Recorded = { at: string; site: string; amountMg: string };

/** Whether the page from the server already shows a one-tap entry (an overdue dose resolved leaves the list). */
function reflects(view: TodayView, entry: Shown): boolean {
  const item = view.items.find((candidate) => candidate.key === entry.key);
  if (!item) return true;
  return item.kind === "today" && item.state === entry.kind;
}

/** The page's doses with the one-tap entries it doesn't show yet. */
function withShown(items: readonly TodayDose[], shown: readonly Shown[]): readonly TodayDose[] {
  if (!shown.length) return items;
  const byKey = new Map(shown.map((entry) => [entry.key, entry]));
  return items.flatMap((item): TodayDose[] => {
    const entry = byKey.get(item.key);
    if (!entry) return [item];
    if (item.kind === "open") return [];
    if (item.kind !== "today") return [item];
    return entry.kind === "taken"
      ? [{ ...item, state: "taken", actualAt: entry.at, amountMg: entry.amountMg ?? item.doseMg, site: entry.site }]
      : [{ ...item, state: "skipped" }];
  });
}

/**
 * A Taken or Skip the server refused because the dose changed (or was already
 * recorded or skipped): the action also refreshed the page, and the dose's
 * sheet opens with its current details. The action's answer arrives before
 * the refreshed page does (Next.js resolves the call, then applies the new
 * tree), so the sheet waits for a view other than the one the refused entry
 * was made from; until then the dose stays busy. Opening at once showed the
 * refusal ("The details below are current") over the old details, e.g. the
 * old syringe units, for as long as the refreshed page took to arrive.
 * Each refused dose has its own Reopen and its own bounded wait (keyed by
 * the dose), so a second refusal never replaces the first: their sheets open
 * one after the other, and if the page never comes the toast names each.
 */
type Reopen = { key: string; kind: "confirm" | "skip"; notice: string | null; from: TodayView; name: string; lead: string };

/**
 * A refused dose's sheet, waiting for the one open to close. A dose no longer
 * on the page by then (recorded elsewhere, and no longer overdue) has no sheet
 * to open: its name and lead go to the toast instead.
 */
type Queued = { key: string; notice: string | null; name: string; lead: string };

/** The stalled message's lead for the refused doses given up on from one page: the lead alone for one, each dose's name and lead for more. */
function stalledLead(stalled: readonly Reopen[]): string {
  return stalled.length === 1 ? stalled[0].lead : stalled.map((entry) => `${entry.name}: ${entry.lead}`).join(" ");
}

/** The time now, ticking every 30 s after hydration (the server's render time before, so both render alike). */
function useNowMs(initial: number): number {
  const [now, setNow] = useState(initial);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** One request key per entry for the page's life: a retry or a double tap sends the same key. */
function useRequestKeys() {
  const keys = useRef(new Map<string, string>());
  return {
    get(key: string) {
      let value = keys.current.get(key);
      if (!value) {
        value = crypto.randomUUID();
        keys.current.set(key, value);
      }
      return value;
    },
    drop(key: string) {
      keys.current.delete(key);
    },
  };
}

/**
 * Signal Today. The dial and schedule use the same dose queue. A reminder
 * tap opens the live details, and day reviews preserve the keys and amounts
 * visible when the review opened.
 */
export function TodayScreen({ view, supplements, lowVials, supply, checkIn, defaultSyringe = 100 }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const toast = useAlphaToast();
  const refreshWait = useRefreshWait();
  const nowMs = useNowMs(view.renderedAt);
  const [sheetKey, setSheetKey] = useState<string | null>(view.requested && !view.requested.notice ? view.requested.key : null);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [sheetNotice, setSheetNotice] = useState<string | null>(null);
  const [checkInFeeling, setCheckInFeeling] = useState<number | null>(null);
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [supplementSheet, setSupplementSheet] = useState<SupplementDetail | null>(null);
  /** The save running now; saves run one at a time, in the order made (enqueue). */
  const [busy, setBusy] = useState<Busy>(null);
  const waiting = useRef<Save[]>([]);
  const running = useRef(false);
  const [queued, setQueued] = useState<readonly { key: string; kind: Save["kind"] }[]>([]);
  const [shown, setShown] = useState<readonly Shown[]>([]);
  const [reopens, setReopens] = useState<readonly Reopen[]>([]);
  const [sheetQueue, setSheetQueue] = useState<readonly Queued[]>([]);
  /** Refused doses whose sheet can't open (no longer on the page): the toast says what the server said about each. */
  const [dropped, setDropped] = useState<readonly Queued[]>([]);
  /** The refusal the open sheet shows (it opened from the queue, or reopened in place), if any. */
  const [sheetRefusal, setSheetRefusal] = useState<Queued | null>(null);
  /** The refused doses whose refreshed page never came, from the page they were made on (their toast names each). */
  const stalled = useRef<Reopen[]>([]);
  const [, startTransition] = useTransition();
  const confirmKeys = useRequestKeys();
  const skipKeys = useRequestKeys();
  // Undo is possible only for this session's successful saves. Historical
  // records have no undo handle, and the server enforces a one-minute window.
  const [recent, setRecent] = useState<ReadonlyMap<string, string>>(new Map());
  const [undoing, setUndoing] = useState<ReadonlySet<string>>(new Set());
  const expiry = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const timers = expiry.current;
    return () => timers.forEach((timer) => clearTimeout(timer));
  }, []);
  function forget(key: string) {
    clearTimeout(expiry.current.get(key));
    expiry.current.delete(key);
    setRecent((before) => {
      const entries = new Map(before);
      entries.delete(key);
      return entries;
    });
  }
  function remember(key: string, id: string) {
    clearTimeout(expiry.current.get(key));
    expiry.current.set(key, setTimeout(() => forget(key), 60_000));
    setRecent((before) => new Map(before).set(key, id));
  }

  useEffect(() => rememberLoaded(view.renderedAt, view.timeZone), [view.renderedAt, view.timeZone]);

  const reopened = reopens.filter((entry) => entry.from !== view);
  const onPage = (entry: { key: string }) => view.doses[entry.key] !== undefined;
  // The open sheet's dose left the page (a later refresh): its sheet can't show it.
  const openGone = sheetKey !== null && !onPage({ key: sheetKey });
  if (reopened.length || openGone || !sheetQueue.every(onPage)) {
    // The refreshed page is here: each refused dose's sheet shows it as it is now, one after the other.
    if (reopened.length) setReopens(reopens.filter((entry) => entry.from === view));
    const arriving: Queued[] = reopened.map(({ key, notice, name, lead }) => ({ key, notice, name, lead }));
    const same = arriving.find((entry) => entry.key === sheetKey && onPage(entry));
    if (same) {
      setSheetNotice(same.notice);
      setSheetRefusal(same);
    }
    const next = [...sheetQueue, ...arriving.filter((entry) => entry !== same)];
    // A dose no longer on the page (recorded elsewhere and no longer overdue) has no sheet: its message is a
    // toast, the open sheet's too when it was showing a refusal; the next sheet then opens.
    const gone = next.filter((entry) => !onPage(entry));
    const openRefusal = openGone && sheetRefusal?.key === sheetKey && !gone.some((entry) => entry.key === sheetKey) ? [sheetRefusal] : [];
    setSheetQueue(next.filter(onPage));
    if (gone.length || openRefusal.length) setDropped([...dropped, ...openRefusal, ...gone]);
    if (openGone) {
      setSheetKey(null);
      setSheetNotice(null);
      setSheetError(null);
      setSheetRefusal(null);
    }
  }
  if (sheetQueue.length && sheetKey === null && !checkInOpen && !supplementSheet && !reopened.length && sheetQueue.every(onPage)) {
    setSheetQueue(sheetQueue.slice(1));
    setSheetKey(sheetQueue[0].key);
    setSheetError(null);
    setSheetNotice(sheetQueue[0].notice);
    setSheetRefusal(sheetQueue[0]);
  }
  if (shown.some((entry) => entry.answered && reflects(view, entry))) {
    // The page from the server shows these now.
    setShown(shown.filter((entry) => !(entry.answered && reflects(view, entry))));
  }
  useEffect(() => {
    if (!dropped.length) return;
    toast.error({ message: dropped.map((entry) => `${entry.name}: ${entry.lead}`).join(" ") });
    setDropped([]);
  }, [dropped, toast]);
  // A refused dose no longer waiting (its page came, or the wait gave up): its wait is over.
  const waitingFor = useRef(new Set<string>());
  useEffect(() => {
    const now = new Set(reopens.map((entry) => entry.key));
    for (const key of waitingFor.current) if (!now.has(key)) refreshWait.arrived(key);
    waitingFor.current = now;
  }, [reopens, refreshWait]);

  /**
   * Busy until the refreshed page reopens the dose (see Reopen), for a
   * bounded time (useRefreshWait): if it never comes, the dose's controls
   * work again, and the toast says what the answer was and that the page
   * still shows the dose as it was.
   */
  const awaitReopen = (next: Reopen) => {
    setReopens((list) => [...list.filter((entry) => entry.key !== next.key), next]);
    refreshWait.start({
      key: next.key,
      onGiveUp: () => {
        setReopens((list) => list.filter((entry) => entry.key !== next.key));
        stalled.current = [...stalled.current.filter((entry) => entry.from === next.from && entry.key !== next.key), next];
      },
      lead: () => stalledLead(stalled.current),
    });
  };

  /** What is being saved for a dose: running, waiting its turn, or awaiting its refreshed page (Reopen). */
  const pendingOf = (key: string): Save["kind"] | null =>
    busy?.key === key
      ? busy.kind
      : (reopens.find((entry) => entry.key === key)?.kind ?? queued.find((save) => save.key === key)?.kind ?? null);

  /** Starts the next waiting save, if any (the one running is over). */
  const startNext = () => {
    const save = waiting.current.shift();
    setQueued(waiting.current.map(({ key, kind }) => ({ key, kind })));
    running.current = save !== undefined;
    setBusy(save ? { key: save.key, kind: save.kind } : null);
    if (save) startTransition(save.run);
  };
  /** Saves run one at a time, in the order made, so each answer (and Reopen) is about the page it was made on. */
  const enqueue = (save: Save) => {
    waiting.current.push(save);
    if (running.current) setQueued(waiting.current.map(({ key, kind }) => ({ key, kind })));
    else startNext();
  };
  const show = (entry: Omit<Shown, "answered">) => setShown((list) => [...list.filter((other) => other.key !== entry.key), { ...entry, answered: false }]);
  const unshow = (key: string) => setShown((list) => list.filter((entry) => entry.key !== key));
  const answered = (key: string, recorded?: Recorded) =>
    setShown((list) => list.map((entry) => (entry.key === key ? { ...entry, ...recorded, answered: true } : entry)));

  const supplement = useTakeSupplement((message, tone) => (tone === "error" ? toast.error({ message }) : toast.success({ message })));

  const closeSheet = () => {
    setSheetKey(null);
    setSheetError(null);
    setSheetNotice(null);
    setSheetRefusal(null);
    // Drop ?dose= once handled, so a later refresh doesn't reopen it.
    if (view.requested) router.replace(pathname, { scroll: false });
  };
  const openSheet = (key: string) => {
    setSheetError(null);
    setSheetNotice(null);
    setSheetRefusal(null);
    setSheetKey(key);
  };

  /** Undo a Taken or a skip just recorded (the toast's action): undo_dose, with its own request key. */
  const undo = (entryId: string, detail: DoseDetail) => {
    if (!isOnline() || undoing.has(entryId)) return; // offline: the toast's Undo waits for the connection; nothing is sent
    setUndoing((before) => new Set(before).add(entryId));
    startTransition(async () => {
      let result;
      try {
        result = await undoDoseAction({ requestKey: crypto.randomUUID(), entryId });
      } catch (error) {
        unstable_rethrow(error);
        toast.error({ message: UNDO_FAILED });
        return;
      } finally {
        setUndoing((before) => {
          const pending = new Set(before);
          pending.delete(entryId);
          return pending;
        });
      }
      if (result.outcome === "undone") {
        forget(detail.key);
        // The dose is open again: a new Taken or Skip is a new request.
        confirmKeys.drop(detail.key);
        skipKeys.drop(detail.key);
        unshow(detail.key);
        toast.success({ message: undoneToast(detail.peptideName) });
      } else toast.error({ message: result.error ?? UNDO_FAILED });
    });
  };

  /**
   * Taken (the sheet's Log, or a one-tap Taken shown at once: see Shown).
   * The save waits its turn behind any other (enqueue); a second tap on a
   * dose being saved does nothing.
   */
  const confirm = (detail: DoseDetail, submission: SheetSubmission, fromSheet: boolean) => {
    if (pendingOf(detail.key)) return;
    setSheetError(null);
    if (!fromSheet) show({ key: detail.key, kind: "taken", at: new Date().toISOString(), site: submission.site });
    // The page the entry was made from (see Reopen).
    const shownView = view;
    enqueue({
      key: detail.key,
      kind: "confirm",
      run: async () => {
        for (let retried = false; ; retried = true) {
          let result: ConfirmActionResult;
          try {
            result = await confirmDoseAction({
              requestKey: confirmKeys.get(detail.key),
              key: detail.key,
              seenScheduledAt: detail.scheduledAt,
              seenDoseMg: detail.doseMg,
              timeZone: detail.timeZone,
              ...submission,
            });
          } catch (error) {
            // A redirect (the session ended: sign in again) goes to Next.js, not to the toast.
            unstable_rethrow(error);
            unshow(detail.key);
            toast.error({ message: SAVE_FAILED_MESSAGE });
            startNext();
            return;
          }
          if (result.outcome === "undone" && !retried) {
            // This request's entry was undone elsewhere: log it as a new request.
            confirmKeys.drop(detail.key);
            continue;
          }
          // Recorded, now or by an earlier try of this request (a replay): shown as the server has it.
          if (result.outcome === "recorded" && result.actualAt && result.doseId)
            answered(detail.key, { at: result.actualAt, site: result.site ?? submission.site, amountMg: result.amountMg ?? submission.amount });
          else unshow(detail.key);
          startNext();
          if (result.outcome === "changed" || result.outcome === "already" || result.outcome === "skipped") {
            // The page refreshed: once it's here, the sheet shows the dose as it is now (see Reopen).
            const lead = result.outcome === "changed" ? DOSE_CHANGED_LEAD : result.outcome === "skipped" ? ALREADY_SKIPPED : DOSE_ALREADY_TAKEN;
            awaitReopen({
              key: detail.key,
              kind: "confirm",
              notice: result.outcome === "changed" ? (result.error ?? null) : null,
              from: shownView,
              name: detail.peptideName,
              lead,
            });
            if (result.outcome === "skipped" && result.error) toast.error({ message: result.error });
            return;
          }
          if (result.outcome === "recorded" && result.actualAt && result.doseId) {
            const doseId = result.doseId;
            remember(detail.key, doseId);
            const at = clock12(wallOf(result.actualAt, detail.timeZone).slice(11, 16));
            const logged = loggedToast(detail.peptideName, massLabel(result.amountMg ?? submission.amount), at);
            const message = result.discrepancyVial
              ? `${logged}. ${vialName(result.discrepancyVial)}'s estimate is now below zero — check it in Personal supplies.`
              : logged;
            toast.success({ message, action: { label: "Undo", onAction: () => undo(doseId, detail) } });
            if (fromSheet) closeSheet();
            return;
          }
          if (result.outcome === "gone") {
            closeSheet();
            if (result.toast) toast.error({ message: result.toast });
            return;
          }
          if (result.error) {
            if (fromSheet) setSheetError(result.error);
            else toast.error({ message: result.error });
          }
          if (result.toast) toast.error({ message: result.toast });
          return;
        }
      },
    });
  };

  /** Skip (the sheet) or Mark skipped (an overdue row, shown at once: see Shown); it waits its turn like Taken. */
  const skip = (detail: DoseDetail, fromSheet: boolean) => {
    if (pendingOf(detail.key)) return;
    setSheetError(null);
    if (!fromSheet) show({ key: detail.key, kind: "skipped", at: new Date().toISOString(), site: "" });
    const shownView = view;
    enqueue({
      key: detail.key,
      kind: "skip",
      run: async () => {
        let result: SkipActionResult;
        try {
          result = await skipDoseAction({
            requestKey: skipKeys.get(detail.key),
            key: detail.key,
            seenScheduledAt: detail.scheduledAt,
            seenDoseMg: detail.doseMg,
          });
        } catch (error) {
          unstable_rethrow(error);
          unshow(detail.key);
          toast.error({ message: SAVE_FAILED_MESSAGE });
          startNext();
          return;
        }
        if (result.outcome === "skipped" && result.skipId) answered(detail.key);
        else unshow(detail.key);
        startNext();
        if (result.outcome === "changed" || result.outcome === "taken") {
          // The page refreshed: once it's here, the sheet shows the dose as it is now (see Reopen).
          awaitReopen({
            key: detail.key,
            kind: "skip",
            notice: result.error ?? null,
            from: shownView,
            name: detail.peptideName,
            lead: result.outcome === "changed" ? DOSE_CHANGED_LEAD : DOSE_ALREADY_TAKEN,
          });
          return;
        }
        if (result.outcome === "skipped" && result.skipId) {
          const skipId = result.skipId;
          remember(detail.key, skipId);
          toast.success({
            message: skippedToast(detail.peptideName, clock12(detail.planned.slice(11, 16))),
            action: { label: "Undo", onAction: () => undo(skipId, detail) },
          });
          if (fromSheet) closeSheet();
          return;
        }
        if (result.outcome === "undone") {
          skipKeys.drop(detail.key);
          toast.error({ message: "That skip was undone. Try again." });
          return;
        }
        if (result.outcome === "already_skipped") {
          if (fromSheet) closeSheet();
          return;
        }
        if (result.outcome === "gone") {
          closeSheet();
          if (result.toast) toast.error({ message: result.toast });
          return;
        }
        if (result.error) {
          if (fromSheet) setSheetError(result.error);
          else toast.error({ message: result.error });
        }
        if (result.toast) toast.error({ message: result.toast });
      },
    });
  };

  /** One-tap Taken: the planned amount, now, the suggested site, the setup (and vial) in use. */
  const quick = (key: string) => {
    const detail = view.doses[key];
    if (detail)
      confirm(detail, { amount: detail.doseMg, actual: null, site: view.sites.suggested, notes: "", seenMixtureVersion: detail.mixtureVersionId }, false);
  };

  // The doses as shown: the page's, with one-tap entries it doesn't show yet (Shown).
  const items = withShown(view.items, shown);
  const [selection, select] = useState<Selection | null>(null);
  const [review, setReview] = useState<DayReview | null>(null);
  // A transition from due to taken/skipped releases focus to the next dose.
  // Explicitly selecting that settled occurrence still opens its own record.
  const nowItem = focusedDose(items, selection, !!view.pausedCycle);
  const undoId = nowItem && recent.get(nowItem.key);
  const canTakeNow = nowItem?.kind === "today" && nowItem.state === "due";
  function pickFromSchedule(item: TodayDose) {
    if (item.key === nowItem?.key) return openSheet(item.key);
    select({ key: item.key, state: item.state });
    const motion = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("today-focus")?.scrollIntoView({ block: "start", behavior: motion ? "smooth" : "instant" });
  }
  const sheetOpen = sheetKey !== null || checkInOpen || supplementSheet !== null || review !== null;

  // T logs the currently selected dose on a keyboard.
  const quickRef = useRef<() => void>(() => {});
  useEffect(() => {
    quickRef.current = () => {
      if (nowItem && canTakeNow && !sheetOpen && !pendingOf(nowItem.key) && isOnline() && !document.querySelector(".signal-more[aria-expanded=true]")) quick(nowItem.key);
    };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "t" && event.key !== "T") return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable], [role=dialog]")) return;
      event.preventDefault();
      quickRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const notes = todayNotes(view, supplements);
  const overdue = items.filter((item) => item.kind === "open");
  const rail = dayRail(items, supplements.rows);
  useNavCount("today", overdue.length ? { text: String(overdue.length), tone: "missed" } : null);
  useNavCount("supplies", lowCounter(lowVials.length + supply.notices.length));
  const next = items.filter((item) => item.kind === "next");
  const sheetDetail = sheetKey ? (view.doses[sheetKey] ?? null) : null;
  // A dose's controls wait while it is being saved (or a supplement is); the other doses' stay usable.
  const doseDisabled = (key: string) => pendingOf(key) !== null || supplement.pending || undoing.has(recent.get(key) ?? "");
  const anySaving = busy !== null || queued.length > 0 || reopens.length > 0;

  const reviewDay = (date: string | null) => {
    setReview(date ? { date, open: overdue.filter((item) => item.localDate === date), kept: view.keptByDay[date] ?? [] } : null);
  };

  return (
    <main className="signal-today">
      <AppBadge count={view.badge} />
      <h1 className="sr-only">Today</h1>
      <TodayDial view={view} items={items} nowMs={nowMs} disabled={doseDisabled}
        current={nowItem} onSelect={(item) => select({ key: item.key, state: item.state })} onOpen={openSheet} onReview={reviewDay}
        onUndo={nowItem && undoId ? () => undo(undoId, view.doses[nowItem.key]) : undefined}
        onLog={(item) => item.kind === "open" ? openSheet(item.key) : quick(item.key)}
        onSkip={(item) => skip(view.doses[item.key], false)}
      />
      <MissedDays open={overdue} kept={view.keptByDay} review={review} onReview={reviewDay}
        busy={anySaving || supplement.pending} doseDisabled={doseDisabled}
        requestKey={skipKeys.get} dropKey={skipKeys.drop}
        onLog={(item) => openSheet(item.key)} onSkip={(item) => skip(view.doses[item.key], false)}
      />

      {rail.length > 0 && (
        <section className="tl">
          <div className="kk">
            <h2 id="today-schedule"><span>Schedule</span></h2>
            <time dateTime={view.today}>{rail.length} today</time>
          </div>
          <ol aria-labelledby="today-schedule">
            {rail.map((entry, index) => {
              const repeat = entry.time === rail[index - 1]?.time;
              return entry.type === "dose" ? (
                <DoseRow key={entry.key} dose={entry.dose} nowMs={nowMs} repeat={repeat}
                  selected={entry.dose.key === nowItem?.key}
                  disabled={doseDisabled(entry.dose.key)}
                  onPick={pickFromSchedule} />
              ) : (
                <SupplementRail key={entry.key} row={entry.row} repeat={repeat}
                  busy={supplement.busy(entry.row.key)} disabled={anySaving || supplement.pending}
                  onOpen={setSupplementSheet} onTake={(detail) => supplement.take(detail, null)} />
              );
            })}
          </ol>
        </section>
      )}

      <div className="below">
        {view.requested?.notice && <p role="status" className="nt">{view.requested.notice}</p>}
        {!view.hasCycles && <EmptyToday body={notes.noCyclesBody} />}
        {!checkIn.done && <CheckInCard onPick={(feeling) => {
          setCheckInFeeling(feeling);
          setCheckInOpen(true);
        }} />}
        {(lowVials.length > 0 || supply.notices.length > 0 || supply.upcoming || supply.coverage) && (
          <section aria-labelledby="today-supplies" className="su">
            <h2 id="today-supplies">Supplies</h2>
            {supply.notices.map(item => (
              <Link key={item.peptide + item.strength} href={`/app/supplies?peptide=${item.peptide}&strength=${item.strength}`} data-testid="supply-warning">
                <span>{item.name} · {item.need}<small>Runs short {item.date}</small></span>
                <em>{item.when}</em><ChevronRight aria-hidden />
              </Link>
            ))}
            {lowVials.map((vial) => (
              <Link key={vial.vialId} href={`/app/supplies?vial=${vial.vialId}`} data-testid="today-low">
                <i className="g xM" aria-hidden />{vial.title}<em>{vial.status}</em><ChevronRight aria-hidden />
              </Link>
            ))}
            {(supply.upcoming || (!lowVials.length && supply.coverage)) && <p className="en">{supply.upcoming ?? supply.coverage}</p>}
          </section>
        )}
        {next.length > 0 && <ComingUp items={next} />}
        {view.hasCycles && <p className="en">{ENDED_NOTE}</p>}
      </div>

      <LogSheet
        detail={sheetDetail}
        open={sheetKey !== null}
        onOpenChange={(open) => (open ? null : closeSheet())}
        sites={view.sites}
        defaultSyringe={defaultSyringe}
        pending={sheetKey ? pendingOf(sheetKey) : null}
        error={sheetError}
        notice={sheetNotice}
        onSubmit={(submission) => sheetDetail && confirm(sheetDetail, submission, true)}
        onSkip={() => sheetDetail && skip(sheetDetail, true)}
      />
      <CheckInSheet open={checkInOpen} feeling={checkInFeeling} context={checkIn} onClose={() => setCheckInOpen(false)} />
      <SupplementSheet
        detail={supplementSheet}
        onClose={() => setSupplementSheet(null)}
        pending={supplement.pending}
        onSubmit={(detail, actual, onError) => supplement.take(detail, actual, { onDone: () => setSupplementSheet(null), onError })}
      />
    </main>
  );
}

function CheckInCard({ onPick }: { onPick: (feeling: number) => void }) {
  return (
    <section className="ci" aria-labelledby="today-checkin" data-testid="today-checkin">
      <div>
        <h2 id="today-checkin">How do you feel today?</h2>
        <span>Check-in</span>
      </div>
      <ol>
        {[1, 2, 3, 4, 5].map((value) => (
          <li key={value}>
            <button type="button" onClick={() => onPick(value)} aria-label={value + " · " + FEELING_WORDS[value]}>
              <b>{value}</b>
              <span>{FEELING_WORDS[value]}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** A repeated minute is still part of each occurrence's accessible time. */
function ScheduleTime({ time, repeat }: {time: string; repeat: boolean}) {
  return <time dateTime={time}><span className={repeat ? "sr-only" : undefined}>{clock12(time)}</span></time>;
}

function DoseRow({ dose, nowMs, selected, repeat, disabled, onPick }: {
  dose: TodayDose;
  nowMs: number;
  selected: boolean;
  repeat: boolean;
  disabled: boolean;
  onPick: (item: TodayDose) => void;
}) {
  const [tone, description] = doseStatus(dose, nowMs);
  const units = dose.draw.kind === "units" ? dose.draw.units + " units" : null;
  const mass = massLabel(dose.doseMg);
  const partial = dose.amountMg && dose.amountMg !== dose.doseMg ? massLabel(dose.amountMg) + " of " + mass : null;
  const at = dose.actualAt && clock12(wallOf(dose.actualAt, dose.timeZone).slice(11, 16));
  const status = at ? ["Taken " + at, partial, dose.site].filter(Boolean).join(" · ") :
    tone === "N" ? untilLabel(Date.parse(dose.scheduledAt) - nowMs) : description;
  return (
    <li data-testid="today-row" data-kind="today" data-status={status}>
      <button type="button" className={cn("tl-r", "x" + tone)}
        aria-pressed={selected} onClick={() => onPick(dose)} disabled={disabled}>
        <ScheduleTime time={dose.localTime} repeat={repeat} />
        <i className={cn("g", "x" + tone)} aria-hidden />
        <b data-testid="today-row-title">
          {dose.peptideName}{" "}
          <span className="sr-only">· {mass}{units && " · " + units}</span>
        </b>
        <em aria-hidden>{at || (tone === "S" ? description : units ?? mass)}<ChevronRight /></em>
        <span className="sr-only" data-testid="today-row-status">{status}</span>
        {partial && <small className="tl-s" aria-hidden>{partial}</small>}
      </button>
      {dose.stockNote && dose.state === "due" &&
        <Link href="/app/supplies" data-testid="today-stock" className="stock">{dose.stockNote}</Link>}
    </li>
  );
}

function SupplementRail({ row, repeat, disabled, busy, onTake, onOpen }: {
  row: SupplementRow;
  repeat: boolean;
  disabled: boolean;
  busy: boolean;
  onTake: (detail: SupplementDetail) => void;
  onOpen: (detail: SupplementDetail) => void;
}) {
  const { detail } = row;
  const body = (
    <b>
      {row.title} <small>· {row.amountLabel} · Supplement{!row.takenTime && (row.state === "due" ? " · Due" : " · Later today")}</small>
    </b>
  );
  return (
    <li className="tl-r sp" data-testid="today-supplement" data-kind="supplement">
      <ScheduleTime time={row.time} repeat={repeat} />
      <Pill className="pi" aria-hidden />
      {detail ? (
        <button type="button" className="text-left" onClick={() => onOpen(detail)} aria-label={row.title + ": another time"}>
          {body}
        </button>
      ) : body}
      {detail ? (
        <Button className="tl-b" needsConnection variant="outline" size="sm" disabled={disabled} saving={busy} onClick={() => onTake(detail)}>
          Taken
        </Button>
      ) : row.takenTime && (
        <em data-testid="supplement-status">Taken {clock12(row.takenTime)}</em>
      )}
    </li>
  );
}

/** One next occurrence per plan, using its own local date and time. */
function ComingUp({ items }: { items: TodayDose[] }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <section className="cu" aria-labelledby="today-next">
      <div className="cu-h"><h2 id="today-next">Coming up</h2></div>
      <div className="cu-c">
        {(expanded ? items : items.slice(0, 1)).map((item, i) => {
          const previous = items[i - 1];
          const sameDay = previous?.localDate === item.localDate && previous.timeZone === item.timeZone;
          const sameTime = sameDay && previous.localTime === item.localTime;
          const units = item.draw.kind === "units" ? item.draw.units + " units" : null;
          const amount = [massLabel(item.doseMg), units].filter(Boolean).join(" · ");
          const row = (
            <>
              <time dateTime={item.localDate + "T" + item.localTime} title={item.timeZone}>
                <span className={sameDay ? "sr-only" : undefined}>{shortDate(item.localDate)}</span>
                <small><span className={sameTime ? "sr-only" : undefined}>{clock12(item.localTime)}</span></small>
              </time>
              <b data-testid="today-row-title">
                {item.peptideName}{" "}
                <small className={expanded ? undefined : "sr-only"}>{amount}</small>
                {expanded && <small>{item.cycleName}{item.schedule.startsWith("every") ? " · counted from the last actual dose" : ""}</small>}
              </b>
              {i === 0 && <em>{!expanded && items.length > 1 && "+" + (items.length - 1)}<ChevronDown aria-hidden /></em>}
            </>
          );
          return (
            <div key={item.key} className="cu-item" data-testid="today-row" data-kind="next" data-status="Next">
              {i === 0 ? (
                <button type="button" className="cu-r" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{row}</button>
              ) : (
                <div className={cn("cu-r", !sameDay && "gs")}>{row}</div>
              )}
              {item.stockNote && <Link href="/app/supplies" className="stock" data-testid="today-stock">{item.stockNote}</Link>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ── R9a empty ────────────────────────────────────────────────────────────────

function EmptyToday({ body }: { body: string }) {
  return (
    <section className="signal-research" data-testid="today-empty">
      <div className="zem">
        <h2><b>No cycle running</b></h2>
        <p data-testid="today-empty-body">{body}</p>
        <Link href="/app/cycles/new" className="zx">Build a cycle</Link>
        <Link href="/app/library" className="zp">Templates</Link>
      </div>
    </section>
  );
}
