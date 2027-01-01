import type { MetadataRoute } from "next";

/**
 * Web App Manifest so StudentPulse can be installed from a link (PWA).
 * Independent student app — no official university crest or affiliation.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "StudentPulse",
    short_name: "StudentPulse",
    description:
      "Updates, places, inter-campus transport fares, and student voice for EBSU.",
    lang: "en",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#FFFFFF",
    theme_color: "#262C6B",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
    ],
  };
}
