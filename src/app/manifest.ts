import type { MetadataRoute } from "next";

import { PALETTES, DEFAULT_APPEARANCE } from "@/lib/alpha/appearance";
import { RESEARCH_HOME } from "@/lib/auth/paths";

// The static launch screen uses Volt until the account preference is loaded.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app",
    name: "Alpha PR Labs",
    short_name: "Alpha PR",
    description: "Alpha PR Labs research app",
    start_url: RESEARCH_HOME,
    scope: "/",
    display: "standalone",
    theme_color: PALETTES[DEFAULT_APPEARANCE].background,
    background_color: PALETTES[DEFAULT_APPEARANCE].background,
    icons: [
      { src: "/app-icons/icon-192.png?v=apex", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/app-icons/icon-512.png?v=apex", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/app-icons/icon-maskable-512.png?v=apex", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
