import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Drum Bun",
    short_name: "Drum Bun",
    description:
      "O călătorie bună. Microbuze în România. Primele rute sunt pe coridorul București – Ploiești – Sinaia.",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    lang: "ro",
    background_color: "#f4efe4",
    theme_color: "#1b4332",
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
