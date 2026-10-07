import { ReviewMark } from "@/components/review-mark";
import { SampleBadge } from "@/components/sample-badge";
import { TestModeBadge } from "@/components/test-badge";
import { formatPeople, formatRon } from "@/lib/format";
import type { ShownPaymentStatus } from "@/lib/test-payment";
import type { TripLabel } from "@/lib/trips";

export type DaySheetRider = {
  id: string;
  name: string;
  legLabel: string | null;
  statusLabel: ShownPaymentStatus;
  amountRon: number | null;
  stripeTestMode: boolean;
};

export type DaySheetStop = {
  stopId: string;
  stopName: string;
  pending?: boolean;
  riders: DaySheetRider[];
};

export type DaySheetOcasie = {
  id: string;
  name: string;
  headcount: number;
  statusLabel: ShownPaymentStatus;
  amountRon: number | null;
  stripeTestMode: boolean;
};

export type DaySheetView = {
  label: TripLabel;
  fromStopName: string;
  toStopName: string;
  dateLabel: string;
  departsAt: string;
  arrivesAt: string;
  operator: string;
  stops: { id: string; name: string; pending?: boolean }[];
  statusLabel: string;
  minutesLabel: string | null;
  riderNote: string | null;
  runLabel: string;
  gpsLabel: string;
  waiting: DaySheetStop[];
  accepted: DaySheetOcasie[];
  paidRon: number;
};

export function DaySheet({ view }: { view: DaySheetView }) {
  return (
    <article className="day-sheet mt-6 rounded-3xl border border-line bg-card p-4 print:rounded-none print:border-0 print:bg-white print:p-0">
      <div className="flex flex-wrap items-center gap-2">
        <SampleBadge label={view.label} />
        <p className="text-sm font-semibold tracking-wide text-brand uppercase">Foaia zilei</p>
      </div>
      <h1 className="mt-2 font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">
        {view.fromStopName} → {view.toStopName}
      </h1>
      <dl className="mt-4 grid gap-3 text-sm">
        <div>
          <dt className="font-semibold">Data</dt>
          <dd className="mt-1 capitalize">{view.dateLabel}</dd>
        </div>
        <div>
          <dt className="font-semibold">Ore</dt>
          <dd className="mt-1 tabular-nums">
            Plecare {view.departsAt}
            <span aria-hidden="true"> – </span>
            Sosire {view.arrivesAt}
          </dd>
        </div>
        <div>
          <dt className="font-semibold">Operator</dt>
          <dd className="mt-1 break-words">{view.operator}</dd>
        </div>
        <div>
          <dt className="font-semibold">Opriri</dt>
          <dd className="mt-1">
            {view.stops.length === 0 ? (
              "Nicio oprire."
            ) : (
              <ol className="list-decimal pl-5">
                {view.stops.map((stop) => (
                  <li key={stop.id} className="break-words">
                    {stop.name}
                    {stop.pending ? <ReviewMark /> : null}
                  </li>
                ))}
              </ol>
            )}
          </dd>
        </div>
        <div>
          <dt className="font-semibold">Stare</dt>
          <dd className="mt-1">
            {view.statusLabel}
            {view.minutesLabel ? <span className="tabular-nums"> · {view.minutesLabel}</span> : null}
            {view.riderNote ? <span className="mt-1 block text-muted">{view.riderNote}</span> : null}
          </dd>
        </div>
        <div>
          <dt className="font-semibold">Cursă</dt>
          <dd className="mt-1">{view.runLabel}</dd>
        </div>
        <div>
          <dt className="font-semibold">Ultima poziție GPS</dt>
          <dd className="mt-1 tabular-nums">{view.gpsLabel}</dd>
        </div>
      </dl>

      <section className="mt-6">
        <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Cine așteaptă</h2>
        <p className="mt-2 text-sm text-muted">TEST · Neachitat sau Achitat (test).</p>
        {view.waiting.length === 0 ? (
          <p className="mt-3 text-sm font-semibold">Nimeni nu așteaptă.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-4">
            {view.waiting.map((stop) => (
              <li key={stop.stopId}>
                <h3 className="font-semibold break-words">
                  {stop.stopName}
                  {stop.pending ? <ReviewMark /> : null}
                </h3>
                <ul className="mt-1 flex flex-col gap-1">
                  {stop.riders.map((rider) => (
                    <li key={rider.id} className="text-sm break-words">
                      {rider.name}
                      {rider.legLabel ? ` · ${rider.legLabel}` : ""} · {rider.statusLabel}
                      {rider.amountRon !== null ? ` · ${formatRon(rider.amountRon)}` : ""}
                      {rider.stripeTestMode ? " · TEST MODE" : ""}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-6">
        <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Ocazii acceptate</h2>
        {view.accepted.length === 0 ? (
          <p className="mt-3 text-sm font-semibold">Nicio ocazie acceptată.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            {view.accepted.map((item) => (
              <li key={item.id} className="text-sm break-words">
                {item.name} · {formatPeople(item.headcount)} · {item.statusLabel}
                {item.amountRon !== null ? ` · ${formatRon(item.amountRon)}` : ""}
                {item.stripeTestMode ? " · TEST MODE" : ""}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Încasări azi (test)</h2>
          <TestModeBadge />
        </div>
        <p className="mt-3 text-lg font-semibold text-brand tabular-nums">{formatRon(view.paidRon)}</p>
        <p className="mt-1 text-sm leading-6 text-muted">
          TEST MODE. Suma este tariful biletelor. Taxa de rezervare VanYO nu intră aici. Cei 3% ai
          șoferului se calculează din tarif, nu din taxă. Nu sunt bani reali.
        </p>
      </section>
    </article>
  );
}
