import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Pagină negăsită",
};

export default function NotFound() {
  return (
    <div>
      <h1 className="font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">
        Pagina nu există
      </h1>
      <p className="mt-3 text-muted">Verifică adresa sau caută o cursă.</p>
      <Link
        href="/"
        className="mt-6 inline-flex h-12 items-center justify-center rounded-xl bg-brand px-5 font-semibold text-white"
      >
        Caută curse
      </Link>
    </div>
  );
}
