import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Stripe SDK uses Node crypto and must not be bundled into the client graph.
  serverExternalPackages: ["stripe", "postgres", "web-push"],
  // Migration files are read from disk once. Keep them in the server trace.
  outputFileTracingIncludes: {
    "/**": [
      "./sql/departures.sql",
      "./sql/ride-shares.sql",
      "./sql/route-waitlist.sql",
      "./sql/pickup-points.sql",
      "./sql/segment-fares.sql",
      "./sql/localities-push.sql",
      "./sql/receipts-rebook-stats.sql",
      "./sql/booking-fee-charged.sql",
      "./seed/ro-localities.json",
      "./assets/fonts/Archivo-ExtraBold.ttf",
      "./assets/fonts/AtkinsonHyperlegible-Regular.ttf",
      "./assets/fonts/AtkinsonHyperlegible-Bold.ttf",
      "./assets/brand/van-white.png",
      "./assets/brand/van-pink.png",
    ],
  },
  async headers() {
    const privacy = [
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Cache-Control", value: "no-store" },
    ];
    return [
      { source: "/urmareste/:path*", headers: privacy },
      { source: "/api/urmareste/:path*", headers: privacy },
      { source: "/confirmare/:path*", headers: privacy },
      { source: "/calatoriile-mele", headers: privacy },
      { source: "/admin/statistici", headers: privacy },
      { source: "/admin/statistici/:path*", headers: privacy },
    ];
  },
  // A phone on the same Wi-Fi loads /_next from a private host. Dev blocks that unless it is listed.
  allowedDevOrigins: [
    "127.0.0.1",
    "192.168.*.*",
    "10.*.*.*",
    "*.local",
    // Cloudflare quick tunnel (HTTPS for phone GPS tests). The subdomain changes on every run.
    "*.trycloudflare.com",
    ...Array.from({ length: 16 }, (_, index) => `172.${index + 16}.*.*`),
  ],
};

export default nextConfig;
