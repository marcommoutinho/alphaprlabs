"use client";

import { ChevronLeft } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import Link from "@/components/alpha/link";
import { Button } from "@/components/alpha/button";
import { SegmentedLinks } from "@/components/alpha/segmented";
import { Skeleton, SkeletonRegion } from "@/components/alpha/skeleton";
import { useAlphaToast } from "@/components/alpha/toast";
import { SAVE_FAILED_MESSAGE } from "@/lib/app/save";

import { OFFLINE_REASON, useOnline } from "@/components/alpha/online";

export const SUPPLIES_MAIN = "signal-research zs";

const TABS = [
  { key: "vials", label: "Vials", href: "/app/supplies" },
  { key: "supplements", label: "Supplements", href: "/app/supplements" },
] as const;

export type SuppliesTab = (typeof TABS)[number]["key"];

export function SuppliesHeader({
  current,
  tracking,
  pending,
  onToggle,
}: {
  current: SuppliesTab;
  tracking: boolean;
  pending: boolean;
  onToggle: (next: boolean) => void;
}) {
  const online = useOnline();
  return (
    <>
      <nav aria-label="Supplies" className="zb justify-between">
        <Link href="/app/me" className="bk">
          <ChevronLeft size={18} aria-hidden />
          Me
        </Link>
      </nav>
      <SegmentedLinks links={TABS} current={current} label="Vials or supplements" className="zq f" />
      <header className="zrow">
        <h1 className="zh">{current === "vials" ? "Vials" : "Supplements"}</h1>
        <button
          type="button"
          className="zt"
          disabled={pending || !online}
          aria-busy={pending || undefined}
          aria-description={!online ? OFFLINE_REASON : undefined}
          role="switch"
          aria-checked={tracking}
          onClick={() => onToggle(!tracking)}
          aria-label={current === "vials" ? "Vial tracking" : "Supplement tracking"}
        >
          <i />
        </button>
      </header>
    </>
  );
}

export function SuppliesLoading({ label, current }: { label: string; current: SuppliesTab }) {
  return (
    <main className={SUPPLIES_MAIN}>
      <SkeletonRegion label={label}>
        <Skeleton className="my-3 h-11 rounded-full" />
        <header className="zrow">
          <h1 className="zh">{current === "vials" ? "Vials" : "Supplements"}</h1>
        </header>
        <Skeleton className="mt-2 h-[150px] rounded-group" />
        <Skeleton className="mt-2 h-[68px] rounded-group" />
        <Skeleton className="mt-2 h-[68px] rounded-group" />
      </SkeletonRegion>
    </main>
  );
}

export function TrackingNote({ note }: { note: string }) {
  return (
    <p className="zfn" data-testid="tracking-note">
      {note}
    </p>
  );
}

/** A tracking-off block with "Turn on" (the list is hidden while it is off). */
export function TrackingOff({
  title,
  body,
  pending,
  onTurnOn,
  testId,
}: {
  title: string;
  body: string;
  pending: boolean;
  onTurnOn: () => void;
  testId: string;
}) {
  return (
    <section className="zc" data-testid={testId}>
      <h2 className="text-[17px] font-semibold">{title}</h2>
      <p className="zld">{body}</p>
      <Button needsConnection variant="outline" size="md" className="zp mt-3.5" saving={pending} onClick={onTurnOn}>
        Turn on
      </Button>
    </section>
  );
}

type ActionResult = { error?: string; toast?: string; tone?: string; saved?: boolean };

/**
 * Runs a server action for a sheet: an inline error under the form, or a
 * toast (success: role="status"; error: role="alert"); `onSaved` when it
 * went through. A redirect (the session ended) goes to Next.js.
 */
export function useSheetAction<I, Result extends ActionResult>(action: (input: I) => Promise<Result>) {
  const toast = useAlphaToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (input: I, onSaved?: (result: Result) => void) => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      let result: Result;
      try {
        result = await action(input);
      } catch (caught) {
        unstable_rethrow(caught);
        toast.error({ message: SAVE_FAILED_MESSAGE });
        return;
      }
      if (result.saved) {
        if (result.toast) toast.success({ message: result.toast });
        onSaved?.(result);
        return;
      }
      if (result.error) setError(result.error);
      if (result.toast) (result.tone === "error" ? toast.error : toast.success)({ message: result.toast });
    });
  };
  return { pending, error, setError, run };
}

/**
 * One request key per submission: the same details again (a retry, a double
 * tap) send the same key, so the server records the write once; other
 * details get a new key. `done()` forgets it once the write went through.
 */
export function useRequestKey() {
  const current = useRef<{ payload: string; key: string } | null>(null);
  const keyFor = (payload: unknown) => {
    const text = JSON.stringify(payload);
    if (current.current?.payload !== text) current.current = { payload: text, key: crypto.randomUUID() };
    return current.current.key;
  };
  const done = () => {
    current.current = null;
  };
  return { keyFor, done };
}
