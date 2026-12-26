import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "RelicRat",
  description: "A self-hosted inventory for the things you collect.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
      </body>
    </html>
  );
}
