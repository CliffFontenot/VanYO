import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Stripe SDK uses Node crypto and must not be bundled into the client graph.
  serverExternalPackages: ["stripe", "postgres"],
  // The departure migration is read from disk once. Keep the file in the server trace.
  outputFileTracingIncludes: {
    "/**": ["./sql/departures.sql"],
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
