import { formatPeople } from "@/lib/format";

export function WaitingCounts({
  stops,
  showNames = false,
}: {
  stops: { stopId: string; stopName: string; count: number; names: string[] }[];
  showNames?: boolean;
}) {
  if (stops.length === 0) {
    return null;
  }

  return (
    <section className="mt-4 rounded-3xl border border-line bg-card p-4">
      <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Cine așteaptă</h2>
      <ul className="mt-4 flex flex-col gap-4">
        {stops.map((stop) => (
          <li key={stop.stopId} className="min-w-0">
            <p className="font-semibold break-words">{stop.stopName}</p>
            <p className="mt-1 text-sm tabular-nums text-muted">{formatPeople(stop.count)}</p>
            {showNames && stop.names.length > 0 ? (
              <ul className="mt-2 flex flex-col gap-1">
                {stop.names.map((name) => (
                  <li key={name} className="text-sm break-words">
                    {name}
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
