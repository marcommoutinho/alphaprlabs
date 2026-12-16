"use client";

import type Decimal from "decimal.js";
import { Check } from "lucide-react";
import { useState } from "react";
import { recordRedistribution } from "@/app/(private)/admin/business/actions";
import { Button } from "@/components/alpha/button";
import { Sheet, SheetContent } from "@/components/alpha/sheet";
import { useRecorder } from "@/components/records/record-provider";
import { money } from "@/lib/alpha/format";
import { cashSplit } from "@/lib/business/cash";
import type { Cash } from "@/lib/business/cash-service";
import { Dec } from "@/lib/calculator/decimal";
import { SAVE_UNSURE } from "@/lib/records/forms";
import { cn } from "@/lib/utils";
import { Fit } from "./fit";

const label = "text-xs uppercase tracking-[0.05em] text-ink-2";
const tag = "mt-1 inline-block rounded-full border border-line px-2 py-0.5 text-[11px] text-ink-2";
const carried = "bg-[repeating-linear-gradient(45deg,var(--ink)_0_4px,var(--ink-2)_4px_8px)]";
const figure = "font-semibold leading-[1.15] tracking-tight";
const amount = (n: Decimal | string) => money(n, new Dec(n).isInteger() ? 0 : 2);

export function CashPanel({ cash }: { cash: Cash }) {
  const [opening, setOpening] = useState<Cash | null>(null);
  const [saving, setSaving] = useState(false);
  const recorder = useRecorder();
  const receipts = new Dec(cash.collected);
  const close = () => setOpening(null);
  return (
    <section className="mx-3 mt-4 grid grid-cols-2 gap-2 tabular-nums laptop:mx-0 min-[1100px]:grid-cols-[1fr_1fr_1fr_auto] min-[1100px]:items-center" data-testid="cash-panel">
      <div className="rounded-[20px] border border-line bg-surface p-3">
        <div className={label}>All-time sales</div>
        <Fit text={amount(cash.all_time_sales)} max={26} laptopMax={28} className={figure} />
        <span className={tag}>Never resets</span>
      </div>
      <div className="rounded-[20px] border border-line bg-surface p-3" data-testid="cash-counter">
        <div className={label}>Cash counter · CAD</div>
        <Fit text={amount(receipts)} max={26} laptopMax={28} className={figure} />
        <span className={tag}>{receipts.isZero() ? "New period" : "This period"}</span>
      </div>
      <div className="col-span-2 flex flex-col gap-1 px-2 text-sm laptop:col-span-1 laptop:justify-center laptop:px-3">
        <div className="flex flex-wrap justify-between gap-x-2">
          <span className="text-ink-2">Purchase reserve</span><strong data-testid="cash-reserve">{amount(cash.reserve)}</strong>
        </div>
        <div className="flex flex-wrap justify-between gap-x-2">
          <span className="text-ink-2">Available to distribute</span><strong className="text-done">{amount(Dec.max(0, receipts))}</strong>
        </div>
      </div>
      <Button size="md" className="col-span-2 self-center rounded-[16px] laptop:col-span-1" disabled={receipts.lte(0)} onClick={() => setOpening(cash)}>
        Redistribute cash
      </Button>
      <Sheet open={!!opening} onOpenChange={(open) => { if (!open && !saving) close(); }}>
        {opening && (
          <CashDecision cash={opening} saving={saving} setSaving={setSaving} close={close}
            purchase={() => { close(); recorder.open("purchase"); }} />
        )}
      </Sheet>
    </section>
  );
}

type Result = Awaited<ReturnType<typeof recordRedistribution>>;

