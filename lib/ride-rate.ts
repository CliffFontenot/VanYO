/** In-memory caps. Each server instance keeps its own map, and the map cannot grow without bound. */
// Mobile carriers put many phones behind one IP, and a family may share one link.
const API_IP_LIMIT = 60;
const API_TOKEN_LIMIT = 120;
const API_WINDOW_MS = 60_000;
const CREATE_LIMIT = 10;
const CREATE_WINDOW_MS = 60 * 60_000;
const MAX_KEYS = 2_000;

type RateBooks = {
  apiIp: Map<string, number[]>;
  apiHash: Map<string, number[]>;
  createIp: Map<string, number[]>;
};

function books(): RateBooks {
  const scope = globalThis as typeof globalThis & { __drumBunRideRate?: RateBooks };
  if (!scope.__drumBunRideRate) {
    scope.__drumBunRideRate = {
      apiIp: new Map(),
      apiHash: new Map(),
      createIp: new Map(),
    };
  }
  return scope.__drumBunRideRate;
}

/** One API hit counts against the IP (60/min) and against the token hash (120/min). */
export function allowRideApi(ip: string, tokenHash: string, now = Date.now()): boolean {
  const state = books();
  const ipOk = hit(state.apiIp, ip.slice(0, 80), API_IP_LIMIT, API_WINDOW_MS, now);
  const hashOk = hit(state.apiHash, tokenHash.slice(0, 64), API_TOKEN_LIMIT, API_WINDOW_MS, now);
  return ipOk && hashOk;
}

/** Link creation is separate from reads: about 10 new links per hour for one IP. */
export function allowRideCreate(ip: string, now = Date.now()): boolean {
  return hit(books().createIp, ip.slice(0, 80), CREATE_LIMIT, CREATE_WINDOW_MS, now);
}

export function slideWindow(
  stamps: readonly number[],
  now: number,
  limit: number,
  windowMs: number,
): { ok: boolean; next: number[] } {
  const cutoff = now - windowMs;
  const next: number[] = [];
  for (const stamp of stamps) {
    if (stamp > cutoff) {
      next.push(stamp);
    }
  }
  next.push(now);
  // Keep at most limit + 1 stamps so a blocked caller cannot grow the array.
  return { ok: next.length <= limit, next: next.slice(-(limit + 1)) };
}

function hit(book: Map<string, number[]>, key: string, limit: number, windowMs: number, now: number): boolean {
  const result = slideWindow(book.get(key) ?? [], now, limit, windowMs);
  book.delete(key);
  book.set(key, result.next);
  while (book.size > MAX_KEYS) {
    const oldest = book.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    book.delete(oldest);
  }
  return result.ok;
}
