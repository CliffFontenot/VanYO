import { connection } from "next/server";
import { BrandShareCard, SearchShareCard, cardResponse } from "@/lib/og";
import { searchCardFor } from "@/lib/search-card";

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const card = await searchCardFor(
    url.searchParams.get("from") ?? "",
    url.searchParams.get("to") ?? "",
    url.searchParams.get("date") ?? "",
  );
  if (!card) {
    return cardResponse(
      <BrandShareCard headline="Curse" lede="România · primele rute: București, Ploiești, Sinaia" />,
    );
  }
  return cardResponse(
    <SearchShareCard
      from={card.fromName}
      to={card.toName}
      dateLabel={card.dateLabel}
      countLabel={card.countLabel}
      priceLabel={card.priceLabel}
    />,
  );
}
