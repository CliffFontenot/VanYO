const GOOGLE_HOST = /^(?:maps\.)?google\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/;

/** Public Maps page embed. This is not the keyed Google Maps Embed API. */
export function googleMapsEmbedUrl(value: string): string | null {
  const url = parseUrl(value);
  if (!url || !isGoogleMapsPage(url)) {
    return null;
  }
  if (url.pathname.includes("/maps/embed")) {
    return url.toString();
  }

  const at = url.href.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (at) {
    return embedQuery(`${at[1]},${at[2]}`);
  }

  const query = url.searchParams.get("q") ?? url.searchParams.get("query") ?? url.searchParams.get("ll");
  if (query) {
    return embedQuery(query);
  }

  const named = url.pathname.match(/\/maps\/(?:place|search|dir)\/(.+)/);
  if (!named) {
    return null;
  }
  const parts = named[1].split("/").filter((part) => part && !part.startsWith("@"));
  const last = parts.at(-1);
  if (!last) {
    return null;
  }
  return embedQuery(decodeURIComponent(last).replace(/\+/g, " "));
}

export function parseLiveLocationUrl(value: string): string | null | "invalid" {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > 2000) {
    return "invalid";
  }
  const url = parseUrl(trimmed);
  if (!url || url.username || url.password) {
    return "invalid";
  }
  return url.toString();
}

function parseUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

function isGoogleMapsPage(url: URL): boolean {
  const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  if (!GOOGLE_HOST.test(host)) {
    return false;
  }
  if (host.startsWith("maps.")) {
    return true;
  }
  return url.pathname === "/maps" || url.pathname.startsWith("/maps/");
}

function embedQuery(query: string): string {
  return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=15&output=embed`;
}
