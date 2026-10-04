import type { MetadataRoute } from "next";
import { requestOrigin } from "@/lib/app-origin";
import { sitemapPaths } from "@/lib/places";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = await requestOrigin();
  const now = new Date();
  return sitemapPaths().map((path) => ({
    url: `${origin}${path === "/" ? "/" : path}`,
    lastModified: now,
    changeFrequency: path === "/" || path === "/trips" ? "daily" : "weekly",
    priority: path === "/" ? 1 : path.startsWith("/rute/") ? 0.6 : 0.8,
  }));
}
