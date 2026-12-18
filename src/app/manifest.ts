import type { MetadataRoute } from "next";

/** Installable phone app (quality stream): standalone, white paper, PNG icons incl. maskable. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "GTMx",
    short_name: "GTMx",
    description: "Premium outreach workspace",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    categories: ["business", "productivity"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: [
      { name: "Today", url: "/", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "New draft", url: "/drafts/new", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "Accounts", url: "/accounts", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
