import Link from "next/link";

export function RebookActions({
  againHref,
  returnHref,
}: {
  againHref: string | null;
  returnHref: string | null;
}) {
  if (!againHref && !returnHref) {
    return (
      <p className="no-print mt-4 text-sm leading-6 text-muted">
        Nu este o plecare liberă pe acest traseu în următoarele zile.
      </p>
    );
  }
  return (
    <div className="no-print mt-4 grid gap-2 sm:grid-cols-2">
      {againHref ? (
        <Link
          href={againHref}
          className="inline-flex h-12 items-center justify-center rounded-xl bg-brand px-4 text-base font-semibold text-white hover:bg-brand-deep"
        >
          Rezervă din nou
        </Link>
      ) : null}
      {returnHref ? (
        <Link
          href={returnHref}
          className="inline-flex h-12 items-center justify-center rounded-xl border border-brand bg-card px-4 text-base font-semibold text-brand-deep hover:bg-paper"
        >
          Drumul înapoi
        </Link>
      ) : null}
    </div>
  );
}
