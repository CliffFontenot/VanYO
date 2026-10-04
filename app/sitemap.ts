import type { MetadataRoute } from "next";
import { requestOrigin } from "@/lib/app-origin";
import { staticSitemapPaths } from "@/lib/places";
import { listServedPairs } from "@/lib/route-page";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = await requestOrigin();
  const now = new Date();
  const paths = new Set(staticSitemapPaths());
  try {
    for (const pair of await listServedPairs()) {
      paths.add(`/rute/${pair.slug}`);
    }
  } catch {
    console.error("[sitemap] served routes failed");
  }
  return [...paths].map((path) => ({
    url: `${origin}${path === "/" ? "/" : path}`,
    lastModified: now,
    changeFrequency: path === "/" || path === "/trips" ? "daily" : "weekly",
    priority: path === "/" ? 1 : path.startsWith("/rute/") ? 0.6 : 0.8,
  }));
}