function CashDecision({ cash, saving, setSaving, close, purchase }: {
  cash: Cash;
  saving: boolean;
  setSaving: (saving: boolean) => void;
  close: () => void;
  purchase: () => void;
}) {
  // Freeze the exact balance being reviewed. A changed revision is refused
  // by the database, even if the balance has returned to the same amount.
  const [input, setInput] = useState(cash.reserve);
  const [key, setKey] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const { prior, pool, valid, keep, added, distribute } = cashSplit(cash, input);
  const recorded = result?.status === "recorded";
  const refused = result?.status === "changed" || result?.status === "invalid";
  const step = recorded ? 2 : key ? 1 : 0;
  const choices = [...new Set([0, 30, 50, 70].map((share) =>
    prior.plus(new Dec(cash.collected).times(share).div(100)).toFixed(2)))];

  async function record() {
    if (!key || !valid || saving) return;
    setSaving(true);
    try {
      setResult(await recordRedistribution(key, cash.revision, keep.toFixed(2)));
    } catch {
      setResult({ status: "unsure" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <SheetContent
      size="auto"
      title={["How much to keep for purchases?", "Review", "Recorded"][step]}
      leading={recorded && <span className="flex size-11 items-center justify-center rounded-full bg-done-tint text-done"><Check aria-hidden /></span>}
      footer={recorded ? (
        <>
          <Button variant="outline" onClick={close}>Done</Button>
          <Button onClick={purchase}>Record purchase</Button>
        </>
      ) : refused ? (
        <Button onClick={close}>Close</Button>
      ) : key ? (
        <>
          {!result && <Button variant="outline" disabled={saving} onClick={() => setKey(null)}>Edit</Button>}
          <Button needsConnection saving={saving} savingLabel="Recording…" onClick={record}>{result ? "Retry" : "Record"}</Button>
        </>
      ) : (
        <Button disabled={!valid} onClick={() => setKey(crypto.randomUUID())}>Review</Button>
      )}
    >
      <ol className="flex gap-1 text-xs text-ink-2">
        {["1 Decide", "2 Review", "3 Recorded"].map((name, i) => (
          <li key={name} aria-current={i === step ? "step" : undefined} className={cn("flex-1 border-t-[3px] pt-1", i === step ? "border-signal font-semibold text-ink" : "border-line")}>
            {name}
          </li>
        ))}
      </ol>
      {recorded ? (
        <dl role="status">
          <Line title="Distributed" value={result.data.distributed} positive />
          <Line title="Reserve held" value={result.data.final_reserve} large />
          <Line title="Cash counter" value="0" />
          <Line title="All-time sales" value={cash.all_time_sales} />
        </dl>
      ) : key ? (
        <>
          <dl>
            <Line title="Collected this period" value={cash.collected} />
            <Line title="Prior reserve (kept)" value={prior} />
            <Line title="Added to reserve" value={added} />
            <Line title="Final reserve" value={keep} large />
            <Line title="To distribute" value={distribute} positive />
          </dl>
          {refused && <p role="alert" className="text-missed">Cash changed. Review the current balance.</p>}
          {result?.status === "unsure" && <p role="alert" className="text-missed">{SAVE_UNSURE}</p>}
        </>
      ) : (
        <div className="space-y-3 tabular-nums">
          <div aria-hidden className="flex h-9 overflow-hidden rounded-[12px] border border-line bg-sunken">
            {[prior, added, distribute].map((value, i) => (
              <i key={i} className={cn("motion-safe:transition-[width]", [carried, "bg-signal", "bg-done"][i])}
                style={{ width: value.div(pool).times(100).toFixed(6) + "%" }} />
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3" aria-live="polite">
            <div>
              <div className={label}><span className="mr-1 inline-block size-2.5 rounded-[3px] bg-signal" />Keep</div>
              <Fit text={valid ? amount(keep) : "—"} max={28} className={figure} />
              <span className={tag}><span className={cn("mr-1 inline-block size-2.5 rounded-[3px]", carried)} />incl. {amount(prior)} carried</span>
            </div>
            <div>
              <div className={label}><span className="mr-1 inline-block size-2.5 rounded-[3px] bg-done" />Distribute</div>
              <Fit text={valid ? amount(distribute) : "—"} max={28} className={cn(figure, "text-done")} />
              <span className={tag}>of {amount(pool)} pool</span>
            </div>
          </div>
          <label className="flex flex-wrap items-center justify-between gap-2">
            <span className={label}>Final reserve</span>
            <input inputMode="decimal" autoComplete="off" value={input} aria-invalid={!valid}
              className="h-11 w-36 rounded-[12px] border border-line bg-surface px-3 text-right font-semibold aria-invalid:border-missed"
              onChange={(e) => setInput(e.currentTarget.value)} />
          </label>
          {!valid && <div className="text-sm text-missed" role="alert">{amount(prior)} – {amount(pool)} · Use up to 2 decimal places (cents)</div>}
          <input type="range" min={prior.toFixed(2)} max={pool.toFixed(2)} step="0.01" value={keep.toFixed(2)}
            aria-label="Keep" aria-valuetext={`Keep ${amount(keep)}, distribute ${amount(distribute)}`}
            className="h-11 w-full accent-signal" onChange={(e) => setInput(e.currentTarget.value)} />
          <div className="flex flex-wrap gap-1.5">
            {choices.map((choice) => (
              <button type="button" key={choice} aria-pressed={valid && keep.eq(choice)} onClick={() => setInput(choice)}
                className="min-h-10 cursor-pointer rounded-full border border-line px-3 py-2 text-sm aria-pressed:border-ink aria-pressed:font-semibold">
                {amount(choice)}
              </button>
            ))}
          </div>
        </div>
      )}
    </SheetContent>
  );
}

function Line({ title, value, large, positive }: { title: string; value: Decimal | string; large?: boolean; positive?: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-line py-2.5">
      <dt className="text-ink-2">{title}</dt>
      <dd className={cn("ml-auto font-semibold tabular-nums", (large || positive) && "text-xl", positive && "text-done")}>{amount(value)}</dd>
    </div>
  );
}
