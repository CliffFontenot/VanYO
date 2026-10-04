import Link from "next/link";

export default function OcasieNotFound() {
  return (
    <div>
      <h1 className="font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">Ocazia nu există</h1>
      <p className="mt-3 text-muted">Verifică legătura sau trimite o cerere nouă.</p>
      <Link
        href="/ocasie"
        className="mt-6 inline-flex h-12 items-center justify-center rounded-xl bg-brand px-5 font-semibold text-white"
      >
        Opresc o ocazie
      </Link>
    </div>
  );
}
