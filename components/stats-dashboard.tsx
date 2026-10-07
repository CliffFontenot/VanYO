import Link from "next/link";
import { SampleBadge } from "@/components/sample-badge";
import { formatBani, formatDateRo } from "@/lib/format";
import { csvHref, statsHref, type ValidationDashboard } from "@/lib/validation-stats";

export function StatsDashboard({ dashboard }: { dashboard: ValidationDashboard }) {
  const { snapshot } = dashboard;
  const rows = [...snapshot.rows].reverse();
  return (
    <div className="stats-board">
      <p className="text-sm font-semibold tracking-wide text-brand uppercase">Admin</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <h1 className="font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">
          Statistici
        </h1>
        {dashboard.includesSample ? <SampleBadge /> : null}
      </div>
      <p className="mt-3 text-sm leading-6 text-muted">
        Numai totaluri. Fără nume, telefoane sau adrese IP. GMV este tariful plus taxa încasată.
        Taxa VanYO este 2,49 lei pe loc, sau 1 leu pe loc sub 10 lei. Costul Stripe este o estimare:
        1,5% + 1 RON pe plată.
      </p>
      <p className="no-print mt-3 text-sm">
        <Link href="/admin" className="font-semibold text-brand underline-offset-2 hover:underline">
          Înapoi la administrare
        </Link>
      </p>

      <div className="no-print mt-5 flex flex-wrap gap-2">
        <FilterLink href={statsHref(dashboard.filter, "day")} current={dashboard.granularity === "day"}>
          Pe zi
        </FilterLink>
        <FilterLink href={statsHref(dashboard.filter, "week")} current={dashboard.granularity === "week"}>
          Pe săptămână
        </FilterLink>
      </div>
      <div className="no-print mt-3 flex flex-wrap gap-2">
        {dashboard.options.map((option) => (
          <FilterLink
            key={option.id}
            href={statsHref(option.id, dashboard.granularity)}
            current={option.id === dashboard.filter}
          >
            {option.label}
          </FilterLink>
        ))}
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Rezervări plătite" value={String(snapshot.totals.paidBookings)} />
        <Stat label="GMV" value={formatBani(snapshot.totals.gmvBani)} />
        <Stat label="Venit VanYO" value={formatBani(snapshot.totals.feeBani)} />
        <Stat label="Cost Stripe estimat" value={formatBani(snapshot.totals.stripeBani)} />
        <Stat label="Călători unici" value={String(snapshot.totals.uniqueRiders)} />
        <Stat label="Noi" value={String(snapshot.totals.newRiders)} />
        <Stat label="Reveniți" value={String(snapshot.totals.returningRiders)} />
        <Stat
          label="Repetare la 30 de zile"
          value={snapshot.repeatRate === null ? "—" : percent(snapshot.repeatRate)}
        />
      </dl>
      <p className="mt-3 text-sm leading-6 text-muted">
        {snapshot.repeatEligible === 0
          ? "Încă nu este un călător a cărui primă plată are 30 de zile."
          : `${snapshot.repeaters} din ${snapshot.repeatEligible} călători eligibili au rezervat din nou în 30 de zile.`}
      </p>

      <section className="mt-8">
        <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">
          Opriți după 1, 2 sau 3 curse
        </h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          Proxy pentru călători care poate au trecut la șofer. Numărăm doar pe cei fără o rezervare
          nouă în ultimele 14 zile.
        </p>
        <dl className="mt-4 grid grid-cols-3 gap-3">
          <Stat label="După cursa 1" value={String(snapshot.stoppedAfter[0])} />
          <Stat label="După cursa 2" value={String(snapshot.stoppedAfter[1])} />
          <Stat label="După cursa 3" value={String(snapshot.stoppedAfter[2])} />
        </dl>
      </section>

      <section className="mt-8 overflow-x-auto">
        <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">
          {dashboard.granularity === "week" ? "Pe săptămână" : "Pe zi"}
        </h2>
        <table className="mt-4 w-full min-w-[44rem] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-line text-muted">
              <th className="py-2 pr-3 font-semibold">Perioadă</th>
              <th className="py-2 pr-3 font-semibold">Plăți</th>
              <th className="py-2 pr-3 font-semibold">GMV</th>
              <th className="py-2 pr-3 font-semibold">Taxă</th>
              <th className="py-2 pr-3 font-semibold">Stripe</th>
              <th className="py-2 pr-3 font-semibold">Unici</th>
              <th className="py-2 pr-3 font-semibold">Noi</th>
              <th className="py-2 pr-3 font-semibold">Reveniți</th>
              <th className="py-2 pr-3 font-semibold">Șoferi</th>
              <th className="py-2 pr-3 font-semibold">Minute</th>
              <th className="py-2 pr-3 font-semibold">Plecări</th>
              <th className="py-2 pr-3 font-semibold">Cu loc</th>
              <th className="py-2 font-semibold">Locuri/plecare</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-b border-line/80">
                <td className="py-2 pr-3 whitespace-nowrap">{periodLabel(row.key, dashboard.granularity)}</td>
                <td className="py-2 pr-3 tabular-nums">{row.paidBookings}</td>
                <td className="py-2 pr-3 tabular-nums">{formatBani(row.gmvBani)}</td>
                <td className="py-2 pr-3 tabular-nums">{formatBani(row.feeBani)}</td>
                <td className="py-2 pr-3 tabular-nums">{formatBani(row.stripeBani)}</td>
                <td className="py-2 pr-3 tabular-nums">{row.uniqueRiders}</td>
                <td className="py-2 pr-3 tabular-nums">{row.newRiders}</td>
                <td className="py-2 pr-3 tabular-nums">{row.returningRiders}</td>
                <td className="py-2 pr-3 tabular-nums">{row.driversOnline}</td>
                <td className="py-2 pr-3 tabular-nums">{row.avgOnlineMinutes ?? "—"}</td>
                <td className="py-2 pr-3 tabular-nums">{row.departuresRun}</td>
                <td className="py-2 pr-3 tabular-nums">{row.departuresWithBooking}</td>
                <td className="py-2 tabular-nums">{row.avgSeats ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-sm leading-6 text-muted">
          Șoferi: câți au apăsat Go online sau au trimis GPS în ziua respectivă. Minutele sunt media
          pe șofer, din sesiunile online. O sesiune încă deschisă este plafonată la 12 ore. Plecări:
          curse marcate În curs sau Finalizată. Locuri/plecare: media locurilor VanYO pe cursele
          efectuate.
        </p>
      </section>

      <section className="mt-8 overflow-x-auto">
        <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">
          Retenție pe cohorte
        </h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          Rândul este săptămâna primei plăți. Coloanele sunt săptămânile de după, cu partea din
          cohortă care a mai rezervat.
        </p>
        {snapshot.cohorts.length === 0 ? (
          <p className="mt-4 text-sm text-muted">Nu sunt cohorte în ultimele 12 săptămâni.</p>
        ) : (
          <table className="mt-4 w-full min-w-[36rem] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line text-muted">
                <th className="py-2 pr-3 font-semibold">Cohortă</th>
                <th className="py-2 pr-3 font-semibold">Călători</th>
                {Array.from({ length: 6 }, (_, index) => (
                  <th key={index} className="py-2 pr-3 font-semibold">
                    S{index}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {snapshot.cohorts.map((cohort) => (
                <tr key={cohort.weekStart} className="border-b border-line/80">
                  <td className="py-2 pr-3 whitespace-nowrap">{periodLabel(cohort.weekStart, "week")}</td>
                  <td className="py-2 pr-3 tabular-nums">{cohort.size}</td>
                  {cohort.weeks.map((week, index) => (
                    <td key={index} className="py-2 pr-3 tabular-nums">
                      {week.share === null ? "—" : percent(week.share)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <p className="no-print mt-6">
        <a
          href={csvHref(dashboard.filter)}
          className="inline-flex h-12 items-center justify-center rounded-xl bg-brand px-4 text-base font-semibold text-white hover:bg-brand-deep"
        >
          Descarcă CSV zilnic
        </a>
      </p>
    </div>
  );
}

function FilterLink({
  href,
  current,
  children,
}: {
  href: string;
  current: boolean;
  children: string;
}) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={`inline-flex h-10 items-center rounded-full px-3 text-sm font-semibold ${
        current ? "bg-brand text-white" : "border border-line bg-card text-ink"
      }`}
    >
      {children}
    </Link>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line bg-card px-3 py-3">
      <dt className="text-xs font-semibold tracking-wide text-muted uppercase">{label}</dt>
      <dd className="mt-1 font-display font-extrabold tracking-tight text-2xl leading-none tabular-nums text-brand-deep">
        {value}
      </dd>
    </div>
  );
}

function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

function periodLabel(isoDate: string, granularity: "day" | "week"): string {
  const text = formatDateRo(isoDate);
  if (granularity === "day") {
    return text;
  }
  return `săpt. ${text}`;
}
