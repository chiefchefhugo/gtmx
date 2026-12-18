import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "GTMx", description: "Premium outreach workspace" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
