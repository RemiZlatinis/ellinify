import { EXTERNAL_LINKS } from "./site";

export interface CreditItem {
  readonly label: string;
  readonly text: string;
}

export interface LocalizationCredit {
  readonly id: string;
  readonly title: string;
  readonly intro: string;
  readonly items: readonly CreditItem[];
  readonly sourceLabel: string;
  readonly sourceHref: string;
}

export interface SoftwareCredit {
  readonly name: string;
  readonly license: string;
  readonly note: string;
}

export const CREDITS_INTRO = {
  eyebrow: "Αναφορές και άδειες",
  title: "Ευχαριστίες",
  lead: "Το Ellinify δεν θα υπήρχε χωρίς τη δουλειά άλλων. Ευχαριστούμε όσους και όσες έφτιαξαν εργαλεία, γραμματοσειρές και οδηγούς που χρησιμοποιήσαμε.",
} as const;

export const PROJECT_CREDITS = {
  heading: "Το έργο και η άδεια",
  body: "Το Ellinify είναι δωρεάν και ανοιχτού κώδικα. Ο κώδικας της εφαρμογής, του ιστότοπου και των εργαλείων διανέμεται με την άδεια MIT. Η ελληνική μετάφραση είναι ανεπίσημη και φτιαγμένη από φαν για φαν.",
  brand: "Το λογότυπο, το εικονίδιο και η ταυτότητα του Ellinify φτιάχτηκαν για αυτό το έργο. Δεν χρησιμοποιείται εικονογράφηση ή λογότυπο παιχνιδιού.",
  links: [
    { label: "Αποθετήριο στο GitHub", href: EXTERNAL_LINKS.github },
    { label: "Άδεια MIT", href: EXTERNAL_LINKS.license },
    { label: "Άδειες τρίτων", href: EXTERNAL_LINKS.thirdPartyNotices },
  ],
} as const;

export const LOCALIZATION_CREDITS: readonly LocalizationCredit[] = [
  {
    id: "shadow-of-mordor-goty",
    title: "Middle-earth: Shadow of Mordor",
    intro:
      "Ανεπίσημη ελληνική μετάφραση κειμένων από την ομάδα του Ellinify (29 Δεκεμβρίου 2026) για όλες τις εκδόσεις του παιχνιδιού. Δεν περιλαμβάνονται αρχεία του παιχνιδιού.",
    items: [
      {
        label: "Μετάφραση",
        text: "Ελληνική απόδοση και των 27.863 φράσεων του πίνακα κειμένου του παιχνιδιού (32.354 μη κενές καταχωρίσεις). Δύο στυλ: «Πλήρη ελληνικά» και «Μόνο υπότιτλοι & διάλογοι» (20.744 αναγνωριστικά διαλόγων/υποτίτλων στα ελληνικά στο μικτό στυλ). Η αγγλική φωνή μένει ανέγγιχτη.",
      },
      {
        label: "Βάση πίνακα κειμένου",
        text: "Το κορεάτικο fan patch (Team Waldo / MordorPacker, string.xlsx) χρησιμοποιήθηκε μόνο ως βάση ευθυγράμμισης κλειδιών. Δεν διανέμεται κορεατικό κείμενο.",
      },
      {
        label: "Γραμματοσειρές",
        text: "Το font_latin.embb βασίζεται σε γραμματοσειρά του κορεάτικου fan patch (Ubuntu Mono, FrizQuadrataTT, MS PGothic). Προστέθηκαν 69 ελληνικά γράμματα και 3 εβραϊκά γράμματα από τις γραμματοσειρές DejaVu (Bitstream Vera Fonts License· οι αλλαγές στις DejaVu είναι δημόσιος τομέας). Δεν διανέμονται αρχεία TTF των DejaVu.",
      },
      {
        label: "Έρευνα και μορφότυπα",
        text: "MordorFormats (WarpZephyr, MIT), QuickBMS scripts, δημόσια τεκμηρίωση BNDL/SKDB/GFX, οδηγός awgs Foundry για το Shadow of Mordor και δημόσιες σημειώσεις του Thai fan patch. Χρησιμοποιήθηκε μόνο η μέθοδος· δεν διανέμονται αρχεία τους.",
      },
      {
        label: "Εργαλεία",
        text: "Η λογική εγκατάστασης, ελέγχου και επαναφοράς του Ellinify και η προσαρμογή του παλαιότερου fan πακέτου διανέμονται με άδεια MIT.",
      },
    ],
    sourceLabel: "Πλήρεις αναφορές και άδειες στο GitHub",
    sourceHref: EXTERNAL_LINKS.somCredits,
  },
  {
    id: "shadow-of-war",
    title: "Middle-earth: Shadow of War",
    intro:
      "Ανεπίσημη ελληνική μετάφραση κειμένων από την ομάδα του Ellinify (29 Δεκεμβρίου 2026) για όλες τις εκδόσεις του παιχνιδιού. Δεν περιλαμβάνονται αρχεία του παιχνιδιού.",
    items: [
      {
        label: "Μετάφραση",
        text: "Ελληνική απόδοση 68.547 κλειδιών (59.968 μοναδικά μη κενά κείμενα, 68.142 μη κενές πηγές). Δύο στυλ: «Πλήρη ελληνικά» και «Μόνο υπότιτλοι & διάλογοι» (53.080 από τις 68.142 μη κενές καταχωρίσεις στα ελληνικά στο μικτό στυλ). Η αγγλική φωνή μένει ανέγγιχτη.",
      },
      {
        label: "Αγγλική πηγή",
        text: "Δημόσιο δείγμα του επίσημου αγγλικού πίνακα κειμένου από το Shadow-of-War-Modding-Community / ImHex-Patterns (xNightswitch, survivalizeed και συνεισφέροντες). Το αρχείο δεν διανέμεται.",
      },
      {
        label: "Γραμματοσειρές",
        text: "Το font_latin.embb βασίζεται στο βιετναμέζικο fan patch hieutran018/MiddleEarthShadowofWar_VIETHOA (5 γραμματοσειρές: AstoriaRoman, MS PMincho, Anonymous Pro, MS Gothic, Arial Unicode MS). Προστέθηκαν ελληνικά, εβραϊκά και σημεία στίξης από τις γραμματοσειρές DejaVu (Bitstream Vera Fonts License· οι αλλαγές στις DejaVu είναι δημόσιος τομέας). Δεν διανέμονται αρχεία TTF των DejaVu.",
      },
      {
        label: "Έρευνα και μορφότυπα",
        text: "Δημόσια τεκμηρίωση της κοινότητας sow-ce και ImHex-Patterns, οδηγός awgs Foundry, Thai 2025 (NoØnetranslator) και Persian (Poormaz) fan patches ως αναφορές μελέτης, καθώς και Alistair-Afton/sow-knowledge, LordMonstey/sow-workbench και rehan-remade/universal-modder. Χρησιμοποιήθηκε μόνο η τεκμηρίωση· δεν διανέμονται αρχεία τους.",
      },
      {
        label: "Εργαλεία",
        text: "Η λογική εγκατάστασης, ελέγχου και επαναφοράς του Ellinify και τα εργαλεία του παλαιότερου fan πακέτου διανέμονται με άδεια MIT.",
      },
    ],
    sourceLabel: "Πλήρεις αναφορές και άδειες στο GitHub",
    sourceHref: EXTERNAL_LINKS.sowCredits,
  },
];

