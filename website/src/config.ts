export const APP_NAME = "Ellinify";
export const SUBTITLE_EL = "Ελληνικές μεταφράσεις για παιχνίδια PC";
export const SITE_DESCRIPTION_EL =
  "Δωρεάν, ανοιχτού κώδικα εφαρμογή για Windows και Linux που εγκαθιστά ελληνικές μεταφράσεις κειμένων σε παιχνίδια PC, με αντίγραφο ασφαλείας και επαναφορά.";

export const DEFAULT_SITE_URL = "https://ellinify.remiservices.uk";
export const LANGUAGES = ["el"] as const;
export const DEFAULT_LANGUAGE = "el" as const;
export const LOCALE = "el_GR";

export const GITHUB_URL = "https://github.com/RemiZlatinis/ellinify";
export const CONTACT_EMAIL = "remizlatinis@gmail.com";
export const RELEASES_URL = `${GITHUB_URL}/releases/latest`;
export const WINDOWS_DOWNLOAD_URL = `${RELEASES_URL}/download/Ellinify_0.1.4_x64-setup.exe`;
export const LINUX_DOWNLOAD_URL = `${RELEASES_URL}/download/Ellinify_0.1.4_amd64.AppImage`;
export const LINUX_DEB_DOWNLOAD_URL = `${RELEASES_URL}/download/Ellinify_0.1.4_amd64.deb`;
export const SHA256SUMS_URL = `${RELEASES_URL}/download/SHA256SUMS.txt`;
export const AUR_PACKAGE_NAME = "ellinify-bin";
export const AUR_PACKAGE_URL = `https://aur.archlinux.org/packages/${AUR_PACKAGE_NAME}`;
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
    downloadWindows: "Λήψη για Windows (x64)",
    downloadLinux: "Λήψη για Linux (AppImage)",
    downloadDeb: "Λήψη για Linux (.deb)",
    downloadAur: "Arch Linux (AUR)",
    downloads: "Όλες οι λήψεις",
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

function withScheme(host: string): string {
  return /^https?:\/\//i.test(host) ? host : `https://${host}`;
}

/**
 * Canonical site URL resolution:
 * 1. explicit ELLINIFY_SITE_URL / SITE_URL
 * 2. Vercel production URL (VERCEL_PROJECT_PRODUCTION_URL when VERCEL_ENV=production)
 * 3. Vercel deployment URL (VERCEL_URL, previews)
 * 4. local placeholder default
 */
export function resolveSiteUrl(env: EnvLike = process.env): string {
  const explicit = env.ELLINIFY_SITE_URL?.trim() || env.SITE_URL?.trim();
  if (explicit) return normalizeSiteUrl(explicit);
  const productionHost = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (productionHost && env.VERCEL_ENV === "production") {
    return normalizeSiteUrl(withScheme(productionHost));
  }
  const deploymentHost = env.VERCEL_URL?.trim();
  if (deploymentHost) return normalizeSiteUrl(withScheme(deploymentHost));
  if (productionHost) return normalizeSiteUrl(withScheme(productionHost));
  return DEFAULT_SITE_URL;
}

export const SITE_URL = resolveSiteUrl();
