import Link from "next/link";
import { PrintButton } from "@/components/print-button";
import { RebookActions } from "@/components/rebook-actions";
import { SampleBadge } from "@/components/sample-badge";
import { TestBadge, TestModeBadge } from "@/components/test-badge";
import { BRAND_NAME } from "@/lib/brand";
import type { ReceiptModel } from "@/lib/receipt";

export function ReceiptSheet({ receipt }: { receipt: ReceiptModel }) {
  return (
    <article className="receipt">
      <p className="text-sm font-semibold tracking-wide text-brand uppercase">{BRAND_NAME}</p>
      <h1 className="mt-2 font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">
        Confirmare de plată
      </h1>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <TestBadge />
        {receipt.stripeTestMode ? <TestModeBadge /> : null}
        {receipt.sample ? <SampleBadge /> : null}
      </div>
      <p className="mt-3 text-sm leading-6 text-ink">
        Aceasta este o confirmare de rezervare și plată. Nu este un bon fiscal. Bonul fiscal îl
        primești de la transportator.
      </p>

      <section className="mt-6 rounded-3xl border border-line bg-card p-4">
        <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">
          Cursa
        </h2>
        <p className="mt-3 text-lg font-semibold break-words">
          {receipt.fromName} → {receipt.toName}
        </p>
        <p className="mt-1 text-sm capitalize text-muted">{receipt.tripDateLabel}</p>
        <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
          <div>
            <dt className="text-muted">Plecare</dt>
            <dd className="mt-1 font-semibold tabular-nums">{receipt.departsAt}</dd>
          </div>
          <div>
            <dt className="text-muted">Sosire</dt>
            <dd className="mt-1 font-semibold tabular-nums">{receipt.arrivesAt}</dd>
          </div>
          <div>
            <dt className="text-muted">Urcare</dt>
            <dd className="mt-1 font-semibold break-words">{receipt.boardName}</dd>
          </div>
          <div>
            <dt className="text-muted">Coborâre</dt>
            <dd className="mt-1 font-semibold break-words">{receipt.alightName}</dd>
          </div>
          {receipt.operatorName ? (
            <div className="col-span-2">
              <dt className="text-muted">Operator</dt>
              <dd className="mt-1 font-semibold break-words">{receipt.operatorName}</dd>
            </div>
          ) : null}
          {receipt.driverName ? (
            <div>
              <dt className="text-muted">Șofer</dt>
              <dd className="mt-1 font-semibold break-words">{receipt.driverName}</dd>
            </div>
          ) : null}
          {receipt.plate ? (
            <div>
              <dt className="text-muted">Vehicul</dt>
              <dd className="mt-1 font-semibold tabular-nums">{receipt.plate}</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-muted">Locuri</dt>
            <dd className="mt-1 font-semibold">{receipt.seatsLabel}</dd>
          </div>
          {receipt.riderName ? (
            <div>
              <dt className="text-muted">Nume</dt>
              <dd className="mt-1 font-semibold break-words">{receipt.riderName}</dd>
            </div>
          ) : null}
        </dl>
      </section>

      <section className="mt-4 rounded-3xl border border-line bg-card p-4">
        <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">
          Plată
        </h2>
        <dl className="mt-4 grid gap-3 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted">Tarif bilet</dt>
            <dd className="font-semibold tabular-nums">{receipt.fareLabel}</dd>
          </div>
          {receipt.feeLabel ? (
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted">Taxă de rezervare {BRAND_NAME}</dt>
              <dd className="font-semibold tabular-nums">{receipt.feeLabel}</dd>
            </div>
          ) : null}
          <div className="flex items-baseline justify-between gap-3 border-t border-line pt-3 text-base">
            <dt className="font-semibold">Total plătit</dt>
            <dd className="font-display font-extrabold tabular-nums text-brand-deep">{receipt.totalLabel}</dd>
          </div>
        </dl>
        {receipt.feeLabel ? (
          <p className="mt-3 text-sm leading-6 text-muted">
            Taxa de rezervare este 2,49 lei pe loc, sau 1 leu pe loc când tariful unui loc este sub 10 lei.
          </p>
        ) : null}
        <dl className="mt-4 grid gap-3 text-sm">
          <div>
            <dt className="text-muted">Metodă</dt>
            <dd className="mt-1 font-semibold">{receipt.methodLabel}</dd>
          </div>
          <div>
            <dt className="text-muted">Referință</dt>
            <dd className="mt-1 font-semibold break-all">{receipt.id}</dd>
          </div>
          <div>
            <dt className="text-muted">Data plății</dt>
            <dd className="mt-1 font-semibold">{receipt.paidAtLabel}</dd>
          </div>
        </dl>
      </section>

      <PrintButton label="Printează sau salvează PDF" />
      <RebookActions againHref={receipt.againHref} returnHref={receipt.returnHref} />
      <p className="no-print mt-4 text-sm">
        <Link href="/calatoriile-mele" className="font-semibold text-brand underline-offset-2 hover:underline">
          Cursele mele
        </Link>
      </p>
    </article>
  );
}
