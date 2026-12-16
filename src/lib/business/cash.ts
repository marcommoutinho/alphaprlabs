import { Dec, normalizeDecimal } from "@/lib/calculator/decimal";
import type { Cash } from "./cash-service";

export function reserveAmount(value: unknown) {
  const text = normalizeDecimal(value);
  return text && /^(?:\d{1,18}(?:\.\d{0,2})?|\.\d{1,2})$/.test(text) ? new Dec(text) : null;
}

/** The previous reserve stays put. Only the new receipts can be split. */
export function cashSplit(cash: Pick<Cash, "reserve" | "collected">, input: string) {
  const prior = new Dec(cash.reserve);
  const pool = prior.plus(cash.collected);
  const target = reserveAmount(input);
  const valid = !!target && target.gte(prior) && target.lte(pool) && pool.gt(prior);
  const keep = valid ? target : prior;
  return { prior, pool, valid, keep, added: keep.minus(prior), distribute: pool.minus(keep) };
}

export function purchaseReserve(cash: Pick<Cash, "reserve" | "collected">, cost: string | null) {
  const balance = new Dec(cash.reserve).minus(cost ?? 0);
  const short = Dec.max(balance.negated(), 0);
  return { left: Dec.max(balance, 0), short, collected: new Dec(cash.collected).minus(short) };
}
