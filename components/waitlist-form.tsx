import { joinRouteWaitlist } from "@/app/rute/actions";
import { joinSearchWaitlist } from "@/app/trips/actions";
import { WAITLIST_NOTICES, type WaitlistNoticeCode } from "@/lib/waitlist-public";

const CONSENT =
  "Sunt de acord să fiu contactat despre această rută. Datele se șterg după 12 luni sau la cerere.";

export function WaitlistForm({
  fromId,
  toId,
  notice,
  mode = "route",
  date = "",
}: {
  fromId: string;
  toId: string;
  notice: WaitlistNoticeCode | null;
  mode?: "route" | "search";
  date?: string;
}) {
  const message = notice ? WAITLIST_NOTICES[notice] : null;
  if (message?.tone === "ok") {
    return (
      <p role="status" className="mt-6 rounded-3xl border border-line bg-card p-4 text-sm leading-6">
        {message.text}
      </p>
    );
  }

  return (
    <form action={mode === "search" ? joinSearchWaitlist : joinRouteWaitlist} className="relative mt-6 rounded-3xl border border-line bg-card p-4">
      <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Anunță-mă</h2>
      <p className="mt-3 text-sm leading-6 text-muted">Lasă un telefon sau un e-mail.</p>
      {message ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {message.text}
        </p>
      ) : null}
      <input type="hidden" name="from" value={fromId} />
      <input type="hidden" name="to" value={toId} />
      {mode === "search" ? <input type="hidden" name="date" value={date} /> : null}
      <div className="absolute top-auto left-[-10000px] h-px w-px overflow-hidden" aria-hidden="true">
        <label>
          Website
          <input type="text" name="company_url" tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>
      <div className="mt-4">
        <label htmlFor="waitlist-phone" className="text-sm font-semibold">
          Telefon
        </label>
        <input
          id="waitlist-phone"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          maxLength={20}
          className="mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink"
        />
      </div>
      <div className="mt-4">
        <label htmlFor="waitlist-email" className="text-sm font-semibold">
          E-mail
        </label>
        <input
          id="waitlist-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          maxLength={120}
          className="mt-1.5 h-12 w-full rounded-xl border border-line bg-paper px-3 text-base text-ink"
        />
      </div>
      <div className="mt-4">
        <label htmlFor="waitlist-note" className="text-sm font-semibold">
          Notă
        </label>
        <textarea
          id="waitlist-note"
          name="note"
          rows={3}
          maxLength={500}
          className="mt-1.5 w-full rounded-xl border border-line bg-paper px-3 py-3 text-base text-ink"
        />
      </div>
      <label className="mt-4 flex items-start gap-3 text-sm leading-6">
        <input
          type="checkbox"
          name="consent"
          value="yes"
          required
          className="mt-1 h-5 w-5 shrink-0 accent-brand"
        />
        <span>{CONSENT}</span>
      </label>
      <button
        type="submit"
        className="mt-4 h-12 w-full rounded-xl bg-brand text-base font-semibold text-white hover:bg-brand-deep"
      >
        Anunță-mă
      </button>
    </form>
  );
}
