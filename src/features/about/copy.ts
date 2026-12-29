import { el } from "@/i18n/el";

export const aboutCopy = {
  title: el.nav.about,
  versionLine: (version: string) => `${el.app.versionLabel} ${version}`,
  intro:
    "Το Ellinify εγκαθιστά και επαναφέρει ελληνικές μεταφράσεις για παιχνίδια PC με ασφαλή τρόπο. Είναι δωρεάν και ανοιχτού κώδικα.",
  licenseHeading: el.app.licenseLabel,
  licenseBody: "Ο κώδικας του Ellinify διανέμεται με την άδεια MIT.",
  licenseLink: "Διάβασε την άδεια MIT",
  creditsHeading: "Ευχαριστίες",
  disclaimerHeading: "Αποποίηση ευθυνών",
  thirdPartyHeading: "Άδειες τρίτων",
  thirdPartyIntro:
    "Το Ellinify χρησιμοποιεί λογισμικό και γραμματοσειρές άλλων. Εδώ είναι οι άδειες και οι σημειώσεις τους.",
  fullNoticesSummary: "Πλήρεις σημειώσεις τρίτων",
  sourceCode: el.app.sourceCode,
  licenseTitle: "Bitstream Vera Fonts License (DejaVu fonts)",
} as const;
