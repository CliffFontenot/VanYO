const PRIVATE_V4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)\d{1,3}\.\d{1,3}$/;
const TUNNEL_HOST = /^(?:[a-z0-9-]+\.)+trycloudflare\.com$/i;
const LOCAL_HOST = /^(?:[a-z0-9-]+\.)+local$/i;
const PUBLIC_HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

/** Origin of this request, for Stripe return URLs. Public hosts such as the Vercel URL are kept. Loopback is not rewritten. */
export function browserOriginFrom(hostHeader: string, protoHeader: string): string | null {
  const host = firstHeader(hostHeader);
  if (!host || host.length > 255 || /[\s\\/?#@]/.test(host)) {
    return null;
  }
  const hostname = hostnameOf(host);
  if (!hostname || !isCheckoutHost(hostname)) {
    return null;
  }
  const forwarded = firstHeader(protoHeader);
  const proto =
    forwarded === "http" || forwarded === "https"
      ? forwarded
      : isLocalHttp(hostname)
        ? "http"
        : "https";
  return `${proto}://${host}`;
}

function firstHeader(value: string): string {
  return value.split(",")[0]?.trim() ?? "";
}

function hostnameOf(host: string): string {
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    return end === -1 ? "" : host.slice(1, end);
  }
  const colon = host.lastIndexOf(":");
  if (colon === -1) {
    return host;
  }
  const port = host.slice(colon + 1);
  if (!/^\d+$/.test(port)) {
    return "";
  }
  return host.slice(0, colon);
}

function isCheckoutHost(hostname: string): boolean {
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1") {
    return true;
  }
  if (PRIVATE_V4.test(hostname) || TUNNEL_HOST.test(hostname) || LOCAL_HOST.test(hostname)) {
    return true;
  }
  return PUBLIC_HOST.test(hostname);
}

function isLocalHttp(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    PRIVATE_V4.test(hostname) ||
    LOCAL_HOST.test(hostname)
  );
}
