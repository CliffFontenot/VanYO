import Link from "next/link";

export default function OcasieNotFound() {
  return (
    <div>
      <h1 className="font-display text-4xl leading-none text-pine-deep">Ocazia nu există</h1>
      <p className="mt-3 text-muted">Verifică legătura sau trimite o cerere nouă.</p>
      <Link
        href="/ocasie"
        className="mt-6 inline-flex h-12 items-center justify-center rounded-xl bg-pine px-5 font-semibold text-paper"
      >
        Opresc o ocazie
      </Link>
    </div>
  );
}
