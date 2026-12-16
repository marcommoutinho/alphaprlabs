"use client";

import { useEffect, useRef } from "react";
import { ChevronRight, Minus, Plus, X } from "lucide-react";
import { money } from "@/lib/alpha/format";
import { INVENTORY_LIMITS, parseCad, parseVials, PRICE_INVALID } from "@/lib/inventory/rules";
import { ITEM_REQUIRED, onHandLabel, onlyOnHand, saleNow, type SalePreview } from "@/lib/records/forms";
import type { RecordItem } from "@/lib/records/service";
import { cn } from "@/lib/utils";
import { PartNote, useJson, useSettled } from "./parts";

export type SaleDraft = { key: number; itemId: string; vials: string; price: string };
export type PreviewAnswer = { request: string; preview: SalePreview | null };

export function saleLineState(draft: SaleDraft, items: RecordItem[], answer: PreviewAnswer | undefined, round: number) {
  const item = items.find((entry) => entry.id === draft.itemId);
  const count = parseVials(draft.vials);
  const amount = parseCad(draft.price, PRICE_INVALID);
  const quantity = count.ok ? count.value : null;
  const price = amount.ok ? amount.value : null;
  const url = item && quantity && quantity <= item.onHand
    ? `/admin/records/sale-preview?item=${item.id}&vials=${quantity}` : null;
  const request = `${round}:${url}`;
  const current = url && answer?.request === request ? answer : null;
  const preview = current?.preview ?? null;
  const onHand = preview?.onHand ?? item?.onHand ?? 0;
  const short = Boolean(item && quantity && (quantity > onHand || preview?.short));
  const errors = {
    item: item ? null : ITEM_REQUIRED,
    vials: !count.ok ? count.error : short ? onlyOnHand(onHand) : null,
    price: amount.ok ? null : amount.error,
  };
  return {
    draft, item, quantity, price, onHand, short, errors, preview, url, request, round,
    pending: !!url && !current, failed: !!current && !preview,
    now: saleNow({ quantity, price, preview }),
  };
}

type Line = ReturnType<typeof saleLineState>;

