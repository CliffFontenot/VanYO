import type { Metadata } from "next";
import { OnboardingDone } from "@/components/onboarding-done";
import { OnboardingWizard } from "@/components/onboarding-wizard";
import { nextDriveHrefFor, readDriverProfile } from "@/lib/drivers";
import { readSignedDriverId } from "@/lib/drive-access";
import { shareMetadata } from "@/lib/share-metadata";

export const metadata: Metadata = shareMetadata({
  title: "Devino șofer",
  description:
    "Devino șofer pe rute din România. Primele rute sunt pe coridorul București – Ploiești – Sinaia.",
});

export default async function DevinoSoferPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await props.searchParams;
  const ref = readRef(params.ref);
  const driverId = await readSignedDriverId();
  const driver = driverId ? await readDriverProfile(driverId) : null;
  const ready = Boolean(driver?.name && driver.plate && driver.seats !== null);

  return (
    <section>
      <p className="text-sm font-semibold tracking-wide text-brand uppercase">Șofer</p>
      <h1 className="mt-2 font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">Devino șofer</h1>
      <p className="mt-3 text-sm leading-6 text-muted">
        Rute din România. Primele rute sunt pe coridorul București – Ploiești – Sinaia. Ruta intră la căutare după aprobare.
      </p>
      {driver?.hasRoutes && driver.name ? (
        <OnboardingDone name={driver.name} driveHref={await nextDriveHrefFor(driver.id)} />
      ) : (
        <OnboardingWizard
          refCode={ref}
          knownName={driver?.name ?? ""}
          initialStep={driver ? (ready ? "outbound" : "profile") : "phone"}
          phone={driver?.phone ?? ""}
        />
      )}
    </section>
  );
}

function readRef(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
  return raw.trim().slice(0, 16);
}
