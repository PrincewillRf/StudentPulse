import type { MetadataRoute } from "next";

/**
 * Web App Manifest so StudentPulse can be installed from a link (PWA).
 * Uses placeholder icons until official crest permission is granted.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "StudentPulse",
    short_name: "StudentPulse",
    description:
      "Updates, places, inter-campus transport fares, and student voice for EBSU.",
    start_url: "/",
    display: "standalone",
    background_color: "#FFFFFF",
    theme_color: "#2A2F78",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