export const FONT_CREDITS = [
  {
    name: "DejaVu",
    license: "Bitstream Vera Fonts License",
    text: "Για τα ελληνικά και εβραϊκά γράμματα στις γραμματοσειρές της μετάφρασης. Οι αλλαγές στις DejaVu είναι δημόσιος τομέας· δεν διανέμονται αρχεία TTF και κανένα όνομα γραμματοσειράς δεν περιέχει «Bitstream» ή «Vera».",
  },
  {
    name: "Commissioner",
    license: "SIL Open Font License 1.1",
    text: "Γραμματοσειρά διεπαφής της εφαρμογής και του ιστότοπου, με πλήρη υποστήριξη ελληνικών.",
  },
  {
    name: "GFS Didot",
    license: "SIL Open Font License 1.1",
    text: "Γραμματοσειρά τίτλων του ιστότοπου, εμπνευσμένη από την ελληνική τυπογραφία του Didot, με υποστήριξη ελληνικών.",
  },
] as const;

export const SOFTWARE_CREDITS: readonly SoftwareCredit[] = [
  {
    name: "Tauri",
    license: "MIT / Apache-2.0",
    note: "Πλαίσιο της επιτραπέζιας εφαρμογής.",
  },
  {
    name: "React",
    license: "MIT",
    note: "Διεπαφή της εφαρμογής.",
  },
  {
    name: "Lucide",
    license: "ISC",
    note: "Εικονίδια της εφαρμογής.",
  },
  {
    name: "Astro",
    license: "MIT",
    note: "Στατικός ιστότοπος.",
  },
  {
    name: "Rust και βιβλιοθήκες",
    license: "MIT / Apache-2.0 / ISC κ.ά.",
    note: "Μηχανή εγκατάστασης, ελέγχου και επαναφοράς.",
  },
];

export const DISCLAIMER = {
  heading: "Αποποίηση ευθυνών",
  paragraphs: [
    "Το Ellinify είναι ανεπίσημο έργο φαν. Δεν έχει σχέση, χορηγία ή έγκριση από τη Monolith Productions, τη Warner Bros. Interactive Entertainment / Warner Bros. Games, τη Middle-earth Enterprises ή τη Valve. Τα παιχνίδια και όλα τα αρχεία τους ανήκουν στους δικαιούχους τους.",
    "Δεν περιλαμβάνονται αρχεία του παιχνιδιού. Χρειάζεσαι νόμιμο αντίγραφο του παιχνιδιού για να χρησιμοποιήσεις τη μετάφραση. Η ελληνική μετάφραση είναι ανεπίσημη και φτιαγμένη από φαν για φαν.",
  ],
  footer: "Βρήκες λάθος σε μια αναφορά; Άνοιξε θέμα στο GitHub.",
  issuesLabel: "Άνοιξε θέμα στο GitHub",
  issuesHref: EXTERNAL_LINKS.issues,
} as const;
