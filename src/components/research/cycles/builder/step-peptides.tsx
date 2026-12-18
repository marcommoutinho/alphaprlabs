"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { Sheet, SheetContent } from "@/components/alpha/sheet";
import type { CyclePeptide } from "@/lib/cycles/rules";

/** Unavailable peptides stay in an existing plan but cannot be added again. */
export function AddPeptide({ library, onAdd }: { library: CyclePeptide[]; onAdd: (peptide: CyclePeptide) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const matches = library.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <>
      <button className="zx q" onClick={() => { setQuery(""); setOpen(true); }}>Add peptide</button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent title="Add peptide" size="auto">
          <div className="signal-cycles">
            <label className="zf">
              <span>Search peptides</span>
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <ul className="rv mt-3" data-testid="all-peptides">
              {matches.map((peptide) => (
                <li key={peptide.id}>
                  <button className="zr" onClick={() => { onAdd(peptide); setOpen(false); }}>
                    <span className="nm"><b>{peptide.name}</b></span><Plus size={18} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
            {!matches.length && <p className="zld">{query ? `No peptides match “${query.trim()}”.` : "Every peptide on offer is selected."}</p>}
            <button className="zx q" onClick={() => setOpen(false)}>Close</button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
