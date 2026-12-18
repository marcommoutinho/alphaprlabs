import { ChevronLeft } from "lucide-react";
import Link from "@/components/alpha/link";

/** "‹ Ledger", "‹ Stock", "‹ Cycles": a page's own back link, in `signal-ink` (a nav-bar action). */
export function BackBar({ href, label }: { href: string; label: string }) {
  return (
    <div className="flex h-11 items-center pr-3 pl-1.5 laptop:mb-2 laptop:h-auto laptop:pl-0">
      <Link href={href} className="flex h-11 items-center gap-0.5 rounded-full pr-3 pl-1 text-[13px] font-semibold text-ink-2" data-testid="back-link">
        <ChevronLeft className="size-[18px]" aria-hidden />
        {label}
      </Link>
    </div>
  );
}
