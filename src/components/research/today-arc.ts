import type { TodayDose } from "@/lib/doses/today";

type Timed = Pick<TodayDose, "key" | "localDate" | "localTime" | "timeZone">;

export function doseStatus(item: TodayDose, now: number) {
  if (item.state === "taken") return ["L", "Logged"];
  if (item.state === "skipped") return ["S", "Skipped"];
  if (item.kind === "open") return ["M", "Open"];
  if (item.kind === "next") return ["N", "Next"];
  return Date.parse(item.scheduledAt) <= now ? ["D", "Due now"] : ["N", "Later today"];
}

export type Selection = Pick<TodayDose, "key" | "state">;

export function focusedDose<T extends Selection & Pick<TodayDose,"kind">>(
  items: readonly T[], selection: Selection | null, paused: boolean,
) {
  const selected = selection && items.find((item) => item.key === selection.key && item.state === selection.state);
  if (selected) return selected;
  const today = items.filter((item) => item.kind === "today");
  return today.length || paused ? today.find((item) => item.state === "due") : items.find((item) => item.kind === "next");
}

function minutes(time: string) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

export type DialSize = { width: number; radius: number };

type Label<T> = {
  items: T[];
  angle: number;
  near: boolean;
  middle: boolean;
  lift: number;
  shift: number;
  width: number;
};

const radians = (angle: number) => angle * Math.PI / 180;

/**
 * Each occurrence has its own tick. Nearby times share a caption, which
 * moves up the slope to clear the highest bead underneath it. Use the actual
 * radius because short and landscape displays have a shorter, wider arc.
 */
export function todayArc<T extends Timed>(
  items: readonly T[], focus: T | undefined, { width, radius }: DialSize,
) {
  const groups: { item: T; angle: number }[][] = [];
  let angle = 0;
  let focusedAngle: number | undefined;
  for (const item of items) {
    const group = groups.at(-1);
    const last = group?.at(-1)?.item;
    const close = last && item.timeZone === last.timeZone && item.localDate === last.localDate &&
      Math.abs(minutes(item.localTime) - minutes(last.localTime)) <= 30;
    if (last) angle += close ? 10 : 20;
    if (group && close) group.push({ item, angle });
    else groups.push([{ item, angle }]);
    if (item.key === focus?.key) focusedAngle = angle;
  }

  const center = focusedAngle ?? angle / 2;
  const marks: {item: T; angle: number; compact: boolean}[] = [];
  const labels: Label<T>[] = [];
  const x = (offset: number) => radius * Math.sin(radians(offset));
  const y = (offset: number) => radius * (1 - Math.cos(radians(offset)));
  const half = width / 2;
  for (const group of groups) {
    const visible = group.filter(({ angle }) => {
      const offset = angle - center;
      return Math.abs(offset) <= 64 && Math.abs(x(offset)) <= half - 13;
    });
    if (!visible.length) continue;
    for (const mark of visible) marks.push({ ...mark, compact: group.length > 1 && mark.item.key !== focus?.key });
    if (group.some(({ item }) => item.key === focus?.key)) continue;

    const offset = (visible[0].angle + visible[visible.length - 1].angle) / 2 - center;
    const top = Math.min(...visible.map(({angle}) => y(angle - center)));
    const lift = Math.max(0, y(offset) - top);
    const middle = !focus && Math.abs(offset) < 10;
    const near = !middle && top < 11;
    // Bound each caption by the viewport and adjacent time groups.
    const leftEdge = x(visible[0].angle - center - 10);
    const rightEdge = x(visible[visible.length - 1].angle - center + 10);
    const left = visible[0] === groups[0][0] ? -half + 6 : Math.max(leftEdge, -half + 6);
    const right = visible.at(-1) === groups.at(-1)?.at(-1) ? half - 6 : Math.min(rightEdge, half - 6);
    const labelWidth = Math.min(104, right - left - 2);
    const target = Math.max(left + labelWidth / 2, Math.min(right - labelWidth / 2, x(offset)));
    labels.push({ items: group.map(({item}) => item), angle: center + offset, near, middle, lift,
      shift: target - x(offset), width: labelWidth });
  }
  return { center, marks, labels };
}
