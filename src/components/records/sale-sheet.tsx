"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { isOnline } from "@/components/alpha/online";
import { Button } from "@/components/alpha/button";
import { buttonVariants } from "@/components/alpha/button-variants";
import { Segmented } from "@/components/alpha/segmented";
import { Sheet, SheetClose, SheetContent } from "@/components/alpha/sheet";
import { useAlphaToast } from "@/components/alpha/toast";
import { recordSaleAction } from "@/app/(private)/admin/inventory/actions";
import { money } from "@/lib/alpha/format";
import { sellerFirst } from "@/lib/business/overview";
import { BUYER_NAME_TOO_LONG, INVENTORY_LIMITS, sumAmounts } from "@/lib/inventory/rules";
import { NO_SELLERS } from "@/lib/inventory/seller-screens";
import {
  BUYER_HELPER,
  BUYER_REQUIRED,
  expectedAllocation,
  NO_ITEMS,
  PREVIEW_UNAVAILABLE,
  RECORDING_PAUSED,
  recordAttempt,
  recordSaleLabel,
  type RecordAttempt,
} from "@/lib/records/forms";
import type { SaleFormData } from "@/lib/records/service";
import { cn } from "@/lib/utils";
import { BuyerField } from "./combos";
import { DateButton, NowLines, PartLabel, PartNote, PickerRow, RecordLoadError, RecordSkeleton, useJson } from "./parts";
import { SaleItem, saleLineState, type PreviewAnswer, type SaleDraft } from "./sale-item";
import { useRecorder } from "./record-provider";

type Opening = { itemId: string | null; token: number };

/** A4 Record a sale (phone: full screen) / D4's drawer (laptop). */
export function SaleSheet({ opening, onClose, onDone }: { opening: Opening | null; onClose: () => void; onDone: (token: number) => void }) {
  return (
    <Sheet open={opening !== null} onOpenChange={(next) => (next ? undefined : onClose())}>
      {opening ? <SaleContent key={opening.token} opening={opening} onDone={onDone} /> : null}
    </Sheet>
  );
}

type Problems = Partial<Record<"seller" | "buyer", string>>;

function SaleContent({ opening, onDone }: { opening: Opening; onDone: (token: number) => void }) {
  const [formRound, setFormRound] = useState(0);
  const [saving, setSaving] = useState(false);
  // Read again after a refusal (onStale): the entry stays while it loads.
  const [form, retryForm] = useJson<SaleFormData>("/admin/records/sale-form", formRound, true);
  const data = form?.status === "ready" ? form.data : null;
  const [soldOn, setSoldOn] = useState("");
  const date = soldOn || data?.today || "";

  return (
    <SheetContent
      className="biz"
      title="Record sale"
      size="screen"
      context={
        data ? (
          <DateButton value={date} max={data.today} onChange={setSoldOn} disabled={saving} label="Sale date" testId="sale-date" />
        ) : (
          " "
        )
      }
      footer={data && data.items.length > 0 ? undefined : <FooterCancelOnly />}
      footerOn="laptop"
    >
      {!form || form.status === "loading" ? (
        <RecordSkeleton />
      ) : form.status === "error" ? (
        <RecordLoadError message={RECORDING_PAUSED} onRetry={retryForm} />
      ) : data!.items.length === 0 ? (
        <NoStock />
      ) : (
        <SaleEntry
          data={data!}
          saving={saving}
          setSaving={setSaving}
          soldOn={date}
          opening={opening}
          onDone={onDone}
          onStale={() => setFormRound((round) => round + 1)}
        />
      )}
    </SheetContent>
  );
}

function FooterCancelOnly() {
  return <SheetClose className={cn(buttonVariants({ variant: "outline", size: "lg" }), "laptop:h-12")}>Cancel</SheetClose>;
}

/** No stock item exists yet: a sale needs a purchase first. */
function NoStock() {
  const recorder = useRecorder();
  return (
    <div className="rounded-[20px] border-[1.5px] border-dashed border-ink-3 px-5 py-5" data-testid="record-no-stock">
      <p className="text-[15px] leading-[1.45] text-ink-2">{NO_ITEMS}</p>
      <Button variant="ink" size="md" className="mt-3" onClick={() => recorder.open("purchase")}>
        Record a purchase
      </Button>
    </div>
  );
}

