import type { Metadata } from "next";
import Link from "next/link";
import { DriveLockScreen } from "@/components/drive-lock";
import { StickerSheet, type StickerView } from "@/components/sticker-sheet";
import { requestOrigin } from "@/lib/app-origin";
import { readDriveAccess, readSignedDriverId } from "@/lib/drive-access";
import { isDriverId } from "@/lib/drive-pin";
import { qrSvg } from "@/lib/qr-svg";
import { readParam } from "@/lib/search";
import { riderSearchPath, stickersForDriver } from "@/lib/stickers";

export const metadata: Metadata = {
  title: "Autocolante",
  robots: { index: false, follow: false },
};

export default async function StickersPage(props: {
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
          title="Autocolante"
          lede="Introdu PIN-ul ca să deschizi pagina."
        />
      );
    }
    return <DriverPrompt />;
  }

  const models = await stickersForDriver(driverId);
  if (!models) {
    return (
      <section>
        <h1 className="font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">Autocolante</h1>
        <p className="mt-4 text-sm leading-6">Șoferul nu există.</p>
      </section>
    );
  }
  if (models.length === 0) {
    return (
      <section>
        <h1 className="font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">Autocolante</h1>
        <p className="mt-4 text-sm leading-6">Nu sunt rute aprobate sau în așteptare.</p>
      </section>
    );
  }

  const origin = await requestOrigin();
  const stickers: StickerView[] = await Promise.all(
    models.map(async (model) => ({
      key: model.key,
      directionLabel: model.directionLabel,
      fromName: model.fromName,
      toName: model.toName,
      departures: model.departures,
      priceLabel: model.priceLabel,
      plate: model.plate,
      qrSvg: await qrSvg(origin + riderSearchPath(model.fromCity, model.toCity, model.referralCode)),
    })),
  );

  return <StickerSheet stickers={stickers} />;
}

function DriverPrompt() {
  return (
    <section>
      <p className="text-sm font-semibold tracking-wide text-brand uppercase">Șofer</p>
      <h1 className="mt-2 font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">Intră ca șofer</h1>
      <p className="mt-3 text-sm leading-6 text-muted">
        Autocolantele sunt pentru șoferul conectat.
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
