import Image from "next/image";
import Link from "next/link";
import { BRAND_NAME, BRAND_TAGLINE } from "@/lib/brand";

export function SiteHeader() {
  return (
    <header className="bg-brand text-white">
      <div className="mx-auto flex w-full max-w-lg flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 sm:max-w-xl">
        <Link href="/" className="flex min-w-0 items-center gap-2 rounded-lg">
          <Image
            src="/brand/symbol-van-reverse.svg"
            width={40}
            height={24}
            alt=""
            aria-hidden
            unoptimized
            priority
            className="h-6 w-10 shrink-0"
          />
          <span className="min-w-0">
            <span className="block font-display text-xl leading-none font-extrabold tracking-tight">
              {BRAND_NAME}
            </span>
            <span className="mt-1 block text-sm text-white/90">{BRAND_TAGLINE}</span>
          </span>
        </Link>
        <nav aria-label="Principal" className="flex flex-wrap justify-end gap-1 text-sm font-semibold">
          <Link href="/" className="rounded-full px-3 py-2 hover:bg-white/10">
            Caută
          </Link>
          <Link href="/calatoriile-mele" className="rounded-full px-3 py-2 hover:bg-white/10">
            Cursele mele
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
