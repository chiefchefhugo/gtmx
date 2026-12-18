import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { ServiceWorker } from "@/components/shell/service-worker";
import { inter, interTight } from "@/styles/fonts";

export const metadata: Metadata = {
  title: { default: "GTMx", template: "%s · GTMx" },
  description: "Premium outreach workspace: account memory, research and drafts in your own voice.",
  applicationName: "GTMx",
  appleWebApp: { capable: true, title: "GTMx", statusBarStyle: "default" },
  formatDetection: { telephone: false },
  // deploy: private workspace, never indexed (also robots.txt and the X-Robots-Tag header).
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  // quality stream: PNG touch icon for iOS home screen (SVG icons are ignored there).
  icons: { apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }] },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${interTight.variable}`}>
      <body>
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
