import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Pagină negăsită",
};

export default function NotFound() {
  return (
    <div>
      <h1 className="font-display text-4xl leading-none text-pine-deep">
        Pagina nu există
      </h1>
      <p className="mt-3 text-muted">Verifică adresa sau caută o cursă.</p>
      <Link
        href="/"
        className="mt-6 inline-flex h-12 items-center justify-center rounded-xl bg-pine px-5 font-semibold text-paper"
      >
        Caută curse
      </Link>
    </div>
  );
}
