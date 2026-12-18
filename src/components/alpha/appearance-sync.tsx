"use client";

import { useEffect } from "react";
import { APPEARANCE_COOKIE, type Appearance } from "@/lib/alpha/appearance";
import { applyAppearance } from "./appearance";

/** Mirror the account to this device so recovery and sign-in keep its palette. */
export function AppearanceSync({ account }: { account: Appearance | null }) {
  useEffect(() => {
    if (!account) return;
    const matches = document.cookie.split("; ").includes(`${APPEARANCE_COOKIE}=${account}`);
    if (!matches || document.documentElement.dataset.signal !== account) applyAppearance(account);
  }, [account]);
  return null;
}
