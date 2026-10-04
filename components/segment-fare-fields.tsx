"use client";

export type FareField = {
  fromStopId: string;
  toStopId: string;
  fromName: string;
  toName: string;
  suggestedRon: number;
  overrideRon: number | null;
};

const inputClassName =
  "h-12 w-full rounded-xl border border-line bg-card px-3 text-base text-ink tabular-nums md:w-24";

/** Editable segment cells. The full-trip price stays in the normal price field. */
export function SegmentFareFields({
  cells,
  pending = false,
  named = false,
  values,
  onChange,
}: {
  cells: readonly FareField[];
  pending?: boolean;
  named?: boolean;
  values?: Readonly<Record<string, string>>;
  onChange?: (key: string, value: string) => void;
}) {
  if (cells.length === 0) {
    return null;
  }
  const rows = uniqueStops(cells.map((cell) => ({ id: cell.fromStopId, name: cell.fromName })));
  const columns = uniqueStops(cells.map((cell) => ({ id: cell.toStopId, name: cell.toName })));
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[18rem] border-separate border-spacing-x-2 border-spacing-y-3 text-left text-sm">
        <caption className="sr-only">Prețuri pe segmente, în lei. Gol înseamnă prețul sugerat.</caption>
        <thead>
          <tr>
            <th className="p-1 font-semibold text-muted">De la</th>
            {columns.map((column) => (
              <th key={column.id} className="max-w-40 p-1 font-semibold break-words">
                {column.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <th className="max-w-40 p-1 text-left font-semibold break-words">{row.name}</th>
              {columns.map((column) => {
                const cell = cells.find((item) => item.fromStopId === row.id && item.toStopId === column.id);
                return (
                  <td key={column.id} className="p-1 align-middle">
                    {cell ? (
                      <FareInput cell={cell} pending={pending} named={named} values={values} onChange={onChange} />
                    ) : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FareInput({
  cell,
  pending,
  named,
  values,
  onChange,
}: {
  cell: FareField;
  pending: boolean;
  named: boolean;
  values?: Readonly<Record<string, string>>;
  onChange?: (key: string, value: string) => void;
}) {
  const key = fareKey(cell);
  const placeholder = String(cell.suggestedRon);
  const shared = {
    id: fieldId(cell),
    inputMode: "numeric" as const,
    autoComplete: "off" as const,
    disabled: pending,
    placeholder,
    "aria-label": `De la ${cell.fromName} până la ${cell.toName}, lei`,
    className: inputClassName,
  };
  if (named) {
    return (
      <input
        {...shared}
        name={`fare:${cell.fromStopId}:${cell.toStopId}`}
        defaultValue={cell.overrideRon === null ? "" : String(cell.overrideRon)}
      />
    );
  }
  return (
    <input
      {...shared}
      value={values?.[key] ?? ""}
      onChange={(event) => onChange?.(key, event.target.value)}
    />
  );
}

function fareKey(cell: { fromStopId: string; toStopId: string }): string {
  return `${cell.fromStopId}|${cell.toStopId}`;
}

function fieldId(cell: { fromStopId: string; toStopId: string }): string {
  return `fare-${cell.fromStopId}-${cell.toStopId}`;
}

function uniqueStops(stops: readonly { id: string; name: string }[]): { id: string; name: string }[] {
  const seen = new Set<string>();
  const unique: { id: string; name: string }[] = [];
  for (const stop of stops) {
    if (seen.has(stop.id)) {
      continue;
    }
    seen.add(stop.id);
    unique.push(stop);
  }
  return unique;
}
