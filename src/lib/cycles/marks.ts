export const MARK_LABELS = {
  D: "Due now", N: "Later", L: "Logged", S: "Skipped", H: "On hold", M: "Open", F: "Planned",
} as const;
export type DayMark = keyof typeof MARK_LABELS;
