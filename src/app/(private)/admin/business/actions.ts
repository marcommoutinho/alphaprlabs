"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { BUSINESS_PATH, LEDGER_HREF } from "@/components/business/frame";
import { requireAdmin } from "@/lib/auth/session";
import { reserveAmount } from "@/lib/business/cash";
import { createClient } from "@/lib/supabase/server";

export async function recordRedistribution(key: string, revision: string, amount: string) {
  await requireAdmin(BUSINESS_PATH);
  const target = reserveAmount(amount);
  if (!z.uuid().safeParse(key).success || !z.uuid().safeParse(revision).success || !target) {
    return { status: "invalid" } as const;
  }

  const db = await createClient();
  const { data, error } = await db.rpc("record_business_redistribution", {
    p_request_key: key, p_revision: revision, p_final_reserve: target.toFixed(2),
  }).single();

  if (error) {
    if (error.code === "AP050") {
      revalidatePath(BUSINESS_PATH);
      return { status: "changed" } as const;
    }
    if (["AP005", "22023", "42501"].includes(error.code)) return { status: "invalid" } as const;
    return { status: "unsure" } as const;
  }
  revalidatePath(BUSINESS_PATH);
  revalidatePath(LEDGER_HREF);
  return { status: "recorded", data } as const;
}
