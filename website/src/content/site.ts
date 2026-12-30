import { GITHUB_URL, LICENSE_URL } from "../config";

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
