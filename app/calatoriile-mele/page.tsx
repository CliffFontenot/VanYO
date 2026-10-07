import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { EnsureRider } from "@/components/ensure-rider";
import { RebookActions } from "@/components/rebook-actions";
import { SampleBadge } from "@/components/sample-badge";
import { readRiderKey } from "@/lib/rider-key";
import { listMyTrips } from "@/lib/my-trips";

export const metadata: Metadata = {
  title: "Cursele mele",
  robots: { index: false, follow: false },
};

export default async function MyTripsPage() {
  await connection();
  const riderKey = await readRiderKey();
  const trips = await listMyTrips(riderKey);
  return (
    <section>
      <EnsureRider refreshOnCreate />
      <p className="text-sm font-semibold tracking-wide text-brand uppercase">Călător</p>
      <h1 className="mt-2 font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">
        Cursele mele
      </h1>
      <p className="mt-3 text-sm leading-6 text-muted">
        Cursele plătite de pe acest dispozitiv. Nu este un cont: telefonul ține o cheie în browser.
      </p>
      {trips.length === 0 ? (
        <p className="mt-6 rounded-3xl border border-line bg-card p-4 text-sm leading-6">
          Încă nu este nicio cursă plătită aici. După o plată, o găsești în listă.
        </p>
      ) : (
        <ul className="mt-6 grid gap-4">
          {trips.map((trip) => (
            <li key={trip.id} className="rounded-3xl border border-line bg-card p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold break-words">{trip.routeLabel}</h2>
                {trip.sample ? <SampleBadge /> : null}
              </div>
              <p className="mt-1 text-sm capitalize text-muted">
                {trip.whenLabel}
                {trip.timeLabel ? ` · ${trip.timeLabel}` : ""}
              </p>
              <p className="mt-2 text-sm">
                {trip.riderName ? `${trip.riderName} · ` : ""}
                {trip.seats === 1 ? "1 loc" : `${trip.seats} locuri`} · {trip.amountLabel}
              </p>
              <p className="mt-3 text-sm">
                <Link
                  href={trip.receiptPath}
                  className="font-semibold text-brand underline-offset-2 hover:underline"
                >
                  Confirmare de plată
                </Link>
              </p>
              <RebookActions againHref={trip.againHref} returnHref={trip.returnHref} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
