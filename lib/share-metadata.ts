import type { Metadata } from "next";
import { BRAND_NAME, BRAND_TAGLINE } from "@/lib/brand";

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;
export const OG_LOCALE = "ro_RO";

export { BRAND_NAME as SITE_NAME };

export const HOME_DESCRIPTION = `${BRAND_NAME}, ${BRAND_TAGLINE} Microbuze în România. Primele rute sunt pe coridorul București – Ploiești – Sinaia.`;

type ShareImage = {
  url: string;
  alt: string;
};

/** Open Graph and Twitter card. Omit the image when a file-based opengraph-image supplies it. */
export function shareMetadata(input: {
  title: string;
  description: string;
  image?: ShareImage;
}): Metadata {
  const images = input.image
    ? [{ url: input.image.url, width: OG_WIDTH, height: OG_HEIGHT, alt: input.image.alt }]
    : undefined;
  return {
    title: input.title,
    description: input.description,
    openGraph: {
      title: input.title,
      description: input.description,
      siteName: BRAND_NAME,
      locale: OG_LOCALE,
      type: "website",
      ...(images ? { images } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: input.title,
      description: input.description,
    },
  };
}
