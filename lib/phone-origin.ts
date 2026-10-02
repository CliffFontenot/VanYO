import { networkInterfaces } from "node:os";
import { headers } from "next/headers";

const PRIVATE_V4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/;

/**
 * Origin a phone on the same Wi-Fi can open.
 * Loopback is rewritten to a private LAN address so the copied link is not localhost.
 */
export async function phoneOrigin(): Promise<string> {
  const headerList = await headers();
  const host = firstHeader(headerList.get("x-forwarded-host")) || firstHeader(headerList.get("host"));
  const proto = firstHeader(headerList.get("x-forwarded-proto")) || "http";
  return originForHost(host, proto, lanIpv4());
}

export function originForHost(host: string, proto: string, lanAddress: string | null): string {
  const { hostname, port } = splitHost(host);
  if (!hostname) {
    return "";
  }
  if (!isLoopback(hostname)) {
    return `${proto}://${host}`;
  }
  if (!lanAddress) {
    return `${proto}://${host}`;
  }
  return `${proto}://${port ? `${lanAddress}:${port}` : lanAddress}`;
}

function firstHeader(value: string | null): string {
  return value?.split(",")[0]?.trim() ?? "";
}

function isLoopback(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

function splitHost(host: string): { hostname: string; port: string } {
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    const hostname = end === -1 ? host : host.slice(1, end);
    const rest = end === -1 ? "" : host.slice(end + 1);
    return { hostname, port: rest.startsWith(":") ? rest.slice(1) : "" };
  }
  const colon = host.lastIndexOf(":");
  if (colon === -1) {
    return { hostname: host, port: "" };
  }
  return { hostname: host.slice(0, colon), port: host.slice(colon + 1) };
}

function lanIpv4(): string | null {
  const found: { name: string; address: string }[] = [];
  for (const [name, entries] of Object.entries(networkInterfaces())) {
    if (isVirtual(name)) {
      continue;
    }
    for (const entry of entries ?? []) {
      if (entry.internal || entry.family !== "IPv4" || !PRIVATE_V4.test(entry.address)) {
        continue;
      }
      found.push({ name, address: entry.address });
    }
  }
  found.sort((a, b) => rank(a) - rank(b));
  return found[0]?.address ?? null;
}

function isVirtual(name: string): boolean {
  return /^(lo|utun|awdl|bridge|llw|vmnet|gif|stf)/.test(name);
}

function rank(item: { name: string; address: string }): number {
  const wifi = item.name === "en0" ? 0 : 10;
  const range = item.address.startsWith("192.168.") ? 0 : item.address.startsWith("10.") ? 1 : 2;
  return wifi + range;
}
