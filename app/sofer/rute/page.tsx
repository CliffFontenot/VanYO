import type { Metadata } from "next";
import Link from "next/link";
import { DriveLockScreen } from "@/components/drive-lock";
import { DriverRouteEditor, type PickupPrefill } from "@/components/driver-route-editor";
import { PushToggle } from "@/components/push-toggle";
import { readDriveAccess, readSignedDriverId } from "@/lib/drive-access";
import { isDriverId } from "@/lib/drive-pin";
import { isLocalityId, localityById } from "@/lib/localities";
import { prefillPickup } from "@/lib/locality-match";
import { readDriverRouteEditor } from "@/lib/pickup-points";
import { pushPublicConfig } from "@/lib/push";
import { readParam } from "@/lib/search";

export const metadata: Metadata = {
  title: "Puncte de îmbarcare",
  robots: { index: false, follow: false },
};

export default async function DriverRoutesPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await props.searchParams;
  const [access, signedDriverId] = await Promise.all([readDriveAccess(), readSignedDriverId()]);
  const requested = readParam(params.driver);
  const driverId = access === "open" && isDriverId(requested) ? requested : signedDriverId;

  if (!driverId) {
    if (access === "locked") {
      return (
        <DriveLockScreen
          kicker="Șofer"
          title="Puncte de îmbarcare"
          lede="Introdu PIN-ul ca să deschizi pagina."
        />
      );
    }
    return <DriverPrompt />;
  }

  const editor = await readDriverRouteEditor(driverId);
  if (!editor) {
    return (
      <section>
        <h1 className="font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">Puncte de îmbarcare</h1>
        <p className="mt-4 text-sm leading-6">Șoferul nu există.</p>
      </section>
    );
  }

  return (
    <section>
      <p className="text-sm font-semibold tracking-wide text-brand uppercase">Șofer</p>
      <h1 className="mt-2 font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">Puncte de îmbarcare</h1>
      <p className="mt-3 text-sm leading-6 text-muted">
        Adaugă un punct între două opriri. Prețul, orele și locurile rămân neschimbate.
      </p>
      <p className="mt-2 text-sm font-semibold break-words">{editor.driverName}</p>
      {signedDriverId === driverId ? <PushToggle mode="driver" publicKey={pushPublicConfig()?.publicKey ?? null} /> : null}
      {editor.directions.length === 0 ? (
        <div className="mt-6">
          <p className="text-sm leading-6">Nu sunt rute salvate.</p>
          <Link
            href="/devino-sofer"
            className="mt-4 inline-flex h-12 w-full items-center justify-center rounded-xl bg-brand text-base font-semibold text-white hover:bg-brand-deep"
          >
            Devino șofer
          </Link>
        </div>
      ) : (
        <DriverRouteEditor editor={editor} prefill={await pickupPrefill(editor, readParam(params.departure), readParam(params.locality))} />
      )}
    </section>
  );
}

async function pickupPrefill(
  editor: NonNullable<Awaited<ReturnType<typeof readDriverRouteEditor>>>,
  departureId: string,
  localityId: string,
): Promise<PickupPrefill | null> {
  if (!departureId || !isLocalityId(localityId)) {
    return null;
  }
  const locality = localityById(localityId);
  if (!locality) {
    return null;
  }
  const departure = editor.directions.flatMap((direction) => direction.departures).find((item) => item.id === departureId);
  if (!departure) {
    return null;
  }
  const placed = await prefillPickup(
    departure.stops.map((stop) => ({
      id: stop.id,
      name: stop.name,
      latitude: stop.latitude,
      longitude: stop.longitude,
    })),
    locality,
  );
  if (!placed) {
    return null;
  }
  return { departureId, ...placed };
}

function DriverPrompt() {
  return (
    <section>
      <p className="text-sm font-semibold tracking-wide text-brand uppercase">Șofer</p>
      <h1 className="mt-2 font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">Intră ca șofer</h1>
      <p className="mt-3 text-sm leading-6 text-muted">
        Punctele de îmbarcare sunt pentru șoferul conectat.
      </p>
      <Link
        href="/devino-sofer"
        className="mt-4 inline-flex h-12 w-full items-center justify-center rounded-xl bg-brand text-base font-semibold text-white hover:bg-brand-deep"
      >
        Devino șofer
      </Link>
    </section>
  );
}
