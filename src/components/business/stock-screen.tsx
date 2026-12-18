"use client";

import { useCallback, useEffect, type CSSProperties, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Plus, Search } from "lucide-react";
import { isOnline } from "@/components/alpha/online";
import Link from "@/components/alpha/link";
import { Button } from "@/components/alpha/button";
import { buttonVariants } from "@/components/alpha/button-variants";
import { Field, NumberInput } from "@/components/alpha/field";
import { Sheet, SheetContent } from "@/components/alpha/sheet";
import { Tag } from "@/components/alpha/tag";
import { useAlphaToast } from "@/components/alpha/toast";
import { lowCounter, useNavCount } from "@/components/alpha/shell/nav-counts";
import { setStockThresholdAction } from "@/app/(private)/admin/inventory/actions";
import { money } from "@/lib/alpha/format";
import type { StockLevel } from "@/lib/business/service";
import {
  attemptFor,
  avgCost,
  byName,
  reorderLine,
  isLow,
  matchesSearch,
  parseThreshold,
  settles,
  stockTotals,
  vialCount,
  type ThresholdAttempt,
} from "@/lib/business/stock";
import { cn } from "@/lib/utils";
import { RecordButton } from "@/components/records/record-provider";
import { SIGNAL_MAIN } from "./frame";

type Filter = "all" | "low";

/** Group only the matching strengths. The distribution above search always describes all stock. */
function byPeptide(items: StockLevel[]) {
  const groups = new Map<string, StockLevel[]>();
  for (const item of [...items].sort(byName)) {
    const group = groups.get(item.peptideId);
    if (group) group.push(item);
    else groups.set(item.peptideId, [item]);
  }
  return Array.from(groups, ([id, levels]) => ({ id, name: levels[0].peptideName, levels, vials: stockTotals(levels).vials }));
}

function LevelMeter({ item }: { item: StockLevel }) {
  const max = Math.max(item.onHand, item.threshold * 3, 1);
  return (
    <span className="smt" aria-hidden style={{ "--p": item.onHand / max, "--t": item.threshold / max } as CSSProperties}>
      <u />
      {item.threshold > 0 && <i />}
    </span>
  );
}

