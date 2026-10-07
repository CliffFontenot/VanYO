import type { Metadata, Viewport } from "next";
import { Archivo, Atkinson_Hyperlegible } from "next/font/google";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { requestMetadataBase } from "@/lib/app-origin";
import { BRAND_NAME, BRAND_TAGLINE, COLOR_BRAND } from "@/lib/brand";
import { HOME_DESCRIPTION, OG_LOCALE, SITE_NAME } from "@/lib/share-metadata";
import { OPERATOR_LABEL, SAMPLE_LABEL } from "@/lib/trips";
import "./globals.css";

const archivo = Archivo({
  subsets: ["latin", "latin-ext"],
  weight: ["700", "800"],
  variable: "--font-archivo",
  display: "swap",
});

const atkinson = Atkinson_Hyperlegible({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "700"],
  variable: "--font-atkinson",
  display: "swap",
});

const SPLASH_SCRIPT = `try {
  var path = location.pathname;
  var blocked = path === "/drive" || path.indexOf("/drive/") === 0 || path === "/sofer" || path.indexOf("/sofer/") === 0 || path === "/admin" || path.indexOf("/admin/") === 0 || path === "/pay" || path.indexOf("/pay/") === 0 || path === "/og" || path.indexOf("/og/") === 0;
  if (location.search.indexOf("nosplash=1") === -1 && !matchMedia("(prefers-reduced-motion: reduce)").matches && !matchMedia("print").matches && !blocked && !sessionStorage.getItem("db-splash")) {
    sessionStorage.setItem("db-splash", "1");
    var root = document.createElement("div");
    root.className = "db-splash";
    root.setAttribute("aria-hidden", "true");
    var stage = document.createElement("div");
    stage.className = "db-splash-stage";
    var van = document.createElement("img");
    van.src = "/brand/symbol-van-reverse.svg";
    van.alt = "";
    van.width = 168;
    van.height = 102;
    var road = document.createElement("div");
    road.className = "db-splash-road";
    var title = document.createElement("p");
    title.className = "db-splash-name";
    title.textContent = ${JSON.stringify(BRAND_NAME)};
    stage.appendChild(van);
    stage.appendChild(road);
    root.appendChild(stage);
    root.appendChild(title);
    document.documentElement.appendChild(root);
    setTimeout(function () { root.remove(); }, 1000);
  }
} catch (e) {}`;

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: await requestMetadataBase(),
    title: {
      default: BRAND_NAME,
      template: `%s · ${BRAND_NAME}`,
    },
    description: HOME_DESCRIPTION,
    applicationName: SITE_NAME,
    openGraph: {
      title: BRAND_NAME,
      description: HOME_DESCRIPTION,
      siteName: SITE_NAME,
      locale: OG_LOCALE,
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: BRAND_NAME,
      description: HOME_DESCRIPTION,
    },
    appleWebApp: {
      capable: true,
      title: BRAND_NAME,
      statusBarStyle: "default",
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: COLOR_BRAND,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ro"
      suppressHydrationWarning
      className={`${archivo.variable} ${atkinson.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col font-sans" suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: SPLASH_SCRIPT }} />
        <SiteHeader />
        <main className="mx-auto w-full max-w-lg flex-1 px-4 py-6 sm:max-w-xl">
          {children}
        </main>
        <footer className="border-t border-line px-4 py-5 text-center text-sm text-muted">
          <p>
            {BRAND_NAME}, {BRAND_TAGLINE} · Microbuze în România
          </p>
          <p className="mt-1">Primele rute: București – Ploiești – Sinaia</p>
          <p className="mt-1">
            Prețuri în RON · {SAMPLE_LABEL} și {OPERATOR_LABEL}
          </p>
          <p className="mt-2">
            <Link href="/rute" className="font-semibold text-brand underline-offset-2 hover:underline">
              Rute
            </Link>
          </p>
        </footer>
      </body>
    </html>
  );
}
