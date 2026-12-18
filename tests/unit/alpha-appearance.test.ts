import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APPEARANCES, PALETTES, appearanceCookie, parseAppearance } from "@/lib/alpha/appearance";
import { launchImages } from "@/lib/app/launch";
import manifest from "@/app/manifest";

describe("Signal appearance", () => {
  it("uses Volt for unknown, legacy and missing choices", () => {
    for (const value of [undefined, null, "", "Dark", "light", "dark", "system", "constructor", "__proto__", 1]) {
      expect(parseAppearance(value)).toBe("volt");
    }
  });

  it("matches the eight designer backgrounds and accents to their selectors", () => {
    expect(APPEARANCES).toEqual(["halo-blue", "ember", "aurora", "orchid", "rose", "volt", "glacier", "sand"]);
    const css = readFileSync("src/styles/alpha/tokens.css", "utf8");
    for (const key of APPEARANCES) {
      const tokens = css.split(`:root[data-signal="${key}"] {`)[1].split("}")[0];
      expect(tokens).toContain(`--bg: ${PALETTES[key].background};`);
      expect(tokens).toContain(`--acc: ${PALETTES[key].accent};`);
      expect(parseAppearance(key)).toBe(key);
      expect(appearanceCookie(key)).toBe(`alpha-appearance=${key}; Path=/; SameSite=Lax; Max-Age=31536000`);
    }
  });

  it("installs with a dark splash even on a light OS", () => {
    expect(manifest()).toMatchObject({ theme_color: "#070907", background_color: "#070907" });
    expect(launchImages().every((image) => image.url.endsWith("-dark.png") && !image.media.includes("prefers-color-scheme"))).toBe(true);
  });
});
