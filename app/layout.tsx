import type { Metadata, Viewport } from "next";
import { Fraunces, Source_Sans_3 } from "next/font/google";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { requestMetadataBase } from "@/lib/app-origin";
import { HOME_DESCRIPTION, OG_LOCALE, SITE_NAME } from "@/lib/share-metadata";
import { OPERATOR_LABEL, SAMPLE_LABEL } from "@/lib/trips";
import "./globals.css";

const sourceSans = Source_Sans_3({
  subsets: ["latin", "latin-ext"],
  variable: "--font-source-sans",
});

const fraunces = Fraunces({
  subsets: ["latin", "latin-ext"],
  variable: "--font-fraunces",
});

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: await requestMetadataBase(),
    title: {
      default: "Drum Bun",
      template: "%s · Drum Bun",
    },
    description: HOME_DESCRIPTION,
    applicationName: SITE_NAME,
    openGraph: {
      title: "Drum Bun",
      description: HOME_DESCRIPTION,
      siteName: SITE_NAME,
      locale: OG_LOCALE,
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: "Drum Bun",
      description: HOME_DESCRIPTION,
    },
    appleWebApp: {
      capable: true,
      title: "Drum Bun",
      statusBarStyle: "default",
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#1b4332",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ro"
      suppressHydrationWarning
      className={`${sourceSans.variable} ${fraunces.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col font-sans" suppressHydrationWarning>
        <SiteHeader />
        <main className="mx-auto w-full max-w-lg flex-1 px-4 py-6 sm:max-w-xl">
          {children}
        </main>
        <footer className="border-t border-line px-4 py-5 text-center text-sm text-muted">
          <p>Drum Bun · Microbuze în România</p>
          <p className="mt-1">Primele rute: București – Ploiești – Sinaia</p>
          <p className="mt-1">
            Prețuri în RON · {SAMPLE_LABEL} și {OPERATOR_LABEL}
          </p>
          <p className="mt-2">
            <Link href="/rute" className="font-semibold text-pine underline-offset-2 hover:underline">
              Rute
            </Link>
          </p>
        </footer>
      </body>
    </html>
  );
}
