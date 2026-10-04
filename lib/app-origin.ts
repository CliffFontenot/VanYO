import { headers } from "next/headers";
import { browserOriginFrom } from "@/lib/checkout-origin";

export const FALLBACK_ORIGIN = "https://drum-bun-swart.vercel.app";

/** Absolute origin for this request. Public hosts stay. A rejected host uses the public site. */
export async function requestOrigin(): Promise<string> {
  const headerList = await headers();
  const origin = browserOriginFrom(
    headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "",
    headerList.get("x-forwarded-proto") ?? "",
  );
  return origin ?? FALLBACK_ORIGIN;
}

export async function requestMetadataBase(): Promise<URL> {
  return new URL(await requestOrigin());
}

export async function absoluteAppUrl(path: string): Promise<string> {
  const origin = await requestOrigin();
  return `${origin}${path.startsWith("/") ? path : `/${path}`}`;
}
