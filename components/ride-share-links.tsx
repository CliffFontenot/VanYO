import Link from "next/link";
import { whatsAppShareUrl } from "@/lib/ride-share-public";

export function RideShareLinks({
  path,
  absoluteUrl,
}: {
  path: string;
  absoluteUrl: string | null;
}) {
  const whatsapp = absoluteUrl ? whatsAppShareUrl(absoluteUrl) : null;

  return (
    <div className="mt-4 grid gap-2">
      <Link
        href={path}
        prefetch={false}
        className="inline-flex h-12 items-center justify-center rounded-xl bg-brand text-base font-semibold text-white hover:bg-brand-deep"
      >
        Urmărește cursa
      </Link>
      {whatsapp ? (
        <a
          href={whatsapp}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-12 items-center justify-center rounded-xl border border-accent bg-card text-base font-semibold text-brand-deep"
        >
          Trimite pe WhatsApp
        </a>
      ) : null}
    </div>
  );
}
