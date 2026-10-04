import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="bg-pine-deep text-paper">
      <div className="mx-auto flex w-full max-w-lg flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 sm:max-w-xl">
        <Link href="/" className="min-w-0 rounded-lg">
          <span className="block font-display text-xl leading-none tracking-tight">
            Drum Bun
          </span>
          <span className="mt-1 block text-sm text-paper/80">O călătorie bună</span>
        </Link>
        <nav aria-label="Principal" className="flex flex-wrap justify-end gap-1 text-sm font-semibold">
          <Link href="/" className="rounded-full px-3 py-2 hover:bg-white/10">
            Caută
          </Link>
          <Link href="/rute" className="rounded-full px-3 py-2 hover:bg-white/10">
            Rute
          </Link>
          <Link href="/devino-sofer" className="rounded-full px-3 py-2 hover:bg-white/10">
            Șofer
          </Link>
          <Link href="/admin" className="rounded-full px-3 py-2 hover:bg-white/10">
            Admin
          </Link>
        </nav>
      </div>
    </header>
  );
}
