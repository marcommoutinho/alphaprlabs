"use client";

import Image from "next/image";
import { Shield } from "lucide-react";
import { Button } from "@/components/alpha/button";
import { Sheet, SheetContent } from "@/components/alpha/sheet";
import {
  R17_ALLOW,
  R17_CANT,
  R17_SEE,
  R17_TITLE,
  R17_WHO,
  R17_WHO_SUB,
  STOP_KEEP,
  STOP_POINTS,
  STOP_TITLE,
} from "@/lib/support/view";

/**
 * R17 Share history with admins: who would see it (Alpha PR Labs admins,
 * never a named admin), what they would see and what they can't do, before
 * anything changes. "Allow read-only access" shares; "Not now" closes.
 */
export function ShareSheet({
  open,
  pending,
  onAllow,
  onClose,
}: {
  open: boolean;
  pending: boolean;
  onAllow: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={(next) => (next ? null : onClose())}>
      <SheetContent
        size="auto"
        title={R17_TITLE}
        leading={
          <span className="flex size-11 items-center justify-center rounded-[14px] bg-sunken" aria-hidden>
            <Shield className="size-[22px]" />
          </span>
        }
        footer={
          <div className="flex flex-col gap-2">
            <Button needsConnection block saving={pending} onClick={onAllow} data-testid="share-allow">
              {R17_ALLOW}
            </Button>
            <Button variant="ghost" size="md" block className="h-12 text-[16px] text-ink" disabled={pending} onClick={onClose}>
              Not now
            </Button>
          </div>
        }
      >
        <div className="flex items-center gap-3 rounded-group border border-line bg-surface px-4 py-3.5" data-testid="share-who">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-sunken">
            <Image src="/logo.jpeg" alt="" width={26} height={26} className="size-[26px] rounded-[7px]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-semibold">{R17_WHO}</span>
            <span className="mt-0.5 block text-[13px] text-ink-2">{R17_WHO_SUB}</span>
          </span>
        </div>
        <div className="mx-2 mt-1 grid grid-cols-2 gap-4 text-[14px] leading-[1.4]">
          <section aria-labelledby="share-see">
            <h3 id="share-see" className="text-[13px] font-semibold text-ink-2">
              They&apos;ll see
            </h3>
            <ul className="mt-2 flex flex-col gap-1.5">
              {R17_SEE.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="share-cant">
            <h3 id="share-cant" className="text-[13px] font-semibold text-ink-2">
              They can&apos;t
            </h3>
            <ul className="mt-2 flex flex-col gap-1.5 text-ink-2">
              {R17_CANT.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/**
 * R8's switch turned off: a confirmation first (Marco, 2026-09-27: "Revoking
 * (stop sharing) asks for confirmation first"; the design turns it off at
 * once). Stopping takes effect for every admin straight away.
 */
export function StopSheet({ open, pending, onStop, onClose }: { open: boolean; pending: boolean; onStop: () => void; onClose: () => void }) {
  return (
    <Sheet open={open} onOpenChange={(next) => (next ? null : onClose())}>
      <SheetContent
        size="auto"
        title={STOP_TITLE}
        footer={
          <>
            <Button variant="outline" className="w-[128px]" disabled={pending} onClick={onClose}>
              {STOP_KEEP}
            </Button>
            <Button needsConnection variant="ink" saving={pending} onClick={onStop} data-testid="stop-sharing">
              Stop sharing
            </Button>
          </>
        }
      >
        <ul className="mx-2 flex flex-col gap-2 text-[15px] leading-[22px] text-ink-2">
          {STOP_POINTS.map((point) => (
            <li key={point} className="flex gap-2.5">
              <span className="mt-[9px] size-1.5 shrink-0 rounded-full bg-ink-3" aria-hidden />
              {point}
            </li>
          ))}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
