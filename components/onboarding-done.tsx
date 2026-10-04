import Link from "next/link";

export function OnboardingDone({
  name,
  driveHref,
}: {
  name: string;
  driveHref: string | null;
}) {
  return (
    <div className="mt-6 rounded-3xl border border-line bg-card p-4">
      <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Ruta așteaptă aprobarea</h2>
      <p className="mt-3 text-sm leading-6">
        {name ? `Ruta lui ${name} ` : "Ruta "}
        nu apare încă la căutare. După aprobare, călătorii o văd cu numele tău.
      </p>
      {driveHref ? (
        <Link
          href={driveHref}
          className="mt-4 inline-flex h-12 w-full items-center justify-center rounded-xl bg-brand text-base font-semibold text-white hover:bg-brand-deep"
        >
          Deschide pagina de condus
        </Link>
      ) : (
        <p className="mt-4 text-sm leading-6 text-muted">
          Pagina de condus apare la următoarea plecare.
        </p>
      )}
      <Link
        href="/sofer/autocolante"
        className="mt-3 inline-flex h-12 w-full items-center justify-center rounded-xl border border-line bg-paper text-base font-semibold text-brand"
      >
        Printează autocolante
      </Link>
      <Link
        href="/sofer/rute"
        className="mt-3 inline-flex h-12 w-full items-center justify-center rounded-xl border border-line bg-paper text-base font-semibold text-brand"
      >
        Puncte de îmbarcare
      </Link>
    </div>
  );
}
