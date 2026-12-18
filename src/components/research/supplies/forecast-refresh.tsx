"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Temporal } from "@js-temporal/polyfill";

// Revalidate after returning from another window or sleeping, and when
// a plan changes local date. router.refresh preserves the unsaved builder.
export function ForecastRefresh({ now, zones }: { now: string; zones: string[] }) {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden && navigator.onLine) router.refresh();
    };
    const current = Temporal.Instant.from(now);
    const next = [...new Set(zones)].map(zone =>
      current.toZonedDateTimeISO(zone).add({ days: 1 }).startOfDay().epochMilliseconds);
    const timer = next.length ? setTimeout(refresh, Math.max(1000, Math.min(...next) - Date.now() + 1000)) : undefined;
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [now, zones, router]);
  return null;
}
