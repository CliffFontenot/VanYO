import type { Metadata } from "next";
import Link from "next/link";
import { OcasieForm } from "@/components/ocazie-form";

export const metadata: Metadata = {
  title: "Opresc o ocazie",
};

export default function NewOcasiePage() {
  return (
    <section>
      <Link
        href="/"
        className="text-sm font-semibold text-brand underline-offset-2 hover:underline"
      >
        Înapoi la căutare
      </Link>
      <p className="mt-4 text-sm font-semibold tracking-wide text-brand uppercase">Ocazie</p>
      <h1 className="mt-2 font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">Opresc o ocazie</h1>
      <OcasieForm />
    </section>
  );
}
