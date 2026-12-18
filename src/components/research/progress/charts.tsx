import { cn } from "@/lib/utils";
import type { DoseTrack, FeelingPoint, MeasurePoint } from "@/lib/progress/screen";

// The range is shared with the tracks below. Days without observations
// have a foot mark only, so a missing check-in never reads as zero.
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
          p.feeling === null ? (
            <line className="gp" key={p.day} x1={x(p.x)} x2={x(p.x)} y1="108" y2="102" />
          ) : (
            <g key={p.day}>
              <line className="st" x1={x(p.x)} x2={x(p.x)} y1="108" y2={feelingY(p.feeling)} />
              <circle className={p.day === today ? "td" : undefined} cx={x(p.x)} cy={feelingY(p.feeling)} r={points.length > 10 ? 3 : 4.5} />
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
  const taken = track.dots.filter((d) => !d.pending).length;
  return `${track.name}: ${taken} dose${taken === 1 ? "" : "s"} taken in this range`;
};

/** Each peptide’s doses as ticks. Today’s pending items have a hollow outline. */
export function DoseLanes({ tracks, className }: { tracks: readonly DoseTrack[]; className?: string }) {
  if (!tracks.length) return null;
  return (
    <div className={cn("contents", className)}>
      {tracks.map((track) => (
        <div key={track.key} className="contents" data-testid="dose-track">
          <span className="text-[12px] font-medium text-ink-2">{track.name}</span>
          <span className="relative h-3" role="img" aria-label={dosesLabel(track)}>
            {track.dots.map((dot, i) => (
              <i
                key={i}
                title={dot.label}
                data-pending={dot.pending || undefined}
                className={cn("absolute inset-y-0 w-[3px]", dot.pending ? "border border-signal" : "bg-ink")}
                style={{ left: `calc(${xPercent(dot.x)}% - 1.5px)` }}
              />
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Axis labels under the chart and lanes. */
export function Axis({ labels, wide = false }: { labels: readonly { x: number; text: string; wide: string }[]; wide?: boolean }) {
  return (
    <div className="relative h-4 font-mono text-[12px] font-medium text-ink-2" aria-hidden>
      {labels.map((label, i) => {
        const text = wide ? label.wide : label.text;
        const edge = i === 0 ? { left: 0 } : i === labels.length - 1 ? { right: 0 } : { left: `${xPercent(label.x)}%`, transform: "translateX(-50%)" };
        // A middle label too close to an end would overlap it: it stays hidden.
        const crowded = i > 0 && i < labels.length - 1 && (label.x < 0.3 || label.x > 0.7);
        return crowded ? null : (
          <span key={i} className="absolute whitespace-nowrap" style={edge}>
            {text}
          </span>
        );
      })}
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
