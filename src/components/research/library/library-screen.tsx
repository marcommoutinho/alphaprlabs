"use client";

import { ChevronRight, Search, X } from "lucide-react";
import { useState } from "react";
import Link from "@/components/alpha/link";
import {
  filterRows,
  IN_YOUR_CYCLE,
  LIBRARY_EMPTY,
  LIBRARY_EMPTY_BODY,
  type LibraryFilter,
  type LibraryRow,
  noMatch,
  NOT_IN_CYCLES,
} from "@/lib/library/screen";
export function LibraryScreen({ meta, rows, templateCount }: { meta: string; rows: LibraryRow[]; templateCount: number }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const mine = rows.filter((row) => row.inCycle).length;
  const shown = filterRows(rows, filter, query);
  const chips: { value: LibraryFilter; label: string }[] = [
    { value: "all", label: "All" },
    { value: "mine", label: `In my cycles · ${mine}` },
  ];

  return (
    <main className="signal-research zs">
      <header className="zb justify-between">
        <h1 className="zh shrink-0">Library</h1>
        <small className="text-right text-xs text-balance text-ink-3" data-testid="library-meta">
          {meta}
        </small>
      </header>
      {rows.length === 0 ? (
        <section className="zem" data-testid="library-empty">
          <h2>
            <b>{LIBRARY_EMPTY}</b>
          </h2>
          <p>{LIBRARY_EMPTY_BODY}</p>
        </section>
      ) : (
        <>
          <div className="zsr">
            <Search size={18} className="pointer-events-none" aria-hidden />
            <label className="zf">
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder="Search peptides"
                aria-label="Search peptides"
                className="[&::-webkit-search-cancel-button]:hidden"
              />
            </label>
            {query ? (
              <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="absolute inset-y-0 right-0 w-12">
                <X size={18} aria-hidden />
              </button>
            ) : null}
          </div>
          <div role="group" aria-label="Show" className="zq mt-3">
            {chips.map((chip) => (
              <button
                key={chip.value}
                type="button"
                aria-pressed={filter === chip.value}
                onClick={() => setFilter(chip.value)}
                data-testid={"library-filter-" + chip.value}
              >
                {chip.label}
              </button>
            ))}
          </div>
          {shown.length ? (
            <div className="zl mt-2" data-testid="library-list">
              {shown.map((row) => (
                <Link key={row.id} href={"/app/library/peptides/" + row.id} className="zr" data-testid="library-peptide">
                  <span className="nm">
                    <b>{row.name}</b>
                    {row.inCycle || row.description ? (
                      <small>
                        {row.inCycle ? (
                          <span className="text-signal-ink" data-testid="in-your-cycle">
                            {IN_YOUR_CYCLE}
                          </span>
                        ) : null}
                        {row.inCycle && row.description ? " · " : ""}
                        {row.description}
                      </small>
                    ) : null}
                  </span>
                  <ChevronRight size={18} aria-hidden />
                </Link>
              ))}
            </div>
          ) : (
            <p className="zem" role="status">
              {query.trim() ? noMatch(query.trim()) : NOT_IN_CYCLES}
            </p>
          )}
        </>
      )}
      <h2 className="kk zg">
        <span>Templates</span>
      </h2>
      <div className="zl">
        <Link className="zr" href="/app/cycles/templates" data-testid="library-templates">
          <span className="nm">
            <b>Templates</b>
          </span>
          <span className="v">{templateCount}</span>
          <ChevronRight size={18} aria-hidden />
        </Link>
      </div>
    </main>
  );
}
