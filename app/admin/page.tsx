import type { Metadata } from "next";
import Link from "next/link";
import { AdminGate } from "@/components/admin-gate";
import { DriveLockScreen, UnprotectedNotice } from "@/components/drive-lock";
import { PendingDrivers } from "@/components/pending-drivers";
import { PickupAdmin } from "@/components/pickup-admin";
import { ManualWaitlistAdmin, WaitlistAdmin } from "@/components/waitlist-admin";
import { listCatalogTrips } from "@/lib/departures";
import { listPendingDrivers } from "@/lib/drivers";
import { readDriveAccess } from "@/lib/drive-access";
import { listPendingPickups, pickupCountLabel } from "@/lib/pickup-points";
import { todayInBucharest } from "@/lib/format";
import { readOperatorStatuses } from "@/lib/operator-status";
import { readRiderReports } from "@/lib/reports";
import { readRunStates, runForTrip } from "@/lib/run-state";
import { statusForTrip } from "@/lib/trip-status";
import { listManualWaitlist, listWaitlistGroups } from "@/lib/waitlist";

export const metadata: Metadata = {
  title: "Administrare",
};

export default async function AdminPage() {
  const access = await readDriveAccess();
  if (access === "locked") {
    return (
      <DriveLockScreen
        kicker="Admin"
        title="Administrare"
        lede="Introdu PIN-ul ca să deschizi pagina."
      />
    );
  }

  const today = todayInBucharest();
  const [trips, reports, statuses, runs, pendingDrivers, waitlist, manualWaitlist, pickups] = await Promise.all([
    listCatalogTrips(today),
    readRiderReports(),
    readOperatorStatuses(),
    readRunStates(),
    listPendingDrivers(),
    listWaitlistGroups(),
    listManualWaitlist(),
    listPendingPickups(),
  ]);
  const rows = trips.map((trip) => ({
    trip,
    status: statusForTrip(trip.id, trip.date, reports, statuses),
    runCode: runForTrip(trip.id, trip.date, runs),
  }));

  return (
    <section>
      <p className="text-sm font-semibold tracking-wide text-brand uppercase">Admin</p>
      <h1 className="mt-2 font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">Administrare</h1>
      <p className="mt-3 text-sm font-semibold text-brand">{pickupCountLabel(pickups.length)}</p>
      <p className="mt-3 text-sm leading-6 text-muted">
        Fără conturi. Plățile sunt TEST și nu încasează bani.
      </p>
      <p className="mt-3 text-sm">
        <Link href="/admin/statistici" className="font-semibold text-brand underline-offset-2 hover:underline">
          Statistici de validare
        </Link>
      </p>
      {access === "unprotected" ? <UnprotectedNotice /> : null}
      <PendingDrivers drivers={pendingDrivers} />
      <AdminGate today={today} rows={rows} />
      <PickupAdmin points={pickups} />
      <WaitlistAdmin groups={waitlist} />
      <ManualWaitlistAdmin groups={manualWaitlist} />
    </section>
  );
}
