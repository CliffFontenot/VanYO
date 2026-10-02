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
        className="text-sm font-semibold text-pine underline-offset-2 hover:underline"
      >
        Înapoi la căutare
      </Link>
      <p className="mt-4 text-sm font-semibold tracking-wide text-gold uppercase">Ocazie</p>
      <h1 className="mt-2 font-display text-4xl leading-none text-pine-deep">Opresc o ocazie</h1>
      <OcasieForm />
    </section>
  );
}
