import { PALETTES, appearanceCookie, type Appearance } from "@/lib/alpha/appearance";

/** Keep React's existing viewport tag in place through a route refresh. */
export function applyAppearance(appearance: Appearance): void {
  document.cookie = appearanceCookie(appearance);
  document.documentElement.dataset.signal = appearance;
  const meta = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = PALETTES[appearance].background;
}
