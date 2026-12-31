import type { ReactNode } from "react";
import localFont from "next/font/local";
import "./globals.css";

// Headings only. Where the font came from and how it was made smaller is in fonts/README.md.
// "optional" never swaps text that is already on screen, so a slow first load does not move the page.
const archivo = localFont({ src: "./fonts/archivo-bold-latin.woff2", weight: "700", style: "normal", display: "optional", variable: "--font-archivo", adjustFontFallback: "Arial" });

export const metadata = {
  title: "RelicRat",
  description: "A self-hosted inventory for the things you collect.",
};
// The page is drawn under a phone's system bars, and the app's bars leave room for them.
export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" as const };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={archivo.variable}>
      <body>
        {children}
      </body>
    </html>
  );
}
