"use client";

import { useEffect } from "react";
import { ChevronLeft } from "lucide-react";
import Link from "@/components/alpha/link";

export function CyclesLoadError({ title, heading, error, retry, back = false }: {
  title: string;
  heading: string;
  error: Error & { digest?: string };
  retry: () => void;
  back?: boolean;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="signal-cycles">
      <div className="zs">
        {back && <nav className="zb"><Link href="/app/cycles" className="bk"><ChevronLeft aria-hidden />Cycles</Link></nav>}
        <h1 className="zh">{title}</h1>
        <div className="zem" role="alert" aria-label={heading}>
          <b>Couldn’t load</b>
          <p>Nothing was changed.</p>
          <button className="zp" onClick={retry}>Try again</button>
        </div>
      </div>
    </main>
  );
}
