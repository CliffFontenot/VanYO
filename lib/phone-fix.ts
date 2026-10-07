import { getDeparture } from "@/lib/departures";
import { noteDriverGps } from "@/lib/driver-activity";
import { driveDeniedMessage } from "@/lib/drive-access";
import {
  POSITION_NOT_RUNNING_ERROR,
  isGpsRecordedAt,
  isLatitude,
  isLongitude,
} from "@/lib/phone-position";
import { savePhonePosition as writePhonePosition } from "@/lib/positions";
import { readRunStates, runForTrip } from "@/lib/run-state";

const INVALID_POSITION_ERROR = "Locația telefonului nu este validă.";

/** Same checks and file write the 15-second browser loop already uses. */
export async function saveRunningPhoneFix(input: {
  tripId: string;
  latitude: number;
  longitude: number;
  recordedAt?: string;
}): Promise<{ error: string | null; recordedAt: string | null }> {
  const denied = await driveDeniedMessage(input.tripId);
  if (denied) {
    return { error: denied, recordedAt: null };
  }

  const trip = await getDeparture(input.tripId);
  if (!trip) {
    return { error: "Cursa nu există.", recordedAt: null };
  }
  if (!isLatitude(input.latitude) || !isLongitude(input.longitude)) {
    return { error: INVALID_POSITION_ERROR, recordedAt: null };
  }
  if (input.recordedAt !== undefined && !isGpsRecordedAt(input.recordedAt)) {
    return { error: INVALID_POSITION_ERROR, recordedAt: null };
  }
  const runs = await readRunStates();
  if (runForTrip(trip.id, trip.date, runs) !== "in-progress") {
    return { error: POSITION_NOT_RUNNING_ERROR, recordedAt: null };
  }

  const saved = await writePhonePosition({
    tripId: trip.id,
    latitude: input.latitude,
    longitude: input.longitude,
    recordedAt: input.recordedAt,
  });
  console.info(`[gps] ${saved.recordedAt} ${trip.id} ${saved.latitude},${saved.longitude}`);
  try {
    await noteDriverGps(trip.id, saved.recordedAt);
  } catch {
    console.error("[activity] gps event was not stored");
  }
  return { error: null, recordedAt: saved.recordedAt };
}
