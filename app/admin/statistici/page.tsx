import type { Metadata } from "next";
import { DriveLockScreen, UnprotectedNotice } from "@/components/drive-lock";
import { StatsDashboard } from "@/components/stats-dashboard";
import { readDriveAccess } from "@/lib/drive-access";
import { readValidationDashboard } from "@/lib/validation-stats";

export const metadata: Metadata = {
  title: "Statistici",
  robots: { index: false, follow: false },
};

function oneParam(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

export default async function StatsPage(props: {
  searchParams: Promise<{ ruta?: string | string[]; grupare?: string | string[] }>;
}) {
  const access = await readDriveAccess();
  if (access === "locked") {
    return (
      <DriveLockScreen
        kicker="Admin"
        title="Statistici"
        lede="Introdu PIN-ul ca să deschizi pagina."
      />
    );
  }
  const search = await props.searchParams;
  const dashboard = await readValidationDashboard(oneParam(search.ruta), oneParam(search.grupare));
  return (
    <>
      {access === "unprotected" ? <UnprotectedNotice /> : null}
      <StatsDashboard dashboard={dashboard} />
    </>
  );
}
