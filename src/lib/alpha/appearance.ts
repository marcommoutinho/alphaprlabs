// Claude Signal's eight dark palettes. Their full tokens live in tokens.css.
export const PALETTES = {
  "halo-blue": { label: "Halo Blue", background: "#05070b", accent: "#6db3ff" },
  "ember": { label: "Ember", background: "#0a0705", accent: "#ffb057" },
  "aurora": { label: "Aurora", background: "#040a0a", accent: "#4fe6c1" },
  "orchid": { label: "Orchid", background: "#0a060c", accent: "#e58bff" },
  "rose": { label: "Rose", background: "#0b0608", accent: "#ff86a8" },
  "volt": { label: "Volt", background: "#070907", accent: "#c6f24e" },
  "glacier": { label: "Glacier", background: "#04070c", accent: "#8fe6ff" },
  "sand": { label: "Sand", background: "#090807", accent: "#ecd6a4" },
} as const;

export type Appearance = keyof typeof PALETTES;
export const DEFAULT_APPEARANCE: Appearance = "volt";
export const APPEARANCES = Object.keys(PALETTES) as readonly Appearance[];
export const APPEARANCE_COOKIE = "alpha-appearance";
export const APPEARANCE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function isAppearance(value: unknown): value is Appearance {
  return typeof value === "string" && Object.hasOwn(PALETTES, value);
}

/** All previous display modes and unknown cookies start on Volt. */
export function parseAppearance(value: unknown): Appearance {
  return isAppearance(value) ? value : DEFAULT_APPEARANCE;
}

export function appearanceCookie(appearance: Appearance): string {
  return `${APPEARANCE_COOKIE}=${appearance}; Path=/; SameSite=Lax; Max-Age=${APPEARANCE_COOKIE_MAX_AGE}`;
}
