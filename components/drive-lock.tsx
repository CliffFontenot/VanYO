import { DrivePinForm } from "@/components/drive-pin-form";

export function DriveLockScreen({
  kicker,
  title,
  lede,
}: {
  kicker: string;
  title: string;
  lede: string;
}) {
  return (
    <section>
      <p className="text-sm font-semibold tracking-wide text-gold uppercase">{kicker}</p>
      <h1 className="mt-2 font-display text-4xl leading-none text-pine-deep">{title}</h1>
      <p className="mt-3 text-sm leading-6 text-muted">{lede}</p>
      <DrivePinForm />
    </section>
  );
}

export function UnprotectedNotice() {
  return (
    <p
      role="note"
      className="mt-4 rounded-2xl border-2 border-gold bg-gold/10 px-4 py-3 text-sm font-semibold leading-6 text-ink print:hidden"
    >
      Această pagină nu este protejată. Oricine cu legătura o poate deschide.
    </p>
  );
}
