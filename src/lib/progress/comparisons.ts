import { MARK_LABELS, type DayMark } from "@/lib/cycles/marks";

export type DoseComparison = {
  key: string;
  name: string;
  mark: DayMark;
  /** Exact, normalized amounts including units. Null if no amount was recorded. */
  plan: string;
  recorded: string | null;
  asPlanned: boolean;
  note: string;
};

export type DoseDot = {
  /** Position within a day for a single peptide, day centre for a shared lane. */
  x: number;
  dayX: number;
  mark: DayMark;
  label: string;
};

export type DoseTrack = { key: string; name: string; dots: DoseDot[] };

/** Only identical sequences of day and state may share a lane. Include gaps and repeated doses. */
export function groupTracks(tracks: readonly DoseTrack[]): DoseTrack[][] {
  const groups = new Map<string, DoseTrack[]>();
  for (const track of tracks) {
    const signature = track.dots.map((dot) => dot.dayX + dot.mark).join(",");
    const group = groups.get(signature);
    if (group) group.push(track);
    else groups.set(signature, [track]);
  }
  return [...groups.values()].sort((a, b) => b.length - a.length);
}

/** The collapsed row shows just exceptions. Never infer an amount from a missing record. */
export function differences(doses: readonly DoseComparison[]): string {
  if (doses.length && doses.every((dose) => dose.mark === "M")) return `${doses.length} open`;
  return doses
    .filter((dose) => !dose.asPlanned)
    .map(({ name, mark, plan, recorded }) =>
      recorded ? `${name} ${recorded} of ${plan}` : `${name} ${MARK_LABELS[mark].toLowerCase()}`,
    )
    .join(" · ");
}

/** Show exceptions first. Keep notes and distinct amounts attached to the right peptide. */
export function comparisonRows(doses: readonly DoseComparison[]) {
  const individual: DoseComparison[] = [];
  const matching = new Map<string, string[]>();
  for (const dose of doses) {
    if (!dose.asPlanned || dose.note) individual.push(dose);
    else {
      const names = matching.get(dose.plan);
      if (names) names.push(dose.name);
      else matching.set(dose.plan, [dose.name]);
    }
  }
  return { individual, matching };
}
