"use client";

import { useRef, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { saveVialAction, undoSpareAction } from "@/app/(private)/app/supplies/actions";
import { useOnline } from "@/components/alpha/online";
import { useAlphaToast } from "@/components/alpha/toast";
import { SAVE_FAILED_MESSAGE } from "@/lib/app/save";
import type { SupplyRow } from "@/lib/supplies/forecast";

export function AddSpare({ row, compact, onAdded }: { row: SupplyRow; compact?: boolean; onAdded?: () => void }) {
  const toast = useAlphaToast();
  const online = useOnline();
  const [pending, start] = useTransition();
  const request = useRef<{ size: string; key: string } | null>(null);
  const { peptideId, strengthMg, name } = row;
  if (!strengthMg) return null;

  const undo = async (id: string, requestKey: string) => {
    try {
      if (await undoSpareAction({ id, requestKey })) {
        toast.success({ message: "Vial removed." });
        return;
      }
    } catch (error) {
      unstable_rethrow(error);
    }
    toast.error({ message: "Couldn't undo. Check your vials in Supplies." });
  };

  const add = () => {
    const size = peptideId + ":" + strengthMg;
    if (request.current?.size !== size) request.current = { size, key: crypto.randomUUID() };
    const requestKey = request.current.key;
    start(async () => {
      try {
        const result = await saveVialAction({ peptideId, strengthMg, requestKey, label: "", mixtureId: null });
        const id = result.addedVialId;
        if (!result.saved || !id) {
          toast.error({ message: result.error ?? result.toast ?? SAVE_FAILED_MESSAGE });
          return;
        }
        request.current = null;
        onAdded?.();
        toast.success({ message: name + " · " + strengthMg + " mg vial added.",
          action: { label: "Undo", onAction: () => void undo(id, requestKey) } });
      } catch (error) {
        unstable_rethrow(error);
        toast.error({ message: SAVE_FAILED_MESSAGE });
      }
    });
  };
  return <button type="button" className={compact ? "zx" : "zx q"} disabled={!online || pending} onClick={add}
    title={name + " · " + strengthMg + " mg"}>
    {pending ? "Adding…" : compact ? "I have another" : "I have another " + name + " vial"}
  </button>;
}
