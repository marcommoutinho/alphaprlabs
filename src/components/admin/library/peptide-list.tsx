"use client";

import { useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { Eye, Search } from "lucide-react";
import Link from "@/components/alpha/link";
import { type AdminPeptide, byPeptideName, matchesPeptide, peptideState, rowMeta, STATE_LABEL } from "@/lib/library/admin";
import { cn } from "@/lib/utils";
import { peptidePath } from "./library-header";

export function PeptideList({ entries }: { entries: AdminPeptide[] }) {
  const [query, setQuery] = useState("");
  const pathname = usePathname();
  const sorted = useMemo(() => [...entries].sort(byPeptideName), [entries]);
  const shown = sorted.filter((entry) => matchesPeptide(entry, query));

  if (!entries.length) {
    return (
      <div className="mx-3 mt-4 rounded-group border border-line bg-surface px-5 py-6 laptop:mx-2.5" data-testid="library-empty">
        <p className="text-[17px] font-semibold">No peptides yet</p>
        <p className="mt-1 text-[15px] text-ink-2">Add one, fill in its research summary and publish it when researchers should see it.</p>
      </div>
    );
  }

  const offered = entries.filter((e) => peptideState(e) === "offered").length;
  const drafts = entries.filter((e) => peptideState(e) === "draft").length;
  const withdrawn = entries.length - offered - drafts;
  return (
    <>
      <div className="bfl">
        <label className="zsr">
          <Search className="ic" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search peptides"
            placeholder="Search"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
      </div>
      <div className="kk mt-4">
        <span>{offered} Offered</span>
        <span>
          {drafts} Draft{withdrawn > 0 && " · " + withdrawn + " Not offered"}
        </span>
      </div>
      {shown.length === 0 ? (
        <p className="zld" data-testid="library-no-match">
          No peptide matches “{query.trim()}”.
        </p>
      ) : (
        <ul aria-label="Peptides">
          {shown.map((entry) => {
            const state = peptideState(entry);
            return (
              <li className={cn("lpc", state === "offered" && "on")} key={entry.id}>
                <Link
                  className="lpm"
                  href={peptidePath(entry.id)}
                  aria-current={pathname === peptidePath(entry.id) ? "page" : undefined}
                  data-testid="library-row"
                  data-state={state}
                >
                  <span className={cn("lps", state === "offered" && "on", state === "draft" && "df")}>
                    <i />
                    {STATE_LABEL[state]}
                  </span>
                  <b>{entry.name}</b>
                  {entry.shortDescription && <small>{entry.shortDescription}</small>}
                  <span className="lst">
                    {entry.strengths.length ? entry.strengths.map((strength) => <em key={strength}>{strength} mg</em>) : <em>—</em>}
                  </span>
                  <small className="lmt">
                    {rowMeta(entry)}
                    {!entry.information.trim() && <span className="m"> · Research summary</span>}
                  </small>
                </Link>
                <Link
                  href={peptidePath(entry.id) + "/preview"}
                  className="zi"
                  aria-label={"Preview as researcher, " + entry.name}
                  data-testid="library-preview"
                >
                  <Eye className="ic" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
