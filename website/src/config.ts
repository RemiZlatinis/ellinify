export const APP_NAME = "Ellinify";
export const SUBTITLE_EL = "Ελληνικές μεταφράσεις για παιχνίδια PC";
export const SITE_DESCRIPTION_EL =
  "Δωρεάν, ανοιχτού κώδικα εφαρμογή για Windows και Linux που εγκαθιστά ελληνικές μεταφράσεις κειμένων σε παιχνίδια PC, με αντίγραφο ασφαλείας και επαναφορά.";

export const DEFAULT_SITE_URL = "https://ellinify.example";
export const LANGUAGES = ["el"] as const;
export const DEFAULT_LANGUAGE = "el" as const;
export const LOCALE = "el_GR";

export const GITHUB_URL = "https://github.com/RemiZlatinis/ellinify";
export const RELEASES_URL = `${GITHUB_URL}/releases/latest`;
// TODO(release): point at the real Windows release asset URL once the first release is published.
export const WINDOWS_DOWNLOAD_URL = RELEASES_URL;
export const LINUX_DOWNLOAD_URL = `${RELEASES_URL}/download/Ellinify_0.1.0_amd64.AppImage`;
export const LICENSE_URL = `${GITHUB_URL}/blob/main/LICENSE`;

export const OG_IMAGE_PATH = "/brand/og-image.png";

export interface NavItem {
  readonly href: string;
  readonly label: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "Αρχική" },
  { href: "/games/", label: "Παιχνίδια" },
  { href: "/safety/", label: "Ασφάλεια" },
  { href: "/requests/", label: "Αιτήματα" },
  { href: "/credits/", label: "Ευχαριστίες" },
];

export const SITE_COPY = {
  skipLink: "Μετάβαση στο κύριο περιεχόμενο",
  mainNavLabel: "Κύρια πλοήγηση",
  footerNavLabel: "Πλοήγηση υποσέλιδου",
  menuLabel: "Μενού ιστότοπου",
  menuOpen: "Άνοιγμα μενού",
  menuClose: "Κλείσιμο μενού",
  currentPage: "Τρέχουσα σελίδα",
  externalLink: "Ανοίγει σε νέα καρτέλα",
  footerProductLine: "Ελληνικές μεταφράσεις για παιχνίδια PC. Δωρεάν και ανοιχτού κώδικα.",
  footerDisclaimer:
    "Το Ellinify είναι ανεπίσημο έργο φαν και δεν έχει σχέση με τη Monolith Productions, τη Warner Bros., τη Middle-earth Enterprises ή τη Valve. Τα παιχνίδια και τα αρχεία τους ανήκουν στους δικαιούχους τους.",
  footerPromise: "Κώδικας με άδεια MIT · Καμία τηλεμετρία · Χωρίς λογαριασμό.",
  nav: {
    home: "Αρχική",
    games: "Παιχνίδια",
    safety: "Ασφάλεια",
    requests: "Αιτήματα",
    credits: "Ευχαριστίες",
  },
  footer: {
    github: "GitHub",
    requests: "Αιτήματα",
    credits: "Ευχαριστίες",
    license: "Άδεια MIT",
    downloadWindows: "Λήψη για Windows",
    downloadLinux: "Λήψη για Linux",
  },
} as const;

export function normalizeSiteUrl(raw: string): string {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ELLINIFY_SITE_URL: ${raw}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`ELLINIFY_SITE_URL must use http(s): ${raw}`);
  }
  const pathname = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${pathname}`;
}

type EnvLike = Record<string, string | undefined>;

export function resolveSiteUrl(env: EnvLike = process.env): string {
  const raw = env.ELLINIFY_SITE_URL?.trim();
  return raw ? normalizeSiteUrl(raw) : DEFAULT_SITE_URL;
}

export const SITE_URL = resolveSiteUrl();