export function StockScreen({ items, initialFilter }: { items: StockLevel[]; initialFilter: Filter }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>(initialFilter);
  // The open sheet: its item and this opening's token. A submission that
  // finishes late (a Retry from a toast) closes only the opening it was made
  // in, never one opened later, even for the same item.
  const [sheet, setSheet] = useState<{ itemId: string; token: number } | null>(null);
  const openings = useRef(0);
  const openSheet = useCallback((itemId: string) => {
    openings.current += 1;
    setSheet({ itemId, token: openings.current });
  }, []);
  const finished = useCallback((token: number) => setSheet((current) => (current?.token === token ? null : current)), []);
  const totals = stockTotals(items);
  const low = items.filter(isLow);
  useNavCount("stock", lowCounter(low.length));

  const groups = byPeptide(items.filter((item) => matchesSearch(item, query) && (filter !== "low" || isLow(item))));
  const distribution = byPeptide(items)
    .filter((group) => group.vials > 0)
    .sort((a, b) => b.vials - a.vials);
  // The first three colors identify individual peptides. Combine the neutral
  // segments for larger catalogs, keeping every strength in the racks below.
  const split =
    distribution.length <= 4
      ? distribution
      : [
          ...distribution.slice(0, 3),
          {
            id: "others",
            name: "+" + (distribution.length - 3),
            vials: distribution.slice(3).reduce((sum, p) => sum + p.vials, 0),
          },
        ];
  const open = items.find((i) => i.id === sheet?.itemId) ?? null;
  return (
    <main className={SIGNAL_MAIN} data-testid={items.length ? "stock" : "stock-empty"}>
      <header className="zb">
        <h1 className="zh">Stock</h1>
        <i className="sp" />
        {!!items.length && (
          <RecordButton kind="purchase" size="icon" aria-label="Record purchase" className="zi a">
            <Plus className="ic" aria-hidden />
          </RecordButton>
        )}
      </header>
      {!items.length ? (
        <EmptyStockPanel className="mt-4" />
      ) : (
        <>
          <section className="shr rvl in" data-testid="stock-summary" aria-label={"Stock on hand, " + vialCount(totals.vials)}>
            <div className="kk">
              <span>Vials on hand</span>
              <span>{money(totals.value)} at cost</span>
            </div>
            <p className="bbig lf" style={{ "--length": totals.vials.toLocaleString("en-CA").length } as CSSProperties}>
              <strong>{totals.vials.toLocaleString("en-CA")}</strong>
            </p>
            <div className="ssb" aria-hidden>
              {split.map((g) => (
                <i key={g.id} style={{ flex: g.vials }} />
              ))}
            </div>
            <div className="blg slg">
              {split.map((g) => (
                <span key={g.id}>
                  <i className="sdt" />
                  {g.name} · {g.vials.toLocaleString("en-CA")}
                </span>
              ))}
            </div>
          </section>
          <div className="bfl" style={{ marginTop: 18 }}>
            <label className="zsr">
              <Search className="ic" aria-hidden />
              <input
                aria-label="Search stock"
                inputMode="search"
                autoComplete="off"
                spellCheck={false}
                placeholder={"Search " + items.length + (items.length === 1 ? " item" : " items")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div className="zq f" role="group" aria-label="Stock">
              <button aria-pressed={filter === "all"} data-testid="filter-all" onClick={() => setFilter("all")}>
                All {items.length}
              </button>
              <button aria-pressed={filter === "low"} data-testid="filter-low" onClick={() => setFilter("low")}>
                Low {low.length}
              </button>
            </div>
          </div>
          <div className="rvl in">
            {!groups.length && (
              <p className="zld" data-testid="stock-no-match">
                {!query.trim() ? "Nothing is below its reorder level." : "No stock item matches “" + query.trim() + "”."}
              </p>
            )}
            {groups.map((group) => (
              <section key={group.id} className="srk" aria-label={group.name} data-testid="stock-rack">
                <header>
                  <h2>{group.name}</h2>
                  <span>{vialCount(group.vials)}</span>
                </header>
                <div className="stg">
                  {group.levels.map((item) => (
                    <button
                      className={cn("stl", isLow(item) && "lo")}
                      key={item.id}
                      onClick={() => openSheet(item.id)}
                      data-testid="stock-row"
                      aria-label={item.label + ", " + vialCount(item.onHand) + (isLow(item) ? ", low" : "")}
                    >
                      <span className="smg">{item.strengthMg} mg</span>
                      <strong data-testid="stock-count">{item.onHand.toLocaleString("en-CA")}</strong>
                      <LevelMeter item={item} />
                      <small>{isLow(item) ? reorderLine(item.threshold) : money(item.valueAtCost)}</small>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
          <ThresholdSheet item={open} token={sheet?.token ?? 0} onClose={() => setSheet(null)} onDone={finished} />
        </>
      )}
    </main>
  );
}

function changedBy(item: StockLevel) {
  return item.thresholdChangedAt
    ? `Set by ${item.thresholdChangedBy ?? "an admin"} · ${new Date(item.thresholdChangedAt).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Toronto" })}`
    : "Default reorder level, never changed";
}

export function ItemLevel({ item }: { item: StockLevel }) {
  const [token, setToken] = useState<number | null>(null);
  const next = useRef(0);
  const average = avgCost(item);
  return (
    <section className={cn("zc sih rvl in mt-4", isLow(item) && "lo")} aria-label="On hand">
      <div className="kk">
        <span>Vials on hand</span>
        <span>{money(item.valueAtCost)} at cost</span>
      </div>
      <p className={cn("bbig lf", isLow(item) && "m")}>
        <strong data-testid="on-hand" data-zero={item.onHand === 0 || undefined}>
          {item.onHand.toLocaleString("en-CA")}
        </strong>
      </p>
      <LevelMeter item={item} />
      <button className="zr" onClick={() => setToken(++next.current)}>
        <span className="nm">
          <b>Reorder at {item.threshold}</b>
          <small>{changedBy(item)}</small>
        </span>
        {isLow(item) && <em className="btg o m">Low</em>}
        <ChevronRight className="ic" aria-hidden />
      </button>
      <div className="zk3" style={{ gridTemplateColumns: "repeat(2,minmax(0,1fr))" }}>
        <div>
          <small>Avg cost</small>
          <b>{average ? money(average) : "—"}</b>
        </div>
        <div>
          <small>Sold 30 d</small>
          <b>{item.sold30d.toLocaleString("en-CA")}</b>
        </div>
      </div>
      <ThresholdSheet
        item={token === null ? null : item}
        token={token ?? 0}
        onClose={() => setToken(null)}
        onDone={(saved) => setToken((current) => (current === saved ? null : current))}
        detail
      />
    </section>
  );
}

/** A6a's block on its own (the screen above, and the component gallery). */
export function EmptyStockPanel({ className }: { className?: string }) {
  return (
    <section className={cn("rounded-now border-[1.5px] border-dashed border-ink-3 px-5 pt-[22px] pb-5 laptop:max-w-[560px]", className)}>
      <div className="flex items-baseline gap-2 text-ink-3">
        <span className="text-[64px] leading-[0.85] font-semibold tracking-[-0.05em]">0</span>
        <span className="font-mono text-[17px]">vials</span>
      </div>
      <h2 className="mt-[18px] text-[22px] font-semibold tracking-[-0.015em]">No stock recorded yet</h2>
      <p className="mt-1.5 text-[15px] leading-[1.45] text-ink-2">
        Record a purchase to add the first peptide and vial strength. Sales can be recorded once there&apos;s stock.
      </p>
      <RecordButton kind="purchase" variant="ink" size="lg" className="mt-[18px] w-full text-base">
        Record a purchase
      </RecordButton>
    </section>
  );
}

const THRESHOLD_FAILED = "Couldn't save. Your entry is still here.";

/** An item's sheet: its figures and its reorder level (the per-item low-stock threshold). */
function ThresholdSheet({
  item,
  token,
  onClose,
  onDone,
  detail = false,
}: {
  detail?: boolean;
  item: StockLevel | null;
  /** This opening (each opening is a fresh sheet, even for the same item). */
  token: number;
  onClose: () => void;
  /** A submission made in opening `token` finished (saved or replayed). */
  onDone: (token: number) => void;
}) {
  return (
    <Sheet open={item !== null} onOpenChange={(next) => (next ? undefined : onClose())}>
      {item ? <ThresholdContent detail={detail} key={token} item={item} token={token} onDone={onDone} /> : null}
    </Sheet>
  );
}

function ThresholdContent({
  item,
  token,
  onDone,
  detail,
}: {
  detail: boolean;
  item: StockLevel;
  token: number;
  onDone: (token: number) => void;
}) {
  const router = useRouter();
  const toast = useAlphaToast();
  const [text, setText] = useState(String(item.threshold));
  // The level every Save compares against (compare-and-set in the database):
  // the one this sheet was opened with, or the one a refusal then showed.
  // Never taken from a refresh the admin hasn't seen.
  const [expected, setExpected] = useState(item.threshold);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // The submission still waiting for a sure answer in this opening: Retry and
  // Save with the same value reuse its request key (a replay if it was saved).
  const pending = useRef<ThresholdAttempt | null>(null);
  const average = avgCost(item);
  // A Retry from a toast can answer after this sheet has closed.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const send = async (attempt: ThresholdAttempt) => {
    if (!isOnline()) return; // offline: the toast's Retry waits for the connection; nothing is sent
    // It may have been saved: Retry sends the same attempt (the same request key).
    const unsure = () => toast.error({ message: THRESHOLD_FAILED, action: { label: "Retry", onAction: () => void send(attempt) } });
    setSaving(true);
    try {
      const result = await setStockThresholdAction({
        requestKey: attempt.key,
        stockItemId: item.id,
        expected: attempt.expected,
        threshold: attempt.value,
      });
      // Saved, replayed or refused: the next submission is a new edit. An
      // unsure answer keeps the attempt (lib/business/stock.ts settles).
      if (settles(result) && pending.current === attempt) pending.current = null;
      if (result.unsure) {
        unsure();
        return;
      }
      if (result.error) {
        // Changed since it was shown: the sheet stays open with the entry, and
        // the next Save is a decision over the level the message names.
        const current = result.changed?.threshold;
        if (current !== undefined && current !== null) setExpected(current);
        if (mounted.current) setError(result.error);
        else toast.error({ message: `${item.label}: ${result.error}` });
        return;
      }
      toast.success({
        message: result.replayed
          ? `${item.label}: this change was already saved. The list shows the current level.`
          : `${item.label}: reorder at ${vialCount(result.threshold ?? attempt.value)}`,
      });
      router.refresh();
      onDone(token);
    } catch {
      // No answer at all (the connection dropped).
      unsure();
    } finally {
      if (mounted.current) setSaving(false);
    }
  };

  const save = () => {
    // Offline, a save waits for the connection (the button is disabled; this covers Enter and keyboard submits).
    if (!isOnline()) return;
    const parsed = parseThreshold(text);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setError(null);
    const attempt = attemptFor(pending.current, parsed.value, expected, () => crypto.randomUUID());
    pending.current = attempt;
    void send(attempt);
  };

  return (
    <SheetContent
      className="biz"
      title={item.label}
      context={`${vialCount(item.onHand)} on hand · ${money(item.valueAtCost)} at cost`}
      size="auto"
      footer={
        <>
          {!detail && (
            <Link
              href={`/admin/inventory/${item.id}`}
              className={cn(buttonVariants({ variant: "outline", size: "lg" }), "px-4 text-[15px] laptop:h-12")}
            >
              Purchases and sales
            </Link>
          )}
          <Button needsConnection size="lg" className="laptop:h-12" saving={saving} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <dl className="mx-2 grid grid-cols-3 gap-3 text-[13px]" data-testid="stock-sheet-figures">
        <div>
          <dt className="text-ink-3">Avg cost</dt>
          <dd className="mt-0.5 text-[17px] font-semibold">{average ? money(average) : "—"}</dd>
        </div>
        <div>
          <dt className="text-ink-3">Sold 30 d</dt>
          <dd className="mt-0.5 text-[17px] font-semibold">{item.sold30d.toLocaleString("en-CA")}</dd>
        </div>
        <div>
          <dt className="text-ink-3">Status</dt>
          <dd className={cn("mt-0.5 text-[17px] font-semibold", isLow(item) && "text-low")}>
            {isLow(item) ? <Tag tone="low">Low</Tag> : "In stock"}
          </dd>
        </div>
      </dl>
      <form
        className="mx-2 mt-2"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Field label="Reorder at" description="Low when fewer vials than this are on hand. 0 never flags this item." error={error}>
          <NumberInput
            name="threshold"
            inputMode="numeric"
            value={text}
            onChange={(event) => setText(event.currentTarget.value)}
            unit="vials"
          />
        </Field>
        <p className="mt-2 font-mono text-[12px] text-ink-3" data-testid="threshold-changed">
          {changedBy(item)}
        </p>
        <button type="submit" hidden />
      </form>
    </SheetContent>
  );
}
