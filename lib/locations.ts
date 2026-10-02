import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { connection } from "next/server";
import { parseLiveLocationUrl } from "@/lib/map-link";

const locationsPath = path.join(process.cwd(), "data", "locations.json");

let writeQueue: Promise<void> = Promise.resolve();

export async function readLocationMap(): Promise<Map<string, string>> {
  await connection();
  return readLocationMapFromDisk();
}

export async function saveSampleTripLocation(tripId: string, url: string | null): Promise<void> {
  await enqueue(async () => {
    const locations = await readLocationMapFromDisk();
    if (url) {
      locations.set(tripId, url);
    } else {
      locations.delete(tripId);
    }
    const body = `${JSON.stringify({ locations: [...locations].map(([id, locationUrl]) => ({ tripId: id, url: locationUrl })) }, null, 2)}\n`;
    const temporaryPath = `${locationsPath}.tmp`;
    await writeFile(temporaryPath, body, "utf8");
    await rename(temporaryPath, locationsPath);
  });
}

async function readLocationMapFromDisk(): Promise<Map<string, string>> {
  try {
    const raw = await readFile(locationsPath, "utf8");
    return parseLocations(raw);
  } catch (error) {
    if (isErrno(error, "ENOENT")) {
      return new Map();
    }
    throw error;
  }
}

function parseLocations(raw: string): Map<string, string> {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || !Array.isArray(parsed.locations)) {
    throw new Error("Locations file must contain a locations array.");
  }
  const locations = new Map<string, string>();
  for (const item of parsed.locations) {
    const location = parseLocation(item);
    if (location) {
      locations.set(location.tripId, location.url);
    }
  }
  return locations;
}

function parseLocation(value: unknown): { tripId: string; url: string } | null {
  if (!isRecord(value)) {
    return null;
  }
  const { tripId, url } = value;
  if (typeof tripId !== "string" || !/^sample-[a-z0-9-]+$/.test(tripId)) {
    return null;
  }
  if (typeof url !== "string") {
    return null;
  }
  const parsed = parseLiveLocationUrl(url);
  if (!parsed || parsed === "invalid") {
    return null;
  }
  return { tripId, url: parsed };
}

function enqueue(task: () => Promise<void>): Promise<void> {
  const run = writeQueue.then(task, task);
  writeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isErrno(error: unknown, code: string): boolean {
  return isRecord(error) && error.code === code;
}
