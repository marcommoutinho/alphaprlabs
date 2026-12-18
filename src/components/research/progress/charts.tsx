import { groupTracks, type DoseTrack } from "@/lib/progress/comparisons";
import type { FeelingPoint, MeasurePoint } from "@/lib/progress/screen";

// The range is shared with the tracks below. Missing check-ins leave gaps.
const x = (fraction: number) => 8 + fraction * 284;
// The feeling and measurement SVGs share a 300-unit viewBox. Use their
// horizontal scale for doses and the pre-cycle overlay as well.
const xPercent = (fraction: number) => x(fraction) / 3;
const feelingY = (feeling: number) => 100 - (feeling - 1) * 21;

/** The hatched "before the cycle" area over the first `fraction` of a chart. */
function PreCycle({ fraction, onInk }: { fraction: number | null; onInk: boolean }) {
  if (fraction === null || fraction <= 0) return null;
  return (
    <div
      aria-hidden
      data-slot="pre-cycle"
      className="absolute inset-y-0 left-0"
      style={{
        width: `${xPercent(fraction)}%`,
        background: onInk
          ? "repeating-linear-gradient(135deg, color-mix(in oklab, var(--surface) 16%, transparent) 0 2px, transparent 2px 6px)"
          : "var(--paper)",
      }}
    />
  );
}

export function FeelingChart({ points, preCycle, today }: { points: readonly FeelingPoint[]; preCycle: number | null; today: string }) {
  return (
    <div className="relative" data-testid="feeling-chart" data-points={points.filter((p) => p.feeling !== null).length}>
      <PreCycle fraction={preCycle} onInk />
      <svg viewBox="0 0 300 112" className="zch relative" role="img" aria-label="Feeling by day, gaps left empty">
        {[1, 3, 5].map((n) => (
          <line key={n} className="gr" x1="0" x2="300" y1={feelingY(n)} y2={feelingY(n)} />
        ))}
        {points.map((p) =>
          p.feeling === null ? null : (
            <g key={p.day}>
              <line className="st" x1={x(p.x)} x2={x(p.x)} y1="108" y2={feelingY(p.feeling)} />
              <circle className={p.day === today ? "td" : undefined} cx={x(p.x)} cy={feelingY(p.feeling)} r="3" />
            </g>
          ),
        )}
      </svg>
      <div className="zax" aria-hidden>
        <span>1 Rough</span>
        <span>3 OK</span>
        <span>5 Great</span>
      </div>
    </div>
  );
}

/** "Compound A: 3 doses taken in this range" (its lane's accessible name). */
const dosesLabel = (track: DoseTrack) => {
  const taken = track.dots.filter((d) => d.mark === "L").length;
  return `${track.name}: ${taken} dose${taken === 1 ? "" : "s"} taken in this range`;
};

/** Shared lanes represent days. Individual lanes retain the time within each day. */
export function DoseLanes({ tracks }: { tracks: readonly DoseTrack[] }) {
  return groupTracks(tracks).map((group) => {
    const first = group[0];
    const label = group.length === 1 ? first.name
      : group.length === tracks.length ? `All ${group.length} peptides` : `${group.length} alike`;
    return (
      <div key={first.key} className="ln" data-testid="dose-track">
        <span title={group.map((track) => track.name).join(", ")}>{label}</span>
        <span className="ticks" role="img" aria-label={group.map(dosesLabel).join(" · ")}>
          {first.dots.map((dot, i) => (
            <i
              key={i}
              title={group.map((track) => track.dots[i].label).join("\n")}
              className={`x${dot.mark}`}
              style={{ left: `${xPercent(group.length === 1 ? dot.x : dot.dayX)}%` }}
            />
          ))}
        </span>
      </div>
    );
  });
}

/** Range endpoints, including the lead-in on the Cycle range. */
export function Axis({ labels }: { labels: readonly { text: string }[] }) {
  return (
    <div className="ax" aria-hidden>
      <span>{labels[0]?.text}</span>
      <span>{labels.at(-1)?.text}</span>
    </div>
  );
}

/** The latest measurement trend uses only real entries. Show a dot for a single record. */
export function MeasureChart({ points, preCycle }: { points: readonly MeasurePoint[]; preCycle: number | null }) {
  const values = points.map((p) => p.value);
  const max = Math.max(...values);
  const min = Math.min(...values);
  const y = (v: number) => (max === min ? 22 : 8 + ((max - v) / (max - min)) * 28);
  return (
    <div className="relative" data-testid="measure-chart">
      <PreCycle fraction={preCycle} onInk={false} />
      <svg className="zch relative" viewBox="0 0 300 44" role="img" aria-label="Measurement by day">
        {points.length === 1 ? (
          <circle cx={x(points[0].x)} cy="22" r="3" />
        ) : (
          <polyline pathLength="1" points={points.map((p) => x(p.x) + "," + y(p.value)).join(" ")} />
        )}
      </svg>
    </div>
  );
}
