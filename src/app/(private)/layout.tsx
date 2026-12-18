import { BODY_CLASS, HTML_CLASS } from "../document";
import "../globals.css";
import "@/styles/alpha/app.css";
import "@/styles/alpha/tokens.css";
import "@/styles/alpha/components.css";
import "@/styles/alpha/signal.css";
import "@/styles/alpha/research-signal.css";
import "@/styles/alpha/business-signal.css";
import { sora } from "./fonts";
import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { AppearanceSync } from "@/components/alpha/appearance-sync";
import { AlphaRoot } from "@/components/alpha/root";
import { APPEARANCE_COOKIE, PALETTES, parseAppearance } from "@/lib/alpha/appearance";
import { launchImages } from "@/lib/app/launch";
import { getSessionPerson } from "@/lib/auth/session";
import { resolveAppearance } from "@/lib/preferences/rules";

export const metadata: Metadata = {
  title: "Alpha PR Labs",
  robots: { index: false, follow: false },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/favicon.ico",
    apple: { url: "/app-icons/apple-touch-icon.png?v=apex", sizes: "180x180", type: "image/png" },
  },
  // Design v3 §3: the status bar sits on the page's own `paper` colour.
  appleWebApp: { capable: true, title: "Alpha PR Labs", statusBarStyle: "black-translucent", startupImage: launchImages() },
};

// Signed-out screens follow the last device palette. A new account always
// starts with Volt, even after a different person used the same browser.
async function appearance() {
  const person = await getSessionPerson();
  if (person) {
    const account = resolveAppearance(person.preferences.appearance);
    return { account, shown: account };
  }
  const jar = await cookies();
  return { account: null, shown: parseAppearance(jar.get(APPEARANCE_COOKIE)?.value) };
}

export async function generateViewport(): Promise<Viewport> {
  const { shown } = await appearance();
  return {
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
    colorScheme: "dark",
    themeColor: PALETTES[shown].background,
  };
}

export default async function PrivateLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const { shown, account } = await appearance();
  return (
    <html lang="en" className={`${HTML_CLASS} dark`} data-signal={shown}>
      <body className={BODY_CLASS}>
        <AlphaRoot className={sora.variable}>
          {children}
          <AppearanceSync account={account} />
        </AlphaRoot>
      </body>
    </html>
  );
}
