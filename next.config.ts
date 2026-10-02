import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A phone on the same Wi-Fi loads /_next from a private host. Dev blocks that unless it is listed.
  allowedDevOrigins: [
    "127.0.0.1",
    "192.168.*.*",
    "10.*.*.*",
    "*.local",
    ...Array.from({ length: 16 }, (_, index) => `172.${index + 16}.*.*`),
  ],
};

export default nextConfig;
