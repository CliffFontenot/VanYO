import Link from "next/link";
import { CITIES } from "@/lib/corridor";
import { isIsoDate, todayInBucharest } from "@/lib/format";
import { LOCALITY_CREDIT } from "@/lib/localities";
import { listPickerChoices, localityToken, readParam, searchFieldValue } from "@/lib/search";
import { SearchForm } from "@/components/search-form";

export default async function HomePage(props: PageProps<"/">) {
  const params = await props.searchParams;
  const today = todayInBucharest();
  const from = readParam(params.from);
  const to = readParam(params.to);
  const date = readParam(params.date);
  const choices = await listPickerChoices();

  return (
    <div>
      <p className="text-sm font-semibold tracking-wide text-brand uppercase">
        România
      </p>
      <h1 className="mt-2 font-display font-extrabold tracking-tight text-4xl leading-none text-brand-deep">
        Caută o cursă
      </h1>
      <p className="mt-3 text-sm leading-6 text-muted">
        Microbuze în România. Primele rute sunt pe coridorul București – Ploiești – Sinaia.
      </p>
      <ol className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-brand">
        {CITIES.map((city, index) => (
          <li key={city.id} className="flex items-center gap-2">
            {index > 0 ? (
              <span aria-hidden="true" className="text-brand">
                —
              </span>
            ) : null}
            {city.name}
          </li>
        ))}
      </ol>
      <div className="mt-6">
        <SearchForm
          choices={choices}
          defaults={{
            from: searchFieldValue(from || "bucharest-militari", choices),
            to: searchFieldValue(to || "sinaia", choices),
            fromId: localityToken(from),
            toId: localityToken(to),
            date: isIsoDate(date) ? date : today,
          }}
        />
      </div>
      <Link
        href="/ocasie"
        className="mt-4 inline-flex h-12 w-full items-center justify-center rounded-xl border border-brand bg-card text-base font-semibold text-brand hover:bg-brand hover:text-white"
      >
        Opresc o ocazie
      </Link>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
        <Link href="/rute" className="text-sm font-semibold text-brand underline-offset-2 hover:underline">
          Rute și orare
        </Link>
        <Link href="/devino-sofer" className="text-sm font-semibold text-brand underline-offset-2 hover:underline">
          Devino șofer
        </Link>
      </div>
      <p className="mt-6 text-center text-sm text-muted">{LOCALITY_CREDIT}</p>
    </div>
  );
}
