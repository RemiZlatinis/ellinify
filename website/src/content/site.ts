import {
  GITHUB_URL,
  LICENSE_URL,
  SITE_DESCRIPTION_EL,
  SITE_URL,
  SUBTITLE_EL,
  WINDOWS_DOWNLOAD_URL,
} from "../config";

export type IconName =
  | "windows"
  | "linux"
  | "download"
  | "shield"
  | "check"
  | "arrow-right"
  | "external"
  | "github"
  | "menu"
  | "close"
  | "restore"
  | "lock"
  | "folder"
  | "code"
  | "copy";

export interface FaqItem {
  readonly question: string;
  readonly answer: string;
}

export const ROUTES = {
  home: "/",
  games: "/games/",
  download: "/download/",
  safety: "/safety/",
  requests: "/requests/",
  credits: "/credits/",
} as const;

export const EXTERNAL_LINKS = {
  github: GITHUB_URL,
  license: LICENSE_URL,
  thirdPartyNotices: `${GITHUB_URL}/blob/main/THIRD_PARTY_NOTICES.md`,
  issues: `${GITHUB_URL}/issues`,
  somCredits: "https://github.com/RemiZlatinis/shadow-of-mordor-greek-language-pack",
  sowCredits: "https://github.com/RemiZlatinis/shadow-of-war-greek-language-pack",
} as const;

export const DOWNLOAD_CTA = {
  heading: "Ξεκίνα στα ελληνικά",
  body: "Κατέβασε το Ellinify και βάλε ελληνική μετάφραση στο παιχνίδι σου σε λίγα λεπτά.",
  note: "Χωρίς λογαριασμό, χωρίς διαφημίσεις, χωρίς τηλεμετρία.",
} as const;

/** App version, derived from the single download URL in config (keeps release links in sync). */
export const APP_VERSION: string =
  /Ellinify_(\d+\.\d+\.\d+)_/.exec(WINDOWS_DOWNLOAD_URL)?.[1] ?? "0.1.8";

export const SITE_ORIGIN = SITE_URL.replace(/\/+$/, "");

export function websiteJsonLd(): Record<string, unknown> {
  return {
    "@type": "WebSite",
    "@id": `${SITE_ORIGIN}/#website`,
    name: "Ellinify",
    alternateName: SUBTITLE_EL,
    url: `${SITE_ORIGIN}/`,
    inLanguage: "el-GR",
    description: SITE_DESCRIPTION_EL,
    publisher: {
      "@type": "Organization",
      "@id": `${SITE_ORIGIN}/#organization`,
      name: "Ellinify",
      url: `${SITE_ORIGIN}/`,
      sameAs: [GITHUB_URL],
    },
  };
}

export function breadcrumbJsonLd(
  label: string,
  route: string,
): Record<string, unknown> {
  return {
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Αρχική",
        item: `${SITE_ORIGIN}/`,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: label,
        item: `${SITE_ORIGIN}${route.startsWith("/") ? route : `/${route}`}`,
      },
    ],
  };
}
