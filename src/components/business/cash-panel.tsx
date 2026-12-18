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

const amount = (n: Decimal | string) => money(n, new Dec(n).isInteger() ? 0 : 2);

export function CashPanel({ cash }: { cash: Cash }) {
  const [opening, setOpening] = useState<Cash | null>(null);
  const [saving, setSaving] = useState(false);
  const recorder = useRecorder();
  // Do not start a new decision from a refused or already-recorded snapshot
  // while Next finishes streaming the updated overview.
  const [spentRevision, setSpentRevision] = useState<string>();
  const receipts = new Dec(cash.collected);
  const close = () => setOpening(null);
  return (
    <section className="zc bca" data-testid="cash-panel" aria-label="Cash">
      <div className="bro g">
        <span>
          <b>All-time sales</b>
          <em className="btg">Never resets</em>
        </span>
        <strong>{amount(cash.all_time_sales)}</strong>
      </div>
      <div className="bro g" data-testid="cash-counter">
        <span>
          <b>Cash counter · CAD</b>
          <em className="btg">{receipts.isZero() ? "New period" : "This period"}</em>
        </span>
        <strong className={receipts.lt(0) ? "m" : undefined}>{amount(receipts)}</strong>
      </div>
      <div className="bro">
        <span>Purchase reserve</span>
        <b data-testid="cash-reserve">{amount(cash.reserve)}</b>
      </div>
      <div className="bro">
        <span>Available to distribute</span>
        <b className="a">{amount(Dec.max(0, receipts))}</b>
      </div>
      <button className="zx q" disabled={receipts.lte(0) || spentRevision === cash.revision} onClick={() => setOpening(cash)}>
        Redistribute cash
      </button>
      <Sheet
        open={!!opening}
        onOpenChange={(open) => {
          if (!open && !saving) close();
        }}
      >
        {opening && (
          <CashDecision
            cash={opening}
            retire={() => setSpentRevision(opening.revision)}
            saving={saving}
            setSaving={setSaving}
            close={close}
            purchase={() => {
              close();
              recorder.open("purchase");
            }}
          />
        )}
      </Sheet>
    </section>
  );
}

type Result = Awaited<ReturnType<typeof recordRedistribution>>;

function CashDecision({
  cash,
  retire,
  saving,
  setSaving,
  close,
  purchase,
}: {
  cash: Cash;
  retire: () => void;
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
  const choices = [...new Set([0, 30, 50, 70].map((share) => prior.plus(new Dec(cash.collected).times(share).div(100)).toFixed(2)))];

  async function record() {
    if (!key || !valid || saving) return;
    setSaving(true);
    try {
      const next = await recordRedistribution(key, cash.revision, keep.toFixed(2));
      if (next.status === "changed" || next.status === "recorded") retire();
      setResult(next);
    } catch {
      setResult({ status: "unsure" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <SheetContent
      size="auto"
      className="biz"
      title={["How much to keep for purchases?", "Review", "Recorded"][step]}
      leading={
        recorded && (
          <span className="flex size-11 items-center justify-center rounded-full bg-done-tint text-done">
            <Check aria-hidden />
          </span>
        )
      }
      footer={
        recorded ? (
          <>
            <Button className="flex-1" variant="outline" onClick={close}>
              Done
            </Button>
            <Button onClick={purchase}>Record purchase</Button>
          </>
        ) : refused ? (
          <Button onClick={close}>Close</Button>
        ) : key ? (
          <>
            {!result && (
              <Button className="flex-1" variant="outline" disabled={saving} onClick={() => setKey(null)}>
                Edit
              </Button>
            )}
            <Button needsConnection saving={saving} savingLabel="Recording…" onClick={record}>
              {result ? "Retry" : "Record"}
            </Button>
          </>
        ) : (
          <>
            <Button className="flex-1" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button disabled={!valid} onClick={() => setKey(crypto.randomUUID())}>
              Review
            </Button>
          </>
        )
      }
    >
      <ol className="zdots">
        {["1 Decide", "2 Review", "3 Recorded"].map((name, i) => (
          <li
            key={name}
            aria-current={i === step ? "step" : undefined}
            className={cn("flex-1 border-t-[3px] pt-1", i === step ? "border-signal font-semibold text-ink" : "border-line")}
          >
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
          <p className="zfn">A record only. No money moves, and sales history stays whole.</p>
          {refused && (
            <p role="alert" className="text-missed">
              Cash changed. Review the current balance.
            </p>
          )}
          {result?.status === "unsure" && (
            <p role="alert" className="text-missed">
              {SAVE_UNSURE}
            </p>
          )}
        </>
      ) : (
        <div className="space-y-3 tabular-nums">
          <div aria-hidden className="bsplit">
            {[prior, added, distribute].map((value, i) => (
              <i key={i} className={["pr", "ad", "di"][i]} style={{ width: value.div(pool).times(100).toFixed(6) + "%" }} />
            ))}
          </div>
          <div className="b2" aria-live="polite">
            <div>
              <small>
                <i className="bsw p" />
                Keep
              </small>
              <b data-testid="cash-keep">{valid ? amount(keep) : "—"}</b>
              <em className="btg">incl. {amount(prior)} carried</em>
            </div>
            <div>
              <small>
                <i className="bsw f" />
                Distribute
              </small>
              <b data-testid="cash-distribute">{valid ? amount(distribute) : "—"}</b>
              <em className="btg">of {amount(pool)} pool</em>
            </div>
          </div>
          <div className="zrow">
            <small id="final-reserve">Final reserve</small>
            <label className="bpr w-40">
              <span aria-hidden>$</span>
              <input
                aria-labelledby="final-reserve"
                inputMode="decimal"
                autoComplete="off"
                value={input}
                aria-invalid={!valid}
                className="text-right"
                onChange={(e) => setInput(e.currentTarget.value)}
              />
            </label>
          </div>
          {!valid && (
            <div className="text-sm text-missed" role="alert">
              {amount(prior)} – {amount(pool)} · Use up to 2 decimal places (cents)
            </div>
          )}
          <input
            type="range"
            min={prior.toFixed(2)}
            max={pool.toFixed(2)}
            step="0.01"
            value={keep.toFixed(2)}
            aria-label="Keep"
            aria-valuetext={`Keep ${amount(keep)}, distribute ${amount(distribute)}`}
            className="brg"
            onChange={(e) => setInput(e.currentTarget.value)}
          />
          <div className="zq g2">
            {choices.map((choice) => (
              <button type="button" key={choice} aria-pressed={valid && keep.eq(choice)} onClick={() => setInput(choice)}>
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
    <div className={cn("bro", (large || positive) && "g")}>
      <dt className="text-ink-2">{title}</dt>
      <dd>{large || positive ? <strong>{amount(value)}</strong> : <b>{amount(value)}</b>}</dd>
    </div>
  );
}