function SaleEntry({
  data,
  soldOn,
  opening,
  onDone,
  onStale,
  saving,
  setSaving,
}: {
  saving: boolean;
  setSaving: (value: boolean) => void;
  data: SaleFormData;
  soldOn: string;
  opening: Opening;
  onDone: (token: number) => void;
  /** Counts may have changed: read the form's data again (the entry stays). */
  onStale: () => void;
}) {
  const router = useRouter();
  const toast = useAlphaToast();
  const startItem =
    data.items.find((item) => item.id === opening.itemId)?.id ?? data.items.find((item) => item.onHand > 0)?.id ?? data.items[0].id;
  const [drafts, setDrafts] = useState<SaleDraft[]>([{ key: 0, itemId: startItem, vials: "1", price: "" }]);
  const nextKey = useRef(0);
  const [answers, setAnswers] = useState<Record<number, PreviewAnswer>>({});
  const [showErrors, setShowErrors] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const onPreview = useCallback((key: number, answer: PreviewAnswer) => {
    setAnswers((current) => ({ ...current, [key]: answer }));
  }, []);
  const [sellerId, setSellerId] = useState(data.defaultSellerId);
  const [buyer, setBuyer] = useState<{ text: string; accountId: string | null }>({ text: "", accountId: null });
  const [problems, setProblems] = useState<Problems>({});
  const [message, setMessage] = useState<string | null>(null);
  const [previewRound, setPreviewRound] = useState(0);
  // The submission waiting for a sure answer: Retry (or Record with the
  // same entry) reuses its request key, so it's never recorded twice.
  const pending = useRef<RecordAttempt | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const lines = drafts.map((draft) => saleLineState(draft, data.items, answers[draft.key], previewRound));
  const used = new Set(drafts.map((draft) => draft.itemId));
  const multiple = lines.length > 1;
  const short = lines.some((line) => line.short);
  const previewPending = lines.some((line) => line.pending);
  const previewFailed = lines.some((line) => line.failed);
  const retryPreview = () => setPreviewRound((value) => value + 1);
  const total = (field: "revenue" | "cost" | "grossProfit") => {
    const amounts = lines.map((line) => line.now[field]);
    return amounts.every((amount) => amount !== null) ? sumAmounts(amounts) : null;
  };
  const revenue = total("revenue");
  const cost = total("cost");
  const grossProfit = total("grossProfit");
  const costLines = lines.flatMap((line) =>
    line.now.costLines.map((lot) => ({
      ...lot,
      label: multiple ? `${line.item?.label} · ${lot.label}` : lot.label,
      testId: "sale-cost-line",
    })),
  );
  const sellers = data.sellers;
  const firsts = sellers.map((seller) => sellerFirst(seller.name));
  const segmented =
    sellers.length > 0 && sellers.length <= 3 && new Set(firsts.map((name) => name.toLocaleLowerCase("en-CA"))).size === sellers.length;

  const check = (): Problems => {
    const found: Problems = {};
    if (!sellers.some((seller) => seller.id === sellerId)) found.seller = sellers.length ? "Choose who made the sale." : NO_SELLERS;
    const name = buyer.text.trim();
    if (!buyer.accountId && !name) found.buyer = BUYER_REQUIRED;
    else if (!buyer.accountId && name.length > INVENTORY_LIMITS.buyerName) found.buyer = BUYER_NAME_TOO_LONG;
    return found;
  };

  const send = async (payload: Record<string, unknown>, attempt: RecordAttempt) => {
    if (!isOnline() || pending.current !== attempt) return; // offline: the toast's Retry waits for the connection; nothing is sent
    const unsure = (text: string) =>
      toast.error({ message: text, action: { label: "Retry", onAction: () => void send(payload, attempt) } });
    setSaving(true);
    try {
      const result = await recordSaleAction(payload);
      if (!result.unsure && pending.current === attempt) pending.current = null;
      if (result.unsure) {
        unsure(result.error ?? "Couldn't confirm it was recorded.");
        return;
      }
      if (result.stockChanged) {
        // Nothing was recorded: a new preview (and new counts) before recording again.
        if (mounted.current) setMessage(result.error ?? null);
        else toast.error({ message: result.error ?? "Stock changed. Nothing was recorded." });
        setPreviewRound((round) => round + 1);
        onStale();
        return;
      }
      if (result.error) {
        if (mounted.current) setMessage(result.error);
        else toast.error({ message: result.error });
        return;
      }
      if (result.stockItemId && result.toast) {
        toast.success({
          message: result.toast,
          action: multiple ? { label: "View", onAction: () => router.push(`/admin/ledger?from=${soldOn}&to=${soldOn}`) } : undefined,
        });
        router.refresh();
        onDone(opening.token);
        return;
      }
      if (result.toast) {
        toast.error({ message: result.toast });
        onStale();
      }
    } catch {
      // No answer at all (the connection dropped): it may have been recorded.
      unsure("Couldn't confirm it was recorded. Retry sends the same sale, so it's never recorded twice.");
    } finally {
      if (mounted.current) setSaving(false);
    }
  };

  const record = (form: HTMLFormElement) => {
    // Offline, a save waits for the connection (the button is disabled; this covers Enter and keyboard submits).
    if (!isOnline() || saving) return;
    const found = check();
    setShowErrors(true);
    setProblems(found);
    setMessage(null);
    if (Object.keys(found).length || lines.some((line) => !line.preview || Object.values(line.errors).some(Boolean))) {
      requestAnimationFrame(() => {
        const invalid = form.querySelector<HTMLElement>('[aria-invalid="true"]');
        invalid?.focus({ preventScroll: true });
        invalid?.scrollIntoView({ block: "center" });
      });
      return;
    }
    const entry = {
      soldOn,
      items: lines.map(({ draft, quantity, price }) => ({
        stockItemId: draft.itemId,
        quantity: String(quantity),
        unitPrice: price,
      })),
      sellerId,
      buyerType: buyer.accountId ? "account" : "outside",
      buyerProfileId: buyer.accountId ?? "",
      buyerName: buyer.accountId ? "" : buyer.text.trim(),
    };
    // The key follows the entry, not the preview: a replay is the same sale
    // whatever stock has done since.
    const attempt = recordAttempt(pending.current, entry, () => crypto.randomUUID());
    pending.current = attempt;
    const items = entry.items.map((line, index) => ({ ...line, expectedAllocation: expectedAllocation(lines[index].preview!) }));
    void send({ ...entry, items, idempotencyKey: attempt.key }, attempt);
  };

  const blocked = saving || short || previewFailed || previewPending || sellers.length === 0;

  return (
    <form
      noValidate
      className="flex flex-1 flex-col"
      data-testid="sale-form"
      onSubmit={(event) => {
        event.preventDefault();
        record(event.currentTarget);
      }}
    >
      <fieldset disabled={saving} className="flex min-w-0 flex-col">
        {lines.map((line) => (
          <SaleItem
            key={line.draft.key}
            line={line}
            items={data.items}
            used={used}
            showErrors={showErrors}
            onPreview={onPreview}
            onEdit={(changes) => {
              setDrafts((rows) => rows.map((row) => (row.key === line.draft.key ? { ...row, ...changes } : row)));
              setMessage(null);
            }}
            onRemove={
              multiple
                ? () => {
                    setDrafts((rows) => rows.filter((row) => row.key !== line.draft.key));
                    setMessage(null);
                  }
                : undefined
            }
          />
        ))}
        <button
          type="button"
          className="bad disabled:opacity-50"
          disabled={used.has("") || !data.items.some((item) => item.onHand > 0 && !used.has(item.id))}
          onClick={() => {
            const key = ++nextKey.current;
            setDrafts((rows) => [...rows, { key, itemId: "", vials: "1", price: "" }]);
            setMessage(null);
          }}
        >
          + Add item
        </button>
        <div>
          <PartLabel id="seller-label">Seller</PartLabel>
          <div className="mt-1.5">
            {segmented ? (
              <Segmented<string>
                aria-labelledby="seller-label"
                value={sellerId}
                onValueChange={setSellerId}
                options={sellers.map((seller, index) => ({ value: seller.id, label: firsts[index] }))}
              />
            ) : sellers.length > 0 ? (
              <PickerRow
                label="Seller"
                testId="sale-seller"
                value={sellers.find((seller) => seller.id === sellerId)?.label ?? "Choose the seller"}
                options={sellers.map((seller) => ({ value: seller.id, label: seller.label }))}
                selected={sellerId}
                placeholder="Choose the seller"
                onSelect={setSellerId}
                invalid={Boolean(problems.seller)}
              />
            ) : null}
          </div>
          {problems.seller ? (
            <PartNote error testId="sale-seller-error">
              {problems.seller}
            </PartNote>
          ) : null}
        </div>

        <div>
          <PartLabel>Buyer</PartLabel>
          <div className="mt-1.5">
            <BuyerField
              buyers={data.buyers}
              text={buyer.text}
              accountId={buyer.accountId}
              onChange={(next) => {
                setBuyer(next);
                if (problems.buyer) setProblems((current) => ({ ...current, buyer: undefined }));
              }}
              invalid={Boolean(problems.buyer)}
              describedBy="buyer-note"
            />
          </div>
          <div id="buyer-note">
            <PartNote error={Boolean(problems.buyer)} testId={problems.buyer ? "sale-buyer-error" : "buyer-helper"}>
              {problems.buyer ?? BUYER_HELPER}
            </PartNote>
          </div>
        </div>
      </fieldset>

      <section className="zc bnow" data-testid="sale-now" aria-live="polite" aria-busy={previewPending || undefined}>
        <div className="kk">Gross profit on this sale</div>
        <div className="bbig lf">
          <strong data-testid="sale-gross-profit">{grossProfit !== null ? money(grossProfit) : "—"}</strong>
          <small>CAD</small>
        </div>
        <NowLines
          lines={[
            {
              key: "revenue",
              label: multiple ? `Revenue · ${lines.length} items` : lines[0].now.revenueLabel,
              amount: revenue !== null ? money(revenue) : "—",
              testId: "sale-revenue",
            },
            ...(cost !== null
              ? multiple
                ? [
                    {
                      key: "cost",
                      label: (
                        <button
                          type="button"
                          aria-expanded={expanded}
                          onClick={() => setExpanded(!expanded)}
                          className="cursor-pointer underline underline-offset-2"
                        >
                          Cost detail
                        </button>
                      ),
                      amount: `− ${money(cost)}`,
                    },
                    ...(expanded ? costLines : []),
                  ]
                : costLines
              : [
                  {
                    key: "cost",
                    testId: "sale-cost-line",
                    label: short ? "Cost · not enough stock" : previewFailed ? PREVIEW_UNAVAILABLE : "Cost",
                    amount: previewFailed ? (
                      <button type="button" onClick={retryPreview} className="cursor-pointer text-ink underline underline-offset-2">
                        Try again
                      </button>
                    ) : (
                      "—"
                    ),
                  },
                ]),
          ]}
        />
      </section>

      {message ? (
        <p role="alert" className="px-1 text-[14px] font-medium text-missed" data-testid="sale-message">
          {message}
        </p>
      ) : null}

      <RecordFooter>
        <Button
          needsConnection
          type="submit"
          size="lg"
          className="laptop:h-12"
          saving={saving}
          savingLabel="Recording…"
          disabled={blocked && !saving}
          data-testid="record-sale"
        >
          {recordSaleLabel(revenue)}
        </Button>
      </RecordFooter>
    </form>
  );
}

/**
 * The sheet's footer, rendered from inside the form (so Enter and the
 * button submit it): pinned to the bottom of the scroll area on the phone
 * (56 px signal button over the paper), with Cancel beside it on a laptop.
 */
export function RecordFooter({ children }: { children: React.ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-[max(14px,env(safe-area-inset-bottom))] after:bg-paper -mx-3 mt-auto -mb-3.5 flex gap-2 border-t border-line bg-paper px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] laptop:-mx-6 laptop:px-6 laptop:pb-5 [&>*:last-child]:flex-1">
      <SheetClose className={cn(buttonVariants({ variant: "outline", size: "lg" }), "hidden w-[100px] laptop:inline-flex laptop:h-12")}>
        Cancel
      </SheetClose>
      {children}
    </div>
  );
}
