import {
  AUR_PACKAGE_NAME,
  AUR_PACKAGE_URL,
  GITHUB_URL,
  LINUX_DEB_DOWNLOAD_URL,
  LINUX_DOWNLOAD_URL,
  RELEASES_URL,
  SHA256SUMS_URL,
  WINDOWS_DOWNLOAD_URL,
} from "../config";
import type { IconName } from "./site";

export interface DownloadFormatCard {
  readonly id: "windows" | "appimage" | "deb" | "aur";
  readonly icon: IconName;
  readonly title: string;
  readonly tag: string;
  readonly description: string;
  readonly bullets: readonly string[];
  readonly actionLabel: string;
  readonly actionHref: string;
  readonly external?: boolean;
  readonly commands?: readonly string[];
}

export const DOWNLOAD_COPY = {
  platformLabel: "Πλατφόρμα",
  tabs: {
    windows: "Windows",
    linux: "Linux",
  },
  hintWindows: "Εντοπίσαμε Windows — σου δείχνουμε την κατάλληλη λήψη.",
  hintLinux: "Εντοπίσαμε Linux — διάλεξε μορφή λήψης.",
  hintOther: "Το Ellinify είναι διαθέσιμο για Windows και Linux — διάλεξε πλατφόρμα.",
  windows: {
    button: "Λήψη για Windows",
    note: "Windows 10/11 (x64)",
  },
  linux: {
    appImage: {
      button: "Λήψη για Linux",
      label: "AppImage",
    },
    deb: {
      button: "Λήψη .deb",
      label: ".deb",
    },
    aur: {
      button: "AUR: ellinify-bin",
      label: "Arch Linux (AUR)",
      command: "yay -S ellinify-bin",
    },
    note: "AppImage για τις περισσότερες διανομές · .deb για Debian/Ubuntu · AUR για Arch Linux",
  },
  allOptionsLink: "Όλες οι επιλογές λήψης",
  note: "Για Windows 10/11 (x64), Linux AppImage (glibc ≥ 2.39), πακέτο .deb (x86_64) και Arch Linux (AUR).",
  warningStrong: "Νέο έργο — ανυπόγραφο πρόγραμμα εγκατάστασης:",
  warningBody:
    "το Windows SmartScreen μπορεί να δείξει προειδοποίηση. Πάτα «Περισσότερες πληροφορίες» → «Εκτέλεση ούτως ή άλλως». Για απορίες στείλε μήνυμα στο",
} as const;

export const DOWNLOAD_PAGE = {
  eyebrow: "Λήψεις",
  title: "Λήψεις",
  lead: "Κατέβασε το Ellinify σε Windows ή Linux. Διάλεξε πλατφόρμα και μορφή λήψης — δωρεάν, ανοιχτού κώδικα και χωρίς λογαριασμό.",
  pickerEyebrow: "Έξυπνη επιλογή",
  pickerTitle: "Διάλεξε λήψη",
  pickerLead: "Ο επιλογέας αναγνωρίζει το σύστημά σου και δείχνει πρώτα την κατάλληλη επιλογή.",
  formatsEyebrow: "Μορφές",
  formatsTitle: "Ποια μορφή να διαλέξω",
  formatsLead: "Ίδια εφαρμογή σε διαφορετικές συσκευασίες, ανάλογα με το σύστημά σου.",
  formats: [
    {
      id: "windows",
      icon: "windows",
      title: "Windows 10/11 (x64)",
      tag: "Installer",
      description: "Ο installer NSIS εγκαθιστά το Ellinify για τον χρήστη, χωρίς δικαιώματα διαχειριστή.",
      bullets: [
        "Windows 10/11 (64-bit)",
        "Δεν χρειάζεται λογαριασμός",
        "Ανυπόγραφος installer — δες την προειδοποίηση SmartScreen",
      ],
      actionLabel: "Λήψη για Windows",
      actionHref: WINDOWS_DOWNLOAD_URL,
    },
    {
      id: "appimage",
      icon: "linux",
      title: "Linux AppImage",
      tag: "Φορητό",
      description: "Ένα αρχείο για τις περισσότερες διανομές Linux. Το κάνεις εκτελέσιμο και το ανοίγεις.",
      bullets: ["Linux x86_64", "glibc ≥ 2.39", "Δεν χρειάζεται εγκατάσταση"],
      actionLabel: "Λήψη για Linux",
      actionHref: LINUX_DOWNLOAD_URL,
    },
    {
      id: "deb",
      icon: "download",
      title: "Debian / Ubuntu",
      tag: ".deb",
      description: "Πακέτο για Debian, Ubuntu και διανομές που χρησιμοποιούν πακέτα .deb.",
      bullets: ["Linux x86_64", "Εγκατάσταση με το πρόγραμμα διαχείρισης πακέτων σου", "Χρήση βιβλιοθηκών συστήματος"],
      actionLabel: "Λήψη .deb",
      actionHref: LINUX_DEB_DOWNLOAD_URL,
    },
    {
      id: "aur",
      icon: "code",
      title: "Arch Linux (AUR)",
      tag: "AUR",
      description: `Πακέτο ${AUR_PACKAGE_NAME} από το AUR. Εγκαθίσταται με τον βοηθό AUR που χρησιμοποιείς.`,
      bullets: ["Arch Linux x86_64", `Πακέτο ${AUR_PACKAGE_NAME}`, "Χρήση βιβλιοθηκών συστήματος"],
      actionLabel: "Άνοιξε στο AUR",
      actionHref: AUR_PACKAGE_URL,
      external: true,
      commands: [`yay -S ${AUR_PACKAGE_NAME}`, `paru -S ${AUR_PACKAGE_NAME}`],
    },
  ] satisfies readonly DownloadFormatCard[],
  notesEyebrow: "Έλεγχος",
  notesTitle: "Πριν την εγκατάσταση",
  notesLead: "Δύο σύντομα πράγματα να ξέρεις για την ασφάλεια και την επαλήθευση της λήψης.",
  smartScreenHeading: "Windows SmartScreen",
  smartScreenBody:
    "Ο installer των Windows δεν έχει ψηφιακή υπογραφή ακόμα. Πάτα «Περισσότερες πληροφορίες» → «Εκτέλεση ούτως ή άλλως». Σε Windows 11 με ενεργό Smart App Control τα ανυπόγραφα προγράμματα μπορεί να μπλοκαριστούν.",
  checksumHeading: "Έλεγχος με SHA-256",
  checksumBody:
    "Κάθε αρχείο έχει άθροισμα ελέγχου στο SHA256SUMS.txt της έκδοσης. Κατέβασε και τα δύο στον ίδιο φάκελο και τρέξε την εντολή ελέγχου.",
  checksumCommand: "sha256sum -c SHA256SUMS.txt",
  checksumLinkLabel: "SHA256SUMS.txt",
  checksumLinkHref: SHA256SUMS_URL,
  releasesHeading: "Όλες οι εκδόσεις",
  releasesBody: "Δες όλες τις εκδόσεις, τα παλαιότερα αρχεία και τον πηγαίο κώδικα στο GitHub.",
  releasesLinkLabel: "Εκδόσεις στο GitHub",
  releasesLinkHref: RELEASES_URL,
  sourceLinkLabel: "Πηγαίος κώδικας",
  sourceLinkHref: GITHUB_URL,
  contactLabel: "remizlatinis@gmail.com",
  contactHref: "mailto:remizlatinis@gmail.com",
} as const;
