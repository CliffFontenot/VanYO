import type { MetadataRoute } from "next";
import { requestOrigin } from "@/lib/app-origin";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const origin = await requestOrigin();
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/trips", "/devino-sofer", "/rute"],
      disallow: ["/admin", "/drive", "/sofer", "/urmareste", "/api", "/pay"],
    },
    sitemap: `${origin}/sitemap.xml`,
  };
}
