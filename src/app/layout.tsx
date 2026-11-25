import type { Metadata } from "next";
import "../styles/load.css";
import "../styles/base.css";
import "../styles/theme.css";
import "../styles/lightbox.css";
import "../styles/custom.css";

export const metadata: Metadata = { title: "Log-Hog-Next", description: "Watch log files and folders from a browser", icons: { icon: [{ url: "/img/mascot/4-app-badge.svg", type: "image/svg+xml" }, { url: "/img/favicon.png", type: "image/png" }] } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
