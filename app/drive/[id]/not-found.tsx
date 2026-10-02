import Link from "next/link";

export default function DriveNotFound() {
  return (
    <div>
      <h1 className="font-display text-4xl leading-none text-pine-deep">Cursa nu există</h1>
      <p className="mt-3 text-muted">Verifică legătura sau întoarce-te la administrare.</p>
      <Link
        href="/admin"
        className="mt-6 inline-flex h-12 items-center justify-center rounded-xl bg-pine px-5 font-semibold text-paper"
      >
        Administrare
      </Link>
    </div>
  );
}