export function SaleItem({
  line, items, used, showErrors, onEdit, onRemove, onPreview,
}: {
  line: Line;
  items: RecordItem[];
  used: Set<string>;
  showErrors: boolean;
  onEdit: (changes: Partial<Omit<SaleDraft, "key">>) => void;
  onRemove?: () => void;
  onPreview: (key: number, answer: PreviewAnswer) => void;
}) {
  const { draft, item, errors, quantity, price, onHand, now, request, url } = line;
  const { key, itemId, vials } = draft;
  const picker = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (!key) return;
    picker.current?.focus({ preventScroll: true });
    picker.current?.closest("fieldset")?.scrollIntoView({ block: "nearest" });
    // Open immediately where the browser permits it. Embedded browsers
    // can require a second tap on the already-focused native select.
    try { picker.current?.showPicker?.(); } catch { /* user activation required */ }
  }, [key]);

  // One preview per line. Editing a price or a different line never
  // reloads this one. Only the current request can enable submission.
  const settled = useSettled(url);
  const [load] = useJson<SalePreview>(settled === url ? url : null, line.round);
  useEffect(() => {
    if (!load || load.status === "loading") return;
    const preview = load.status === "ready" && load.data.stockItemId === itemId && load.data.quantity === quantity
      ? load.data : null;
    onPreview(key, { request, preview });
  }, [load, itemId, quantity, key, request, onPreview]);

  const itemError = showErrors && errors.item;
  const vialError = (showErrors || line.short) && errors.vials;
  const priceError = showErrors && errors.price;
  const step = (by: number) => onEdit({ vials: String(Math.min(INVENTORY_LIMITS.vials, Math.max(1, (quantity ?? 0) + by))) });
  const label = item?.label ?? "Choose an item";
  const iconButton = "flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl disabled:opacity-40";
  return (
    <fieldset
      data-testid="sale-line"
      aria-label={label}
      className={cn("min-w-0 scroll-mb-24 rounded-[20px] border bg-surface p-1.5", itemError || vialError || priceError ? "border-missed" : "border-line")}
    >
      <div className="flex items-center">
        <div className="relative flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-xl px-2 py-1 focus-within:ring-2 focus-within:ring-signal">
          <div className="min-w-0 flex-1">
            <div className="text-base leading-5 font-semibold [overflow-wrap:anywhere]">{label}</div>
            {item && <div className="font-mono text-xs text-ink-3">{onHandLabel(onHand)}</div>}
          </div>
          <ChevronRight className="size-4 shrink-0" aria-hidden />
          <select
            ref={picker}
            aria-label="Item"
            data-testid="sale-item"
            value={itemId}
            aria-invalid={!!itemError}
            onChange={(event) => onEdit({ itemId: event.currentTarget.value })}
            className="absolute inset-0 size-full cursor-pointer appearance-none text-base opacity-0"
          >
            <option value="" disabled>Choose an item</option>
            {items.map((option) => {
              const taken = option.id !== itemId && used.has(option.id);
              return (
                <option key={option.id} value={option.id} disabled={taken || !option.onHand}>
                  {option.label} · {taken ? "In sale" : onHandLabel(option.onHand)}
                </option>
              );
            })}
          </select>
        </div>
        {onRemove && (
          <button type="button" aria-label={`Remove ${label}`} className={cn(iconButton, "text-ink-3")} onClick={onRemove}>
            <X className="size-[18px]" aria-hidden />
          </button>
        )}
      </div>
      <div className="grid grid-cols-[minmax(124px,auto)_minmax(0,1fr)] items-center gap-1.5 px-1 pb-1">
        <div className={cn("flex items-center justify-between rounded-[14px] bg-sunken", vialError && "ring-1 ring-missed")}>
          <button type="button" aria-label="Fewer" className={iconButton} disabled={quantity === 1} onClick={() => step(-1)}>
            <Minus className="size-[18px]" aria-hidden />
          </button>
          <input
            aria-label="Vials" data-testid="sale-vials" inputMode="numeric" autoComplete="off"
            value={vials} aria-invalid={!!vialError} onChange={(event) => onEdit({ vials: event.target.value })}
            onFocus={(event) => event.currentTarget.select()}
            className="h-11 min-w-0 bg-transparent text-center text-lg font-semibold"
            style={{ width: `${Math.max(3, Math.min(6, vials.length))}ch` }}
          />
          <button type="button" aria-label="More" className={iconButton} disabled={quantity === INVENTORY_LIMITS.vials} onClick={() => step(1)}>
            <Plus className="size-[18px]" aria-hidden />
          </button>
        </div>
        <label className={cn("flex h-11 min-w-0 items-center gap-1 rounded-[14px] border px-2.5 focus-within:ring-2 focus-within:ring-signal", priceError ? "border-missed" : "border-line")}>
          <span aria-hidden>$</span>
          <input
            aria-label="Price per vial" data-testid="sale-price" inputMode="decimal" autoComplete="off"
            value={draft.price} aria-invalid={!!priceError} placeholder="0.00" onChange={(event) => onEdit({ price: event.target.value })}
            className="w-0 min-w-0 flex-1 bg-transparent text-lg font-semibold outline-none placeholder:text-ink-3"
          />
          <span className="font-mono text-xs text-ink-3">CAD</span>
        </label>
      </div>
      {itemError && <PartNote error>{itemError}</PartNote>}
      {vialError && <PartNote error testId="sale-vials-error">{vialError}</PartNote>}
      {priceError && <PartNote error testId="sale-price-error">{priceError}</PartNote>}
      <div className="flex flex-wrap justify-between gap-x-2 px-2 pb-1 text-[13px] text-ink-2">
        <span>{quantity ?? "—"} × {price === null ? "—" : money(price)}</span>
        <span data-testid="sale-subtotal">{now.revenue === null ? "—" : money(now.revenue)}</span>
      </div>
    </fieldset>
  );
}
