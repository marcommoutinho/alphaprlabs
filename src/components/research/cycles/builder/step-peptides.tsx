"use client";

import { Plus, Search } from "lucide-react";
import { useState } from "react";
import { Sheet, SheetClose, SheetContent } from "@/components/alpha/sheet";
import type { CyclePeptide } from "@/lib/cycles/rules";
import type { SupplyContext } from "@/lib/supplies/forecast";

/** Unavailable peptides stay in an existing plan but cannot be added again. */
export function AddPeptide({ library, supply, onAdd }: {
  library: CyclePeptide[];
  supply: SupplyContext;
  onAdd: (peptide: CyclePeptide) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const search = query.trim();
  const matches = library.filter((p) => p.name.toLowerCase().includes(search.toLowerCase()));
  const counts = new Map<string, { open: number; unopened: number }>();
  if (supply.tracking) {
    for (const vial of supply.stock) {
      const count = counts.get(vial.peptideId) ?? { open: 0, unopened: 0 };
      if (vial.open) count.open++;
      else count.unopened++;
      counts.set(vial.peptideId, count);
    }
  }
  return (
    <>
      <button className="zx q" onClick={() => { setQuery(""); setOpen(true); }}>Add peptide</button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent title="Add peptide" size="auto" className="peptide-picker">
          <div className="signal-cycles px-2">
            <div className="ph">
              <span className="kk" aria-hidden>Add peptide</span>
              <SheetClose className="zlk">Done</SheetClose>
            </div>
            <label className="zf sq">
              <span className="sr-only">Search peptides</span>
              <Search aria-hidden />
              <input type="search" autoComplete="off" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <div className="pgrid" data-testid="all-peptides">
              {matches.map((peptide) => {
                const count = counts.get(peptide.id);
                const n = count ? count.open + count.unopened : 0;
                const markers = count && Math.min(9, count.open + Math.min(8, count.unopened));
                return (
                  <button key={peptide.id} className={peptide.name.length > 16 ? "pt w" : "pt"}
                    aria-label={`Add ${peptide.name}`}
                    aria-describedby={n ? `stock-${peptide.id}` : undefined}
                    onClick={() => { setOpen(false); onAdd(peptide); }}>
                    <b>{peptide.name}</b>
                    {count && markers ? (
                      <span className="pp" id={`stock-${peptide.id}`} role="img"
                        aria-label={`${n} ${n === 1 ? "vial" : "vials"} on hand`}>
                        {Array.from({ length: markers }, (_, i) => <i key={i} className={i < count.open ? "o" : undefined} />)}
                      </span>
                    ) : <span className="pp" />}
                    <Plus aria-hidden />
                  </button>
                );
              })}
            </div>
            {matches.some(p => counts.has(p.id)) && (
              <p className="pleg"><span className="pp" aria-hidden><i className="o" /><i /></span>Vials you have · open, unopened</p>
            )}
            {!matches.length && <p className="zld" role="status">{search ? `No peptides match “${search}”.` : "Every peptide on offer is selected."}</p>}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
