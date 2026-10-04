type HitMap = Map<string, number[]>;

function hits(): HitMap {
  const scope = globalThis as typeof globalThis & { __drumBunIpHits?: HitMap };
  scope.__drumBunIpHits ??= new Map();
  return scope.__drumBunIpHits;
}

/** In-memory per-IP window. Oldest keys drop after 500 distinct buckets. */
export function allowIp(bucket: string, ip: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const map = hits();
  const key = `${bucket}:${ip}`;
  const recent = (map.get(key) ?? []).filter((at) => now - at < windowMs);
  if (recent.length >= limit) {
    map.set(key, recent);
    return false;
  }
  recent.push(now);
  map.set(key, recent);
  if (map.size > 500) {
    const oldest = map.keys().next().value;
    if (oldest) {
      map.delete(oldest);
    }
  }
  return true;
}
