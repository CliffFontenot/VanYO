import { googleMapsEmbedUrl } from "@/lib/map-link";

export function LiveLocation({ url }: { url: string | null }) {
  if (!url) {
    return (
      <p className="mt-4 rounded-2xl border border-dashed border-line bg-card px-4 py-3 text-sm leading-6">
        Încă nu există locație live.
      </p>
    );
  }

  const embedUrl = googleMapsEmbedUrl(url);

  return (
    <section className="mt-4 rounded-3xl border border-line bg-card p-4">
      <h2 className="font-display font-extrabold tracking-tight text-2xl leading-none text-brand-deep">Locație live</h2>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-4 inline-flex h-12 w-full items-center justify-center rounded-xl bg-brand text-base font-semibold text-white hover:bg-brand-deep"
      >
        Autobuzul pe hartă
      </a>
      {embedUrl ? (
        <iframe
          title="Harta"
          src={embedUrl}
          className="mt-3 h-48 w-full rounded-2xl border border-line"
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
        />
      ) : null}
    </section>
  );
}
