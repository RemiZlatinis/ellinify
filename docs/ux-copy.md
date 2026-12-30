# Ellinify — Greek UX copy deck (A04)

This is the single reference for the app and website voice. Every user-visible string in the app
and website is Greek (el-GR). Shared strings live in `src/i18n/el.ts`; feature-specific screen copy
lives in each feature's `copy.ts` (see **Handoff** at the end).

## 1. Voice and tone rules

- **Language:** Greek only. Monotonic Greek (one accent mark per word, διαλυτικά where needed).
  No English UI words; keep only brand/technical names: `Ellinify`, `Steam`, `Windows`, `Linux`,
  `GOG`, `MB`, `MIT`, `GitHub`, `CRLF`, `LF`, and exact paths/files (`x64/default.archcfg`,
  `el_overlay`, `_ellinify_backup`, `_greek_mod_backup`, `..\el_overlay`).
- **Address the user as «εσύ»**: informal singular imperatives — «Διάλεξε», «Δοκίμασε ξανά»,
  «Άλλαξε φάκελο», «Μην κλείσεις την εφαρμογή». Never «εσείς» / «παρακαλώ» / passive
  bureaucracy.
- **We speak as «εμείς» when explaining what the app does**: «Δεν αγγίξαμε τίποτα», «Κρατάμε
  αντίγραφο ασφαλείας». It sounds calm and accountable, not corporate.
- **Short and plain**: one idea per sentence, max ~15 words. Prefer the everyday Greek word over
  jargon (see glossary).
- **Punctuation:** Greek question mark `;` (e.g. «Τι θα αλλάξει;»), Greek quotes «», Greek
  ellipsis `…` without space before it, Greek semicolon rules. Numbers use Greek formatting
  (thousands `.` — e.g. 27.863).
- **Buttons are verbs**: «Εγκατάσταση», «Επαναφορά», «Έλεγχος», «Δοκιμή ξανά», «Τέλος»,
  «Άλλαξε φάκελο». Never «OK» / «Cancel» / «Submit».
- **Errors**: say what happened, why it matters, and the next concrete step. Never blame the user,
  never hide a refusal. Never promise something the app cannot do.
- **Honest about limits**: the Greek voice stays English; in-game confirmation is verified;
  some folders need administrator rights on Windows. Say so plainly.
- **Safety first**: when refusing, reassure what was not touched — «Δεν αγγίξαμε τίποτα.»,
  «Δεν κάνουμε επαναφορά για να μη χάσεις δεδομένα.»
- **No hype**: no «μαγικό», no exclamation marks, no emoji. Calm, editorial, trustworthy.

### Do / Don't

| Do | Don't |
|---|---|
| «Δεν βρέθηκε ο φάκελος του παιχνιδιού. Διάλεξέ τον μόνος σου.» | «Σφάλμα: game dir not found!» |
| «Δοκιμή ξανά» | «Retry» / «Ξαναπροσπάθησε» |
| «αντίγραφο ασφαλείας» | «backup» |
| «Η αγγλική φωνή μένει αγγλική.» | «Voice stays English» |
| «Θέλεις να συνεχίσεις;» | «Σίγουρα;» |

## 2. Glossary

| Concept | Greek copy term | Notes |
|---|---|---|
| localization / mod | **μετάφραση** | Never «mod» in UI. The item is «η μετάφραση». |
| install | **εγκατάσταση** | Verb «Εγκατάσταση»; action «Εγκατέστησε». |
| reinstall / repair | **επιδιόρθωση** | Status «Χρειάζεται επιδιόρθωση»; button «Επιδιόρθωση». |
| restore | **επαναφορά** | Button «Επαναφορά»; action «Επανέφερε». |
| backup | **αντίγραφο ασφαλείας** | Folder name `_ellinify_backup` stays as-is. |
| game folder | **φάκελος παιχνιδιού** | The root folder containing `x64/default.archcfg`. |
| check | **έλεγχος** | Button «Έλεγχος»; also «Έλεγχος ξανά» for detection refresh. |
| download | **λήψη** | Verb «κατέβασμα» only in running text if needed; prefer «λήψη». |
| catalog | **κατάλογος** | «Αποθηκευμένος κατάλογος» = cached catalog. |
| update | **ενημέρωση** | Status «Ενημέρωση διαθέσιμη». |
| style | **στυλ μετάφρασης** | «Πλήρη ελληνικά» / «Μόνο υπότιτλοι & διάλογοι». |
| overlay | **πρόσθετα αρχεία / φάκελος `el_overlay`** | Never «overlay» in visible copy. |
| payload | **αρχείο της μετάφρασης** | Never «payload». |
| archive mode | **λειτουργία αρχείου** | Advanced fallback; explain in one sentence. |
| legacy install | **παλαιότερη εγκατάσταση** | Folder `_greek_mod_backup` stays as-is. |
| detection | **ανίχνευση** | «Αυτόματη ανίχνευση». |
| candidate | **θέση / φάκελος** | «Βρέθηκαν πολλές θέσεις για το παιχνίδι». |
| source | **πηγή** | Values `Steam` / `Χειροκίνητο`. |
| settings | **ρυθμίσεις** | |
| about / credits | **σχετικά / ευχαριστίες** | |
| notes | **σημειώσεις** | Catalog `notesEl`. |
| changelog | **ιστορικό αλλαγών** | |
| manifest | **αρχείο καταγραφής** | Technical details only; not a main label. |
| checksum / hash | **έλεγχος ακεραιότητας** | Details may show the raw hash. |
| telemetry | **τηλεμετρία** | «Καμία τηλεμετρία.» |
| stale | **παλιός** | «Ο κατάλογος μπορεί να είναι παλιός.» |

## 3. Shared API (`src/i18n/el.ts`)

`el` is a typed, `as const` object:

- `el.app` — name, subtitle, tagline, description, version/license labels, fallback error, loading.
- `el.nav` — app and website navigation.
- `el.common` — shared buttons/actions and generic labels (cancel, close, back, retry, check,
  restore, install, update, repair, manage, folder buttons, refresh, copy, details, version,
  size, source, status, path, notes, changelog, catalog source, last fetch, never, etc.).
- `el.status.install` — pill label per `InstallStatus` value (keys match the union exactly).
- `el.status.detection`, `el.status.check`, `el.status.source`, `el.status.store`,
  `el.status.catalogSource`, `el.status.mode`, `el.status.catalogStale`, `el.status.catalogOffline`.
- `el.phases` — install phase labels (keys match `InstallProgressEvent.phase` exactly).
- `el.a11y` — aria-labels, dialog/section labels, screen-reader status words, website menu labels.
- `el.errors` — `Record<ErrorCode, { title, message, hint }>` for all 28 error codes; also exported
  as `errorCopy`, with `errorCodes` and `ErrorCode`.
- Types: `SharedCopy = typeof el`, `ErrorCode`, `ErrorCopy`.

### Handoff to feature owners (A17, A18, A19, A20, A21, A23–A25)

- Use `el.common.*`, `el.status.*`, `el.phases.*`, `el.a11y.*`, `el.errors.*` directly; do not
  copy them into feature files.
- Put screen-only copy (headings, empty states, dialogs, guidance, website sections) in your
  feature's `copy.ts` / content module, using the exact strings below. If you shorten a string,
  keep the same voice rules and update this doc only if the meaning changes.
- For errors: look up `el.errors[code]`; fall back to `el.errors.INTERNAL_ERROR` for unknown codes.
  Display `hint` under `message`; put `ApiError.detail` in an expandable «Τεχνική λεπτομέρεια»
  block.
- Templates use `{{name}}` placeholders (e.g. `{{date}}`, `{{percent}}`, `{{game}}`).

## 4. Screen copy deck

### 4.1 Library (`/`)

**Header**
- Page title: `Βιβλιοθήκη`
- Subtitle: `Τα παιχνίδια σου, στα ελληνικά.`
- Logo wordmark: `Ellinify`
- Settings icon button: `el.a11y.settingsButton` → `Άνοιγμα ρυθμίσεων`
- About icon button: `el.a11y.aboutButton` → `Άνοιγμα σελίδας Σχετικά`

**Loading skeletons**
- Text: `Φόρτωση βιβλιοθήκης…` (`aria-label="Φόρτωση"` on the skeleton region).

**Empty states**
- Empty catalog heading: `Ο κατάλογος είναι άδειος`
- Empty catalog body: `Δεν υπάρχουν παιχνίδια στον κατάλογο αυτή τη στιγμή. Δοκίμασε ξανά αργότερα.`
- Button: `Δοκιμή ξανά`

**Catalog banner (stale / offline / cached)**
- Cached & fresh: no banner; show source chip `Αποθηκευμένος κατάλογος` when source is `cache`.
- Stale cached banner: `Δείχνουμε τον αποθηκευμένο κατάλογο. Τελευταία ανανέωση: {{date}}.`
- Offline banner: `Χωρίς σύνδεση στο διαδίκτυο. Δείχνουμε τον αποθηκευμένο κατάλογο.`
- Retry button: `Δοκιμή ξανά`
- Remote refresh failed but cache exists: heading `Δεν φορτώθηκε ο νέος κατάλογος`, body
  `Δείχνουμε τον αποθηκευμένο κατάλογο από {{date}}.`, button `Δοκιμή ξανά`.
- Region aria-label: `el.a11y.catalogBanner` → `Ειδοποίηση καταλόγου`

**Updates banner (when any game has `update_available`)**
- Region aria-label: `Ενημερώσεις μεταφράσεων`
- Title: `Διαθέσιμες ενημερώσεις: {{count}}`
- Body: `Υπάρχουν νεότερες εκδόσεις μεταφράσεων για τα παιχνίδια σου. Η ενημέρωση κρατά τα αρχικά αντίγραφα ασφαλείας.`
- Button: `Ενημέρωση όλων` (busy: `Ενημέρωση…`; disabled while busy)
- During batch update: `Ενημέρωση: {{game title}}`, phase + `{{percent}}%`, progress bar aria-label `Πρόοδος ενημέρωσης`.
- All updated: `Ενημερώθηκαν όλα τα παιχνίδια.`
- Partial failure: heading `Οι ενημερώσεις δεν ολοκληρώθηκαν`, list `{{game title}}: {{Greek error message}}`, retry button `Δοκιμή ξανά`.
- Nav badge on «Παιχνίδια» shows the count of games with updates (aria-label `Διαθέσιμες ενημερώσεις: {{count}}`).

**Catalog error state (no usable catalog)**
- Heading: `Δεν φορτώθηκε ο κατάλογος`
- Body: `Δεν μπορέσαμε να κατεβάσουμε τον κατάλογο παιχνιδιών. Έλεγξε τη σύνδεσή σου στο διαδίκτυο και δοκίμασε ξανά.`
- Hint (if `catalog.error.hint` exists, show it instead/also): use `el.errors[code].hint`.
- Button: `Δοκιμή ξανά` (shows `Φόρτωση…` while busy).
- Technical detail (expandable): summary `Τεχνική λεπτομέρεια`, raw `ApiError.detail`.

**Catalog source values** (`el.status.catalogSource`)
- `remote`: `Από το διαδίκτυο`
- `cache`: `Αποθηκευμένος κατάλογος`
- `none`: `Δεν υπάρχει`

**Game card**
- Status pill labels (all `InstallStatus` values, `el.status.install`):
  | Status | Pill label |
  |---|---|
  | `not_installed` | `Δεν έχει εγκατασταθεί` |
  | `installed` | `Εγκατεστημένη` |
  | `update_available` | `Ενημέρωση διαθέσιμη` |
  | `needs_repair` | `Χρειάζεται επιδιόρθωση` |
  | `legacy_installed` | `Παλαιότερη εγκατάσταση` |
  | `backup_damaged` | `Κατεστραμμένο αντίγραφο ασφαλείας` |
  | `interrupted` | `Διακοπή εγκατάστασης` |
  | `foreign_overlay` | `Ξένα αρχεία` |
  | `unsupported` | `Δεν υποστηρίζεται` |
- Platform chips: `Windows`, `Linux`.
- Store chips: `Steam`, `GOG` (`el.status.store`).
- Source label (next to active path): `Πηγή:` + `Steam` or `Χειροκίνητο` (`el.status.source`).
- Active path: monospace, ellipsis; aria-label `el.a11y.sourceBadge` on the source label.
- Card aria-label: `el.a11y.gameCard` (`Κάρτα παιχνιδιού`) plus game title.
- No valid folder:
  - Path line: `Δεν βρέθηκε φάκελος παιχνιδιού`
  - Helper: `Διάλεξε τον φάκελο όπου είναι εγκατεστημένο το παιχνίδι.`
- Invalid folder:
  - Path line: `Ο φάκελος δεν είναι έγκυρος`
  - Helper: `Ο φάκελος δεν μοιάζει με εγκατάσταση του παιχνιδιού.`
- Multiple detections: primary button opens candidate chooser (see below).

**Primary / secondary buttons by state**

| Condition | Primary button | Secondary button |
|---|---|---|
| `not_found` / `invalid` folder | `Επιλογή φακέλου` | `Έλεγχος ξανά` |
| `not_installed` | `Εγκατάσταση` | `Έλεγχος ξανά` |
| `installed` | `Διαχείριση` | `Έλεγχος ξανά` |
| `update_available` | `Ενημέρωση` (one-click direct update with installed style) + `Διαχείριση` | `Έλεγχος ξανά` |
| `needs_repair` | `Επιδιόρθωση` | `Έλεγχος ξανά` |
| `legacy_installed` | `Διαχείριση` | `Έλεγχος ξανά` |
| `backup_damaged` / `interrupted` / `foreign_overlay` | `Διαχείριση` | `Έλεγχος ξανά` |
| `unsupported` | (disabled) `Δεν υποστηρίζεται` | `Έλεγχος ξανά` |

- Secondary button busy: `Έλεγχος φακέλων…`
- Secondary button aria/failure: if refresh fails, inline `Δεν ολοκληρώθηκε ο έλεγχος. Δοκίμασε ξανά.`

**Manual folder flow**
- Picker dialog title: `Διάλεξε τον φάκελο του παιχνιδιού`
- After picking, calls `set_manual_game_dir`. Errors inline via `el.errors`:
  - `GAME_DIR_INVALID` → title `Ο φάκελος δεν είναι έγκυρος`; hint `Διάλεξε τον κύριο φάκελο του παιχνιδιού, αυτόν που περιέχει το x64/default.archcfg.`
  - `GAME_DIR_NOT_WRITABLE` → title `Ο φάκελος δεν δέχεται αλλαγές`; hint `Κλείσε το παιχνίδι, έλεγξε τα δικαιώματα του φακέλου ή άνοιξε το Ellinify ως διαχειριστής στα Windows.`
- Manual override active note: `Χρησιμοποιείται ο φάκελος που διάλεξες εσύ.`
- Reset link/button: `Αυτόματη ανίχνευση`
- After reset: `Ισχύει ξανά η αυτόματη ανίχνευση.`
- Picker cancelled: no message.

**Candidate chooser (multiple detections)**
- Title: `Βρέθηκαν πολλές θέσεις για το παιχνίδι`
- Body: `Διάλεξε ποια εγκατάσταση θέλεις να χρησιμοποιήσουμε.`
- Option line: full path (monospace, wraps) + source `Steam` + validity badge:
  - valid: `Έγκυρη`
  - invalid: `Μη έγκυρη` + `problems` text underneath
- Confirm button: `Χρήση αυτού του φακέλου`
- Cancel: `Ακύρωση`

### 4.2 Game page

**Top**
- Back link: `Πίσω στη βιβλιοθήκη` (aria-label `el.a11y.backToLibrary`, visible text may be `Πίσω`)
- Game title: catalog `titleEl` (fallback `title`)
- Game summary: catalog `summaryEl`

**Install location card**
- Heading: `Φάκελος παιχνιδιού`
- Fields: `Πηγή` → `Steam` / `Χειροκίνητο`; `Διαδρομή` → path (monospace, wrap/ellipsis)
- Not found body: `Δεν βρέθηκε αυτόματα εγκατάσταση του παιχνιδιού. Διάλεξε τον φάκελο μόνος σου.`
- Invalid body: `Ο φάκελος δεν είναι έγκυρος.`
- Validation error hint: `Διάλεξε τον κύριο φάκελο του παιχνιδιού, αυτόν που περιέχει το x64/default.archcfg.`
- Change folder: `Άλλαξε φάκελο` (or `Επιλογή φακέλου` when none yet)
- Open folder: `Άνοιγμα φακέλου`
- Reset to auto: `Αυτόματη ανίχνευση`
- Busy: `Έλεγχος φακέλων…`

**Mod card**
- Card aria-label: `el.a11y.modCard` → `Κάρτα μετάφρασης`
- Name: catalog `nameEl` (e.g. `Ελληνικά (Κείμενο)`)
- Labels:
  - `Έκδοση` → `{{version}}`
  - `Ημερομηνία κυκλοφορίας` → `{{date}}`
  - `Μέγεθος` → `{{size}} MB`
  - `Κατάσταση` → status pill from `el.status.install`
- Summary: catalog `summaryEl`
- Notes heading: `Σημειώσεις` (render `notesEl` items as a list)
- Changelog heading: `Ιστορικό αλλαγών`
  - Entry heading: `Έκδοση {{version}} — {{date}}`
- Installed info (when installed):
  - `Εγκατεστημένη έκδοση` → `{{version}}`
  - `Λειτουργία` → `Κανονική εγκατάσταση` / `Λειτουργία αρχείου`
  - `Στυλ` → installed style name from catalog (e.g. `Πλήρη ελληνικά`)
  - `Εγκαταστάθηκε` → local date/time

**Style chooser** (`mod.styles`, region aria-label `Στυλ μετάφρασης`)
- Fieldset legend: `Στυλ μετάφρασης`
- Intro: `Διάλεξε ποια κείμενα θα είναι στα ελληνικά. Μπορείς να αλλάξεις στυλ όποτε θέλεις χωρίς επαναφορά.`
- Each style shows `nameEl` + `descriptionEl` from catalog; installed style is preselected and marked `Εγκατεστημένο`.
- Selected line: `Επιλεγμένο στυλ: {{name}}`
- Switch button (installed): `Αλλαγή στυλ` / busy `Αλλαγή στυλ…`; disabled when selection equals installed style.
- Hint: `Το επιλεγμένο στυλ θα εφαρμοστεί με την αλλαγή.` or `Το επιλεγμένο στυλ εφαρμόζεται με την επόμενη ενέργεια.`

**Safety panel «Τι θα αλλάξει»**
- Heading: `Τι θα αλλάξει`
- Intro: `Η εγκατάσταση προσθέτει μόνο τη μετάφραση. Δεν αγγίζει τα υπόλοιπα αρχεία του παιχνιδιού.`
- Bullets:
  1. `Προσθέτει τα αρχεία της μετάφρασης στον φάκελο el_overlay μέσα στο παιχνίδι.`
  2. `Προσθέτει μία γραμμή ..\el_overlay στο x64/default.archcfg, στη σωστή θέση για κάθε παιχνίδι.`
  3. `Δημιουργεί φάκελο _ellinify_backup με αντίγραφο ασφαλείας του x64/default.archcfg.`
  4. `Με την Επαναφορά αφαιρούνται όλα αυτά και το παιχνίδι μένει όπως ήταν.`
- Footer notes:
  - `Το παιχνίδι πρέπει να είναι κλειστό πριν την εγκατάσταση.`
  - `Η αγγλική φωνή μένει αγγλική — αλλάζει μόνο το κείμενο.`
  - `Στο Steam, η γλώσσα κειμένου πρέπει να είναι English.`
- Region aria-label: `el.a11y.safetyPanel` → `Τι θα αλλάξει`

**Main CTA by state**

| Status | CTA / content |
|---|---|
| `not_found` / `invalid` | `Επιλογή φακέλου` (disabled install until valid) |
| `not_installed` | Primary `Εγκατάσταση` |
| `update_available` | Primary `Ενημέρωση` (runs install of the new version; backup stays) |
| `needs_repair` | Primary `Επιδιόρθωση` |
| `installed` | `ManageSection` (check + restore); no install CTA needed |
| `legacy_installed` | Legacy banner + button `Επαναφορά παλαιότερης εγκατάστασης` |
| `interrupted` | Interrupted guidance + button `Επαναφορά` |
| `foreign_overlay` | Foreign-overlay guidance + `Έλεγχος ξανά`, `Άνοιγμα φακέλου παιχνιδιού` |
| `backup_damaged` | Damaged-backup guidance + `Άνοιγμα φακέλου αντιγράφου`, `Έλεγχος ξανά` |
| `unsupported` | Disabled `Δεν υποστηρίζεται` + `Αυτό το παιχνίδι δεν υποστηρίζεται σε αυτή την πλατφόρμα.` |

**Legacy banner and restore confirm**
- Banner heading: `Βρέθηκε παλαιότερη εγκατάσταση`
- Banner body: `Το παιχνίδι έχει εγκατεστημένη την παλιά έκδοση της μετάφρασης (φάκελος _greek_mod_backup). Μπορούμε να την επαναφέρουμε με ασφάλεια πριν εγκαταστήσουμε τη νέα.`
- Button: `Επαναφορά παλαιότερης εγκατάστασης`
- Confirm dialog:
  - Title: `Επαναφορά παλαιότερης εγκατάστασης;`
  - Body: `Θα αφαιρεθούν τα αρχεία της παλιάς μετάφρασης και θα επιστρέψει το x64/default.archcfg στην αρχική του μορφή. Το παιχνίδι θα μείνει χωρίς μετάφραση μέχρι να εγκαταστήσεις τη νέα.`
  - Confirm: `Επαναφορά`
  - Cancel: `Ακύρωση`
- Busy: `Γίνεται επαναφορά…`

**Foreign overlay guidance**
- Heading: `Υπάρχουν άλλα αρχεία στον φάκελο el_overlay`
- Body: `Ο φάκελος el_overlay περιέχει αρχεία που δεν ανήκουν σε αυτή τη μετάφραση. Δεν αγγίξαμε τίποτα.`
- Steps: `Άνοιξε τον φάκελο του παιχνιδιού, κοίτα μέσα στο el_overlay και μετακίνησε ή διάγραψε ό,τι δεν αναγνωρίζεις. Μετά πάτα «Έλεγχος ξανά».`
- Buttons: `Άνοιγμα φακέλου παιχνιδιού`, `Έλεγχος ξανά`

**Damaged backup guidance**
- Heading: `Το αντίγραφο ασφαλείας είναι κατεστραμμένο`
- Body: `Τα αρχεία στο _ellinify_backup δεν περνούν τον έλεγχο. Δεν κάνουμε επαναφορά για να μη χάσεις δεδομένα.`
- Steps: `Δοκίμασε επαλήθευση αρχείων στο Steam. Αν το πρόβλημα μείνει, κράτα τον φάκελο _ellinify_backup και ζήτα βοήθεια — μη τον διαγράψεις.`
- Buttons: `Άνοιγμα φακέλου αντιγράφου`, `Έλεγχος ξανά`

**Interrupted guidance**
- Heading: `Η εγκατάσταση διακόπηκε`
- Body: `Η προηγούμενη εγκατάσταση δεν ολοκληρώθηκε. Μπορούμε να καθαρίσουμε ό,τι έμεινε πριν δοκιμάσεις ξανά.`
- Button: `Επαναφορά`
- Confirm dialog:
  - Title: `Καθαρισμός ημιτελούς εγκατάστασης;`
  - Body: `Θα αφαιρεθούν όσα αρχεία πρόλαβαν να γραφτούν και θα επιστρέψει το x64/default.archcfg στην αρχική του μορφή, όσο είναι ασφαλές.`
  - Confirm: `Επαναφορά`
  - Cancel: `Ακύρωση`

**Advanced: archive mode** (only when `supportsArchiveMode`)
- `<details>` summary: `Για προχωρημένους: λειτουργία αρχείου`
- Warning: `Η λειτουργία αρχείου τροποποιεί απευθείας τα αρχεία .arch05 του παιχνιδιού αντί να προσθέσει φάκελο el_overlay. Χρησιμοποίησέ την μόνο αν η κανονική εγκατάσταση δεν δουλέψει. Θα κρατηθεί αντίγραφο ασφαλείας και η Επαναφορά θα επαναφέρει τα αρχεία όπως ήταν.`
- Mode labels (`el.status.mode`):
  - overlay: `Κανονική εγκατάσταση`
  - archive: `Λειτουργία αρχείου`
- Button: `Εγκατάσταση σε λειτουργία αρχείου`
- Confirm dialog:
  - Title: `Εγκατάσταση σε λειτουργία αρχείου;`
  - Body: `Θα τροποποιηθούν αρχεία .arch05 του παιχνιδιού. Θα κρατηθεί αντίγραφο ασφαλείας και η Επαναφορά θα τα επιστρέψει όπως ήταν.`
  - Confirm: `Εγκατάσταση`
  - Cancel: `Ακύρωση`
- Not available error (`ARCHIVE_MODE_UNAVAILABLE`): use `el.errors.ARCHIVE_MODE_UNAVAILABLE`.

### 4.3 Install flow (modal / overlay)

**Modal chrome**
- Progress modal title: `Εγκατάσταση μετάφρασης`
- Archive progress modal title: `Εγκατάσταση σε λειτουργία αρχείου`
- Success title: `Η μετάφραση εγκαταστάθηκε`
- Error title: `Η εγκατάσταση δεν ολοκληρώθηκε`
- Modal is not dismissible while installing (no cancel in v1). No close button during progress.
- Progress bar aria-label: `el.a11y.progress` → `Πρόοδος εγκατάστασης`
- Percent aria-label: `el.a11y.progressPercent` → `Ποσοστό προόδου`
- Phase list aria-label: `el.a11y.phaseList` → `Φάσεις εγκατάστασης`

**Phase labels** (`el.phases`)
| Phase | Label |
|---|---|
| `preparing` | `Προετοιμασία` |
| `downloading` | `Λήψη` |
| `verifying` | `Έλεγχος` |
| `extracting` | `Εξαγωγή` |
| `installing` | `Εγκατάσταση` |
| `finalizing` | `Τελικός έλεγχος` |
| `done` | `Ολοκλήρωση` |
| `failed` | `Αποτυχία` |

**Selected style**
- Progress view line: `Επιλεγμένο στυλ: {{name}}`
- Success view line: `Εγκατεστημένο στυλ: {{name}}`

**Progress messages per phase** (fallback text if `messageEl` is empty)
| Phase | Message |
|---|---|
| `preparing` | `Ελέγχουμε τα αρχεία του παιχνιδιού…` |
| `downloading` | `Κατεβάζουμε τη μετάφραση…` |
| `verifying` | `Ελέγχουμε την ακεραιότητα του αρχείου…` |
| `extracting` | `Εξάγουμε τα αρχεία…` |
| `installing` | `Εγκαθιστούμε τη μετάφραση…` |
| `finalizing` | `Γίνεται ο τελικός έλεγχος…` |
| `done` | `Ολοκληρώθηκε.` |
| `failed` | `Η εγκατάσταση σταμάτησε.` |

**Counters**
- Bytes: `{{done}} / {{total}} MB`; when total is unknown: `{{done}} MB`
- Percent: `{{percent}}%`
- Download progress aria-label: `el.a11y.downloadProgress` → `Πρόοδος λήψης`

**Don't-close note**
- `Μην κλείσεις την εφαρμογή όσο γίνεται η εγκατάσταση.`

**Success view**
- Title: `Η μετάφραση εγκαταστάθηκε`
- Body: `Η ελληνική μετάφραση είναι έτοιμη. Άνοιξε το παιχνίδι — στο Steam διάλεξε Ιδιότητες → Γλώσσα → English.`
- Check summary heading: `Έλεγχος εγκατάστασης`
- Check summary all ok: `Όλοι οι έλεγχοι πέρασαν.`
- Check summary with issues: `Ο έλεγχος βρήκε θέματα που χρειάζονται προσοχή.` (then show the check item list)
- Mobile/long path note: `Μπορείς να δεις τα αρχεία από τη Διαχείριση.`
- Button: `Τέλος`
- Note: `Η αγγλική φωνή παραμένει αγγλική.`

**Error view**
- Title: `Η εγκατάσταση δεν ολοκληρώθηκε`
- Body: error `title` first (bold), then `message` and `hint` from `el.errors[code]`. If the API
  sends a Greek `ApiError.message`, show it as the message; never show raw English.
- Details toggle: `Τεχνική λεπτομέρεια` (`aria-expanded`), raw `detail` monospace.
- Buttons: `Δοκιμή ξανά`, `Άλλαξε φάκελο`, `Κλείσιμο`; on Windows + `GAME_DIR_NOT_WRITABLE`
  also `Άνοιξε ως διαχειριστής` (loading label `Άνοιγμα ως διαχειριστής…`) with note
  `Η εφαρμογή θα κλείσει και θα ξανανοίξει με δικαιώματα διαχειριστή, ώστε να μπορεί να γράψει στον φάκελο του παιχνιδιού.`
- Retry hint (when `retryable` is false): `Αν ξαναδοκιμάσεις χωρίς αλλαγή, πιθανότατα θα ξανασυμβεί. Δοκίμασε πρώτα «Άλλαξε φάκελο».`
- Archive-mode error: same view, title `Η εγκατάσταση δεν ολοκληρώθηκε`.

### 4.4 Manage / restore (`ManageSection`)

**Section**
- Heading: `Διαχείριση`
- Installed summary labels:
  - `Κατάσταση` → status pill (`el.status.install`)
  - `Έκδοση` → `{{version}}`
  - `Εγκαταστάθηκε` → `{{datetime}}`
  - `Λειτουργία` → `Κανονική εγκατάσταση` / `Λειτουργία αρχείου`
  - `Στυλ` → installed style name from catalog (fallback `—`)
- Buttons: `Έλεγχος`, `Επαναφορά`
- Busy: `Έλεγχος…`, `Επαναφορά…`

**Check report**
- Heading: `Έλεγχος εγκατάστασης`
- Region aria-label: `el.a11y.checkReport` → `Αποτελέσματα ελέγχου`
- Summary, all ok: `Όλα εντάξει.`
- Summary, warnings only: `Βρέθηκαν θέματα που θέλουν προσοχή.`
- Summary, any fail: `Ο έλεγχος βρήκε πρόβλημα.`
- Status labels (`el.status.check`): `ok` → `Εντάξει`, `warn` → `Προσοχή`, `fail` → `Αποτυχία`,
  `info` → `Πληροφορία`. Icon aria-labels: `el.a11y.statusOk/Warn/Fail/Info`.
- Check item labels (fallback when `labelEl` is empty; backend returns Greek `labelEl`):

| Item id | Label | Suggested ok | Suggested warn / fail |
|---|---|---|---|
| `manifest` | `Αρχείο καταγραφής` | `Το αρχείο καταγραφής είναι έγκυρο.` | `Το αρχείο καταγραφής λείπει ή δεν είναι έγκυρο.` |
| `backup` | `Αντίγραφο ασφαλείας` | `Το αντίγραφο ασφαλείας είναι πλήρες.` | `Το αντίγραφο ασφαλείας λείπει ή είναι κατεστραμμένο.` |
| `overlay_files` | `Αρχεία μετάφρασης` | `Όλα τα αρχεία της μετάφρασης είναι στη θέση τους.` | `Λείπει ή άλλαξε αρχείο της μετάφρασης.` |
| `overlay_foreign` | `Ξένα αρχεία` | `Δεν υπάρχουν ξένα αρχεία στον φάκελο el_overlay.` | `Υπάρχουν αρχεία στο el_overlay που δεν ανήκουν στη μετάφραση.` |
| `archcfg_line` | `Γραμμή ..\el_overlay` | `Η γραμμή ..\el_overlay είναι στη σωστή θέση.` | `Η γραμμή ..\el_overlay λείπει ή υπάρχει πάνω από μία φορά.` |
| `archcfg_crlf` | `Αλλαγές γραμμής (CRLF)` | `Το default.archcfg διατηρεί CRLF.` | `Το default.archcfg έχει γραμμές με LF.` |
| `archcfg_original_match` | `Αρχικό αρχείο ρυθμίσεων` | `Το αρχικό default.archcfg ταιριάζει με το αντίγραφο.` | `Το αρχικό default.archcfg δεν ταιριάζει με το αντίγραφο.` |
| `config_matches_manifest` | `Τρέχον αρχείο ρυθμίσεων` | `Το default.archcfg ταιριάζει με την εγκατάσταση.` | `Το default.archcfg άλλαξε μετά την εγκατάσταση.` |
| `style` | `Στυλ μετάφρασης` | `Το στυλ μετάφρασης είναι το σωστό.` | `Το εγκατεστημένο στυλ μετάφρασης δεν είναι το ζητούμενο.` |

- Item row shows `labelEl || label`, status icon, and `detailEl` under the label.

**Restore dialog**
- Title: `Επαναφορά αρχικών αρχείων;`
- Body (paragraph 1): `Θα αφαιρεθούν τα αρχεία της μετάφρασης και θα επιστρέψει το x64/default.archcfg στην αρχική του μορφή. Μετά, ο φάκελος _ellinify_backup θα διαγραφεί.`
- Body (paragraph 2): `Αν έχεις αλλάξει μόνος σου το default.archcfg μετά την εγκατάσταση, θα αφαιρέσουμε μόνο τη γραμμή της μετάφρασης, θα κρατήσουμε τις δικές σου αλλαγές και θα κρατήσουμε και το αντίγραφο ασφαλείας.`
- Confirm: `Επαναφορά`
- Cancel: `Ακύρωση`
- Busy: `Γίνεται επαναφορά…`
- Dialog aria-label: `el.a11y.dialog`; close icon `el.a11y.closeDialog`.

**Restore outcomes**
- Fully restored:
  - Heading: `Η επαναφορά ολοκληρώθηκε`
  - Body: `Το παιχνίδι είναι ξανά όπως πριν. Το αντίγραφο ασφαλείας διαγράφηκε.`
- Restored but modified overlay files kept (`keptFiles` non-empty; do not claim «όπως πριν»):
  - Heading: `Η επαναφορά ολοκληρώθηκε, αλλά έμειναν αρχεία`
  - Body: `Το αντίγραφο ασφαλείας διαγράφηκε, αλλά αυτά τα αρχεία της μετάφρασης είχαν αλλάξει και δεν τα σβήσαμε:`
  - List label: `Αρχεία που κρατήθηκαν:` followed by the file paths from `keptFiles`
  - Note: `Το παιχνίδι δεν επανήλθε πλήρως. Έλεγξέ τα ή ξανακάνε Επαναφορά όταν είσαι έτοιμος.`
  - Backend `messageEl` uses the same honest wording and names the kept files.
- Partial restore:
  - Heading: `Έγινε μερική επαναφορά`
  - Body: `Αφαιρέσαμε τη γραμμή της μετάφρασης και αφήσαμε τις δικές σου αλλαγές στο default.archcfg. Αν κάποιο αρχείο της μετάφρασης είχε αλλάξει, έμεινε στη θέση του. Το αντίγραφο ασφαλείας _ellinify_backup κρατήθηκε — μη το διαγράψεις ακόμα.`
  - Extra note: `Έλεγξε το αρχείο που άλλαξες και, αν θέλεις, ξανακάνε Επαναφορά όταν είσαι έτοιμος.` (Only offer when applicable; do not auto-delete.)
- Nothing to restore:
  - Heading: `Δεν υπάρχει κάτι να επανέλθει`
  - Body: `Δεν βρέθηκε εγκατάσταση της μετάφρασης ούτε αντίγραφο ασφαλείας.`
- Restore errors: inline `el.errors[code]` title/message/hint; detail expandable under `Τεχνική λεπτομέρεια`. Common cases: `BACKUP_DAMAGED` (refuse + keep backup), `RESTORE_REFUSED`, `RESTORE_FAILED`, `NOT_INSTALLED`, `IO_ERROR`.

### 4.5 Settings

- Page title: `Ρυθμίσεις`
- Subtitle: `Ρύθμισε φακέλους, κατάλογο και αρχεία της εφαρμογής.`

**Game folders section**
- Heading: `Φάκελοι παιχνιδιών`
- Intro: `Αν το παιχνίδι δεν βρέθηκε αυτόματα, διάλεξε εσύ τον φάκελό του. Η επιλογή ισχύει μόνο για αυτό το παιχνίδι και μπορείς να την καθαρίσεις όποτε θέλεις.`
- Per game:
  - Game title (catalog `titleEl`)
  - Current path or `Δεν έχει οριστεί φάκελος`
  - Source: `Πηγή: Steam` / `Πηγή: Χειροκίνητο`
  - Choose button: `Επιλογή φακέλου` (or `Άλλαξε φάκελο` when set)
  - Clear override button: `Καθαρισμός επιλογής` (shown only when `manualPath` is set)
  - Clear feedback: `Η χειροκίνητη επιλογή αφαιρέθηκε. Ισχύει ξανά η αυτόματη ανίχνευση.`
  - Inline errors: `el.errors[code]` (e.g. `GAME_DIR_INVALID`).
- Open game folder (optional inline): `Άνοιγμα φακέλου παιχνιδιού`

**Catalog section**
- Heading: `Κατάλογος`
- URL label: `Διεύθυνση καταλόγου`
- Source label: `Πηγή καταλόγου` → `Από το διαδίκτυο` / `Αποθηκευμένος κατάλογος` / `Δεν υπάρχει`
- Last fetch label: `Τελευταία ανανέωση` → `{{datetime}}` or `Ποτέ`
- Stale note: `Ο κατάλογος μπορεί να είναι παλιός.`
- Refresh button: `Ανανέωση καταλόγου` → busy `Ανανέωση…`
- Success feedback: `Ο κατάλογος ανανεώθηκε.`
- Error feedback: `Δεν φορτώθηκε ο κατάλογος` + `el.errors[code].message` + `el.errors[code].hint` (inline, with `Δοκιμή ξανά` for retryable).

**App folders section**
- Heading: `Φάκελοι εφαρμογής`
- Intro: `Εδώ κρατάμε τις ρυθμίσεις και τα αρχεία καταγραφής της εφαρμογής. Δεν αποθηκεύουμε τίποτα άλλο.`
- Buttons: `Άνοιγμα φακέλου ρυθμίσεων`, `Άνοιγμα φακέλου καταγραφών`
- Open error: inline `el.errors.OPEN_PATH_FAILED`.

**App info**
- Label: `Έκδοση εφαρμογής` → `{{version}}`
- No-telemetry note: `Καμία τηλεμετρία. Καμία συλλογή δεδομένων. Η εφαρμογή μιλά στο διαδίκτυο μόνο για τον κατάλογο και τα αρχεία της μετάφρασης.`
- Link: `Σχετικά με το Ellinify`

### 4.6 About / credits

- Page title: `Σχετικά`
- App name: `Ellinify`
- Subtitle: `Ελληνικές μεταφράσεις για παιχνίδια PC`
- Version: `Έκδοση {{version}}`
- Intro: `Το Ellinify εγκαθιστά και επαναφέρει ελληνικές μεταφράσεις για παιχνίδια PC με ασφαλή τρόπο. Είναι δωρεάν και ανοιχτού κώδικα.`

**License**
- Heading: `Άδεια`
- Body: `Ο κώδικας του Ellinify διανέμεται με την άδεια MIT.`
- Link: `Διάβασε την άδεια MIT`

**Credits**
- Heading: `Ευχαριστίες`
- Items:
  - `Ελληνική μετάφραση: οι μεταφραστές του Ellinify. Η μετάφραση είναι ανεπίσημη και φτιαγμένη από φαν για φαν.`
  - `Γραμματοσειρές: ελληνικά γράμματα από τις γραμματοσειρές DejaVu (Bitstream Vera Fonts License). Οι αλλαγές στις DejaVu είναι δημόσιος τομέας.`
  - `Shadow of Mordor — βάση πίνακα κειμένου και γραμματοσειράς: το κορεάτικο fan patch (Team Waldo / MordorPacker). Χρησιμοποιήθηκε μόνο ως βάση ευθυγράμμισης· δεν διανέμεται κορεατικό κείμενο.`
  - `Shadow of War — βάση γραμματοσειράς: το βιετναμέζικο fan patch (hieutran018/MiddleEarthShadowofWar_VIETHOA). Δημόσιος αγγλικός πίνακας κειμένου: Shadow-of-War-Modding-Community / ImHex-Patterns. Αναφορές μελέτης: Thai 2025 (NoØnetranslator), Persian (Poormaz), οδηγοί awgs Foundry.`
  - `Μορφότυπα αρχείων: MordorFormats (WarpZephyr) και έρευνα της κοινότητας Sow-CE / ImHex-Patterns.`
  - `Γραμματοσειρές: Commissioner (SIL Open Font License 1.1) και GFS Didot (SIL Open Font License 1.1).`
  - `Εργαλεία: Tauri, React, Lucide, Rust και οι βιβλιοθήκες τους, με τις άδειές τους ανοιχτού κώδικα.`

**Disclaimer**
- Heading: `Αποποίηση ευθυνών`
- Body: `Το Ellinify είναι ανεπίσημο έργο φαν. Δεν έχει σχέση, χορηγία ή έγκριση από τη Monolith Productions, τη Warner Bros. Interactive Entertainment / Warner Bros. Games, τη Middle-earth Enterprises ή τη Valve. Τα παιχνίδια και όλα τα αρχεία τους ανήκουν στους δικαιούχους τους.`
- Body 2: `Δεν περιλαμβάνονται αρχεία του παιχνιδιού. Χρειάζεσαι νόμιμο αντίγραφο του παιχνιδιού για να χρησιμοποιήσεις τη μετάφραση.`

**Third-party notices**
- Heading: `Άδειες τρίτων`
- Intro: `Το Ellinify χρησιμοποιεί λογισμικό και γραμματοσειρές άλλων. Εδώ είναι οι άδειες και οι σημειώσεις τους.`
- Lines:
  - `Commissioner — SIL Open Font License 1.1
  - `GFS Didot — SIL Open Font License 1.1``
  - `DejaVu / Bitstream Vera — Bitstream Vera Fonts License`
  - `Tauri, React, Lucide, Rust και οι βιβλιοθήκες τους — άδειες ανοιχτού κώδικα (MIT, Apache-2.0, ISC κ.ά.)`
  - `Πλήρη κείμενα αδειών: βλ. αρχεία LICENSE και THIRD_PARTY_NOTICES του αποθετηρίου.`

### 4.7 Errors (all `ErrorCode` values)

The same table is in `el.errors` (`title` / `message` / `hint`). UI shows `title`, `message`,
`hint`; `ApiError.detail` goes under «Τεχνική λεπτομέρεια».

| Code | Title | Message | Hint |
|---|---|---|---|
| `CATALOG_FETCH_FAILED` | Δεν φορτώθηκε ο κατάλογος | Δεν μπορέσαμε να κατεβάσουμε τον κατάλογο παιχνιδιών. | Έλεγξε τη σύνδεσή σου στο διαδίκτυο και δοκίμασε ξανά. Αν υπάρχει αποθηκευμένος κατάλογος, η εφαρμογή δουλεύει και χωρίς σύνδεση. |
| `CATALOG_INVALID` | Ο κατάλογος δεν είναι έγκυρος | Τα δεδομένα του καταλόγου δεν έχουν τη σωστή μορφή ή λείπουν πεδία. | Δοκίμασε ξανά αργότερα ή έλεγξε τη διεύθυνση του καταλόγου στις Ρυθμίσεις. |
| `CATALOG_UNSUPPORTED_VERSION` | Μη υποστηριζόμενη έκδοση καταλόγου | Αυτή η έκδοση του Ellinify δεν μπορεί να διαβάσει τον κατάλογο. | Εγκατέστησε την τελευταία έκδοση της εφαρμογής και δοκίμασε ξανά. |
| `GAME_UNKNOWN` | Άγνωστο παιχνίδι | Το παιχνίδι δεν υπάρχει στον κατάλογο. | Ανανέωσε τον κατάλογο και δοκίμασε ξανά. |
| `GAME_DIR_INVALID` | Ο φάκελος δεν είναι έγκυρος | Ο φάκελος που διάλεξες δεν μοιάζει με εγκατάσταση του παιχνιδιού. | Διάλεξε τον κύριο φάκελο του παιχνιδιού, αυτόν που περιέχει το x64/default.archcfg. |
| `GAME_DIR_NOT_WRITABLE` | Ο φάκελος δεν δέχεται αλλαγές | Δεν μπορούμε να γράψουμε στον φάκελο του παιχνιδιού. | Κλείσε το παιχνίδι, έλεγξε τα δικαιώματα του φακέλου ή άνοιξε το Ellinify ως διαχειριστής στα Windows. |
| `CONFIG_ARCHCFG_MISSING` | Λείπει το αρχείο ρυθμίσεων | Δεν βρέθηκε το x64/default.archcfg μέσα στον φάκελο του παιχνιδιού. | Έλεγξε ότι διάλεξες τον σωστό φάκελο. Αν λείπει το αρχείο, κάνε επαλήθευση αρχείων στο Steam. |
| `CONFIG_INVALID_CRLF` | Λάθος μορφή αλλαγών γραμμής | Το x64/default.archcfg έχει γραμμές με αλλαγή γραμμής LF αντί για CRLF. | Το παιχνίδι περιμένει CRLF. Κάνε επαλήθευση αρχείων στο Steam για να επιστρέψει το αρχείο στην αρχική του μορφή. |
| `PAYLOAD_DOWNLOAD_FAILED` | Απέτυχε η λήψη | Δεν ολοκληρώθηκε η λήψη του αρχείου της μετάφρασης. | Έλεγξε τη σύνδεσή σου στο διαδίκτυο και δοκίμασε ξανά. |
| `PAYLOAD_HASH_MISMATCH` | Το αρχείο δεν ταιριάζει | Το αρχείο που κατέβηκε δεν περνά τον έλεγχο ακεραιότητας. | Δοκίμασε ξανά τη λήψη. Αν το πρόβλημα συνεχιστεί, ενημέρωσε τον δημιουργό. |
| `PAYLOAD_EXTRACT_FAILED` | Απέτυχε η εξαγωγή | Δεν μπορέσαμε να ανοίξουμε το αρχείο της μετάφρασης. | Δοκίμασε ξανά την εγκατάσταση. |
| `PAYLOAD_UNSAFE_PATH` | Μη ασφαλές αρχείο μετάφρασης | Το αρχείο της μετάφρασης περιέχει μονοπάτι που δεν επιτρέπεται. | Η εγκατάσταση σταμάτησε για ασφάλεια. Μη συνεχίσεις με αυτό το αρχείο. |
| `OVERLAY_FOREIGN_FILES` | Υπάρχουν άλλα αρχεία στον φάκελο el_overlay | Ο φάκελος el_overlay περιέχει αρχεία που δεν ανήκουν σε αυτή τη μετάφραση. | Άνοιξε τον φάκελο του παιχνιδιού, μετακίνησε ή διάγραψε ό,τι δεν αναγνωρίζεις από το el_overlay και δοκίμασε ξανά. Δεν αγγίξαμε τίποτα. |
| `LEGACY_INSTALL_PRESENT` | Βρέθηκε παλαιότερη εγκατάσταση | Το παιχνίδι έχει ήδη την παλιά έκδοση της μετάφρασης (φάκελος _greek_mod_backup). | Κάνε πρώτα Επαναφορά της παλαιότερης εγκατάστασης και μετά εγκατέστησε ξανά τη μετάφραση. |
| `BACKUP_EXISTS` | Υπάρχει ήδη αντίγραφο ασφαλείας | Βρέθηκε φάκελος _ellinify_backup που δεν μπορούμε να αντικαταστήσουμε με ασφάλεια. | Κάνε Επαναφορά πρώτα ή μετακίνησε τον φάκελο _ellinify_backup και δοκίμασε ξανά. |
| `BACKUP_DAMAGED` | Το αντίγραφο ασφαλείας είναι κατεστραμμένο | Τα αρχεία του αντιγράφου ασφαλείας δεν περνούν τον έλεγχο. | Δεν κάνουμε επαναφορά για να μη χάσεις δεδομένα. Κάνε επαλήθευση αρχείων στο Steam και κράτα τον φάκελο _ellinify_backup για βοήθεια. |
| `BACKUP_MISSING` | Λείπει το αντίγραφο ασφαλείας | Δεν βρέθηκε αντίγραφο ασφαλείας για την εγκατάσταση. | Κάνε επαλήθευση αρχείων στο Steam και εγκατέστησε ξανά τη μετάφραση. |
| `INSTALL_INTERRUPTED` | Η εγκατάσταση διακόπηκε | Η προηγούμενη εγκατάσταση δεν ολοκληρώθηκε. | Πάτα Επαναφορά για να καθαρίσουμε ό,τι έμεινε και μετά δοκίμασε ξανά. |
| `INSTALL_FAILED` | Η εγκατάσταση απέτυχε | Κάτι πήγε στραβά και οι αλλαγές δεν ολοκληρώθηκαν. | Δοκίμασε ξανά. Αν το πρόβλημα συνεχιστεί, δες την τεχνική λεπτομέρεια ή τα αρχεία καταγραφής. |
| `RESTORE_REFUSED` | Η επαναφορά δεν επιτρέπεται | Η επαναφορά σταμάτησε επειδή κάτι δεν πληροί τους όρους ασφάλειας. | Διάβασε την τεχνική λεπτομέρεια και μη διαγράψεις τον φάκελο _ellinify_backup. |
| `RESTORE_FAILED` | Η επαναφορά απέτυχε | Δεν μπορέσαμε να επαναφέρουμε τα αρχικά αρχεία. | Κάνε ξανά Έλεγχο. Αν χρειάζεται, κάνε επαλήθευση αρχείων στο Steam. |
| `NOT_INSTALLED` | Δεν υπάρχει εγκατάσταση | Δεν βρέθηκε εγκατεστημένη μετάφραση για αυτό το παιχνίδι. | Εγκατέστησε πρώτα τη μετάφραση. |
| `UNSUPPORTED_PLATFORM` | Μη υποστηριζόμενη πλατφόρμα | Αυτό το παιχνίδι δεν υποστηρίζεται στο λειτουργικό σου σύστημα. | Δες τη σελίδα του παιχνιδιού για τις διαθέσιμες πλατφόρμες. |
| `ARCHIVE_MODE_UNAVAILABLE` | Η λειτουργία αρχείου δεν διατίθεται | Αυτό το παιχνίδι δεν υποστηρίζει τη λειτουργία αρχείου ή λείπει το απαραίτητο αρχείο μετάφρασης. | Χρησιμοποίησε την κανονική εγκατάσταση. |
| `OPEN_PATH_FAILED` | Δεν άνοιξε ο φάκελος | Δεν μπορέσαμε να ανοίξουμε τον φάκελο στον διαχειριστή αρχείων. | Έλεγξε ότι ο φάκελος υπάρχει και δοκίμασε ξανά. |
| `IO_ERROR` | Σφάλμα αρχείου | Παρουσιάστηκε σφάλμα κατά την ανάγνωση ή την εγγραφή αρχείου. | Έλεγξε τα δικαιώματα και τον ελεύθερο χώρο στον δίσκο και δοκίμασε ξανά. |
| `INTERNAL_ERROR` | Απρόσμενο σφάλμα | Κάτι δεν πήγε όπως έπρεπε μέσα στην εφαρμογή. | Δοκίμασε ξανά. Αν το πρόβλημα συνεχιστεί, άνοιξε τα αρχεία καταγραφής από τις Ρυθμίσεις. |

## 5. Website copy deck

All website copy is Greek. Page `<title>` / meta description should reuse the headline and
subheadline.

### 5.1 Shared website nav / footer

- Nav: `Αρχική`, `Παιχνίδια`, `Ασφάλεια`, `Αιτήματα`, `Ευχαριστίες`
- Nav aria-label: `el.a11y.mainNav` → `Κύρια πλοήγηση`
- Menu buttons: `el.a11y.websiteMenuOpen` / `el.a11y.websiteMenuClose`
- Skip link: `Μετάβαση στο κύριο περιεχόμενο`
- Footer lines:
  - `Ελληνικές μεταφράσεις για παιχνίδια PC. Δωρεάν και ανοιχτού κώδικα.`
  - `Το Ellinify είναι ανεπίσημο έργο φαν και δεν έχει σχέση με τη Monolith Productions, τη Warner Bros., τη Middle-earth Enterprises ή τη Valve. Τα παιχνίδια και τα αρχεία τους ανήκουν στους δικαιούχους τους.`
  - `Κώδικας με άδεια MIT · Καμία τηλεμετρία · Χωρίς λογαριασμό.`
- Footer nav aria-label: `Πλοήγηση υποσέλιδου`

### 5.2 Home page (`/`)

**Hero**
- Headline (primary): `Ελληνικά στα παιχνίδια σου.`
- Subheadline: `Χωρίς κόπο, χωρίς ρίσκο.`
- Alternative headline A: `Οι ιστορίες σου, στα ελληνικά.`
- Alternative headline B: `Ελληνικές μεταφράσεις για παιχνίδια PC.`
- Pitch: `Το Ellinify είναι δωρεάν, ανοιχτού κώδικα εφαρμογή για Windows και Linux που βάζει ελληνική μετάφραση κειμένων στα παιχνίδια σου — με αντίγραφο ασφαλείας και επαναφορά όποτε θέλεις.`
- Primary CTAs: `Λήψη για Windows`, `Λήψη για Linux`
- Secondary CTA: `Δες τα παιχνίδια`
- Tertiary link: `Πώς δουλεύει`
- Small honest note under buttons: `Χωρίς λογαριασμό, χωρίς διαφημίσεις, χωρίς τηλεμετρία.`

**Πώς δουλεύει (3 steps)**
- Heading: `Πώς δουλεύει`
- Step 1 title: `Διάλεξε παιχνίδι`
- Step 1 body: `Το Ellinify βρίσκει μόνο του το παιχνίδι στο Steam. Αν δεν το βρει, διαλέγεις εσύ τον φάκελό του.`
- Step 2 title: `Πάτα Εγκατάσταση`
- Step 2 body: `Κατεβάζει τη μετάφραση, ελέγχει τα αρχεία, κρατά αντίγραφο ασφαλείας και προσθέτει μόνο ό,τι χρειάζεται.`
- Step 3 title: `Παίξε στα ελληνικά`
- Step 3 body: `Άνοιξε το παιχνίδι με γλώσσα κειμένου English στο Steam. Η αγγλική φωνή μένει αγγλική. Όποτε θέλεις, κάνε Επαναφορά.`

**Υποστηριζόμενα παιχνίδια**
- Heading: `Υποστηριζόμενα παιχνίδια`
- Intro: `Προς το παρόν υποστηρίζονται δύο παιχνίδια. Ο κατάλογος μεγαλώνει με δικά σου αιτήματα.`
- Link: `Δες όλα τα παιχνίδια`
- Per game card labels: `Πλατφόρμες`, `Κατάστημα`, `Έκδοση`, `Μέγεθος μετάφρασης`

**Safety teaser**
- Heading: `Ασφάλεια πρώτα`
- Lead: `Δεν πειράζουμε τίποτα χωρίς αντίγραφο ασφαλείας και τρόπο να γυρίσουμε πίσω.`
- Bullets:
  - `Πριν αλλάξουμε οτιδήποτε, κρατάμε αντίγραφο ασφαλείας του x64/default.archcfg.`
  - `Η Επαναφορά επιστρέφει τα αρχεία στην αρχική τους κατάσταση, ίδια byte με byte.`
  - `Κάθε λήψη ελέγχεται με άθροισμα ελέγχου πριν εγκατασταθεί.`
  - `Αν βρούμε άγνωστα αρχεία ή κατεστραμμένο αντίγραφο, σταματάμε και σου λέμε τι συμβαίνει — δεν τα σβήνουμε.`
  - `Καμία τηλεμετρία, κανένας λογαριασμός, καμία διαφήμιση.`
- Link: `Διάβασε τα πάντα για την ασφάλεια`

**FAQ heading on home**
- Heading: `Συχνές ερωτήσεις`
- Link: `Δες όλες τις ερωτήσεις` (optional if collapsed subset)

**Bottom CTA**
- Heading: `Ξεκίνα στα ελληνικά`
- Body: `Κατέβασε το Ellinify και βάλε ελληνική μετάφραση στο παιχνίδι σου σε λίγα λεπτά.`
- Buttons: `Λήψη για Windows`, `Λήψη για Linux`

### 5.3 Safety page (`/safety`)

- Page title: `Ασφάλεια`
- Intro: `Το Ellinify αλλάζει όσο το δυνατόν λιγότερα. Να τι αλλάζει, τι κρατάμε και πώς γυρίζεις πίσω.`

**Τι αλλάζει στο παιχνίδι**
- Heading: `Τι αλλάζει στο παιχνίδι`
- Body: `Η κανονική εγκατάσταση προσθέτει μόνο τον φάκελο el_overlay και μία γραμμή ..\el_overlay στο x64/default.archcfg. Δεν αγγίζει saves, ρυθμίσεις ή άλλα αρχεία του παιχνιδιού.`
- Bullets:
  - `Προσθέτει τα αρχεία της μετάφρασης στον φάκελο el_overlay μέσα στο παιχνίδι.`
  - `Προσθέτει μία γραμμή ..\el_overlay στο x64/default.archcfg, στη σωστή θέση για κάθε παιχνίδι.`
  - `Δημιουργεί φάκελο _ellinify_backup με αντίγραφο ασφαλείας του x64/default.archcfg.`
  - `Δεν αλλάζει τα saves, τις ρυθμίσεις γραφικών ή τη φωνή.`

**Αντίγραφο ασφαλείας και επαναφορά**
- Heading: `Αντίγραφο ασφαλείας και επαναφορά`
- Body: `Πριν γραφτεί οτιδήποτε, το Ellinify κρατά αντίγραφο του x64/default.archcfg μαζί με ελέγχους ακεραιότητας. Αν κάτι πάει στραβά στην εγκατάσταση, οι αλλαγές αναιρούνται.`
- Bullets:
  - `Η Επαναφορά επιστρέφει το default.archcfg στην αρχική του μορφή, ίδιο byte με byte.`
  - `Αν έχεις αλλάξει μόνος σου το default.archcfg μετά την εγκατάσταση, αφαιρείται μόνο η γραμμή της μετάφρασης και οι δικές σου αλλαγές μένουν.`
  - `Αν ένα αρχείο της μετάφρασης έχει αλλάξει, δεν διαγράφεται.`
  - `Αν το αντίγραφο ασφαλείας είναι κατεστραμμένο, η επαναφορά αρνείται και σου εξηγεί γιατί.`

**Επαλήθευση αρχείων στο Steam**
- Heading: `Έκανες επαλήθευση αρχείων στο Steam;`
- Body: `Αν κάνεις επαλήθευση αρχείων στο Steam, το x64/default.archcfg γυρίζει στην αρχική του μορφή. Το Ellinify το καταλαβαίνει και δείχνει «Χρειάζεται επιδιόρθωση». Πάτα Επιδιόρθωση και η μετάφραση επανέρχεται, χωρίς να χαθεί το αρχικό αντίγραφο ασφαλείας.`

**Windows: δικαιώματα διαχειριστή**
- Heading: `Windows: αν ο φάκελος δεν δέχεται αλλαγές`
- Body: `Το Ellinify δεν ζητά μόνο του δικαιώματα διαχειριστή. Αν το παιχνίδι είναι σε προστατευμένη θέση (για παράδειγμα μέσα στα Program Files) και ο φάκελος δεν επιτρέπει εγγραφή, κλείσε το παιχνίδι και άνοιξε το Ellinify ως διαχειριστής.`

**Χειροκίνητος φάκελος**
- Heading: `Αν το παιχνίδι δεν βρεθεί αυτόματα`
- Body: `Διάλεξε τον φάκελο του παιχνιδιού μόνος σου. Ο φάκελος πρέπει να περιέχει το x64/default.archcfg. Το Ellinify τον ελέγχει πριν τον χρησιμοποιήσει και σου λέει αμέσως αν κάτι δεν ταιριάζει.`

**Περιορισμοί (τι δεν αλλάζει)**
- Heading: `Τι δεν αλλάζει`
- Bullets:
  - `Η φωνή μένει αγγλική. Αλλάζει μόνο το κείμενο.`
  - `Στο Steam η γλώσσα κειμένου πρέπει να είναι English.`
  - `Δεν γίνεται απεγκατάσταση με ένα κουμπί· η Επαναφορά κάνει αυτή τη δουλειά.`
  - `Η μετάφραση έχει επιβεβαιωθεί μέσα στο παιχνίδι· η εγκατάσταση και η επαναφορά έχουν ελεγχθεί και με αυτόματα τεστ.`

### 5.4 Games page (`/games`)

- Page title: `Παιχνίδια`
- Intro: `Παιχνίδια με ελληνική μετάφραση κειμένων στο Ellinify. Διάλεξε παιχνίδι για να δεις λεπτομέρειες.`
- Labels:
  - `Πλατφόρμες`
  - `Κατάστημα`
  - `Έκδοση μετάφρασης`
  - `Μέγεθος μετάφρασης`
  - `Ημερομηνία κυκλοφορίας`
  - `Σημειώσεις`
  - `Περιορισμοί`
  - `Λήψη αρχείου μετάφρασης` (if a direct link is shown; otherwise omit)
- Recurring facts (from catalog/game data):
  - `Η αγγλική φωνή παραμένει αγγλική. Αλλάζει μόνο το κείμενο.`
  - `Στο Steam: Ιδιότητες → Γλώσσα → English.`
  - `Δεν περιλαμβάνονται αρχεία του παιχνιδιού.`
- Per-game facts (for content owners, from legacy):
  - Shadow of Mordor (όλες οι εκδόσεις): `27.863 φράσεις κειμένου μεταφρασμένες στα ελληνικά.`
  - Shadow of War: `68.547 κλειδιά κειμένου (59.968 μοναδικά μη κενά κείμενα, 68.142 μη κενές καταχωρίσεις) μεταφρασμένα στα ελληνικά.`
- Honest status note: `Η μετάφραση έχει επιβεβαιωθεί μέσα στο παιχνίδι· η εγκατάσταση έχει ελεγχθεί και με αυτόματα τεστ.`
- CTA per game: `Οδηγίες εγκατάστασης` → link to `/safety` or `Δες την ασφάλεια`
- Bottom: `Δεν βρίσκεις το παιχνίδι σου;` + link `Ζήτα ένα παιχνίδι`

### 5.5 Requests page (`/requests`)

- Page title: `Ζήτα ένα παιχνίδι`
- Intro: `Θέλεις ελληνική μετάφραση για ένα παιχνίδι που δεν είναι στη λίστα; Στείλε μας αίτημα. Ο δημιουργός αποφασίζει ποια παιχνίδια θα μπουν, με βάση τη ζήτηση και το αν είναι εφικτό.`

**Eligibility checklist**
- Heading: `Πριν στείλεις αίτημα`
- Items:
  - `Το παιχνίδι δεν είναι ήδη στη λίστα των υποστηριζόμενων.`
  - `Το έχεις νόμιμα στο Steam και υπάρχει σελίδα του παιχνιδιού εκεί.`
  - `Το κείμενο του παιχνιδιού μπορεί τεχνικά να αλλαχθεί.`
  - `Έχεις ψάξει και δεν υπάρχει ήδη ελληνική μετάφραση για αυτό.`
  - `Καταλαβαίνεις ότι το αίτημα είναι πρόταση, όχι υπόσχεση.`

**Form labels / placeholders**
- Field 1:
  - Label: `Τίτλος παιχνιδιού`
  - Placeholder: `π.χ. Batman: Arkham Asylum`
  - Validation error: `Γράψε τον τίτλο του παιχνιδιού.`
- Field 2:
  - Label: `Σύνδεσμος Steam`
  - Placeholder: `https://store.steampowered.com/app/...`
  - Hint: `Αντίγραψε τη διεύθυνση από τη σελίδα του παιχνιδιού στο Steam.`
  - Validation errors:
    - `Βάλε σύνδεσμο Steam για το παιχνίδι.`
    - `Ο σύνδεσμος πρέπει να είναι έγκυρη διεύθυνση Steam (https://store.steampowered.com/app/...).`
- Field 3:
  - Label: `Σημειώσεις (προαιρετικό)`
  - Placeholder: `Πες μας ό,τι βοηθά: γλώσσα, έκδοση, αν ξέρεις ότι υπάρχει μετάφραση, πόσο μεγάλο είναι το κείμενο.`
  - Validation error (if capped): `Οι σημειώσεις είναι πολύ μεγάλες. Κράτα τις κάτω από 1000 χαρακτήρες.`

**Buttons and feedback**
- Primary button: `Άνοιγμα αιτήματος στο GitHub`
- Secondary button: `Αντιγραφή κειμένου`
- Copy success: `Το κείμενο αντιγράφηκε. Επικόλλησέ το στο GitHub.`
- Copy failure: `Δεν έγινε αντιγραφή. Διάλεξε όλο το κείμενο και αντίγραψέ το μόνος σου.`
- Ready preview text: `Το αίτημα ετοιμάστηκε. Πάτα «Άνοιγμα αιτήματος στο GitHub» για να το στείλεις.`
- No-JS fallback: `Άνοιξε νέο θέμα στο GitHub με τίτλο «Αίτημα μετάφρασης: [παιχνίδι]» και γράψε μέσα τον σύνδεσμο Steam και τις σημειώσεις σου.`
- Privacy note: `Το αίτημα γίνεται δημόσιο θέμα στο GitHub. Μη βάλεις προσωπικά δεδομένα.`

**Generated GitHub issue**
- Issue title: `Αίτημα μετάφρασης: {{game}}`
- Issue body:
  ```
  ### Παιχνίδι
  {{game}}

  ### Σύνδεσμος Steam
  {{steamUrl}}

  ### Σημειώσεις
  {{notes}}

  ### Έλεγχοι πριν την αποστολή
  - [ ] Δεν είναι ήδη στη λίστα των υποστηριζόμενων
  - [ ] Το έχω νόμιμα στο Steam
  - [ ] Έψαξα και δεν υπάρχει ήδη ελληνική μετάφραση
  ```
- Empty notes fallback: `(κανένα σχόλιο)`
- Issue template labels (for `.github/ISSUE_TEMPLATE/game-request.yml`):
  - Title: `Αίτημα μετάφρασης: `
  - Field `Τίτλος παιχνιδιού` (required): `Ποιο παιχνίδι θέλεις στα ελληνικά;`
  - Field `Σύνδεσμος Steam` (required): `Βάλε τη σελίδα του παιχνιδιού στο Steam.`
  - Field `Σημειώσεις`: `Κάτι άλλο που πρέπει να ξέρουμε;`
  - Field `Έλεγχοι`: checklist of the eligibility items above.

### 5.6 Credits page (`/credits`)

- Page title: `Ευχαριστίες`
- Intro: `Το Ellinify δεν θα υπήρχε χωρίς τη δουλειά άλλων. Ευχαριστούμε όσους και όσες έφτιαξαν εργαλεία, γραμματοσειρές και οδηγούς που χρησιμοποιήσαμε.`
- Sections (headings): `Μετάφραση`, `Γραμματοσειρές`, `Αρχικά πακέτα και έρευνα`, `Λογισμικό`, `Αποποίηση ευθυνών`
- Content: reuse the About/Credits bullets from §4.6 (same facts, no new claims).
- Footer line: `Βρήκες λάθος σε μια αναφορά; Άνοιξε θέμα στο GitHub.`

### 5.7 FAQ (suggested Q/A)

1. **Πώς δουλεύει το Ellinify;**
   `Βρίσκει το παιχνίδι σου στο Steam (ή διαλέγεις εσύ τον φάκελο), κατεβάζει τη μετάφραση, κρατά αντίγραφο ασφαλείας και προσθέτει τα αρχεία της μετάφρασης.`
2. **Τι αλλάζει στον φάκελο του παιχνιδιού;**
   `Προστίθεται ο φάκελος el_overlay, μία γραμμή ..\el_overlay στο x64/default.archcfg και ο φάκελος _ellinify_backup με το αντίγραφο ασφαλείας.`
3. **Μπορώ να το επαναφέρω;**
   `Ναι. Από τη Διαχείριση πάτα Επαναφορά. Τα αρχεία γυρίζουν όπως ήταν πριν. Αν είχες κάνει δικές σου αλλαγές στο default.archcfg, αυτές μένουν και το αντίγραφο ασφαλείας κρατιέται.`
4. **Θα χάσω τα saves ή τις ρυθμίσεις μου;**
   `Όχι. Το Ellinify αγγίζει μόνο το x64/default.archcfg και προσθέτει φάκελο μετάφρασης. Τα saves και οι ρυθμίσεις σου μένουν ανέγγιχα.`
5. **Θα ακούγονται ελληνικά;**
   `Όχι. Η φωνή μένει αγγλική. Αλλάζει μόνο το κείμενο.`
6. **Πρέπει να αλλάξω γλώσσα στο Steam;**
   `Ναι, διάλεξε Ιδιότητες → Γλώσσα → English. Η μετάφραση μπαίνει πάνω από το αγγλικό κείμενο.`
7. **Δουλεύει σε Windows και Linux;**
   `Ναι, και στα δύο. Η ανίχνευση γίνεται από το Steam και μπορείς πάντα να διαλέξεις τον φάκελο μόνος σου.`
8. **Γιατί μου ζητά δικαιώματα διαχειριστή στα Windows;**
   `Το Ellinify δεν τα ζητά μόνο του. Αν το παιχνίδι είναι σε προστατευμένη θέση (π.χ. Program Files) και ο φάκελος δεν επιτρέπει εγγραφή, άνοιξε την εφαρμογή ως διαχειριστής.`
9. **Έκανα επαλήθευση αρχείων στο Steam· τι γίνεται τώρα;**
   `Το default.archcfg γύρισε στην αρχική του μορφή. Το Ellinify δείχνει «Χρειάζεται επιδιόρθωση». Πάτα Επιδιόρθωση και η μετάφραση επανέρχεται.`
10. **Έχει τηλεμετρία ή λογαριασμό;**
    `Όχι. Καμία τηλεμετρία, κανένας λογαριασμός. Η εφαρμογή συνδέεται στο διαδίκτυο μόνο για τον κατάλογο και τα αρχεία της μετάφρασης.`
11. **Η μετάφραση έχει δοκιμαστεί μέσα στο παιχνίδι;**
    `Η μετάφραση έχει επιβεβαιωθεί μέσα στο παιχνίδι. Η εγκατάσταση και η επαναφορά έχουν ελεγχθεί και με αυτόματα τεστ. Αν κάτι δεν δουλεύει, άνοιξε θέμα στο GitHub.`
12. **Είχα παλιά έκδοση της μετάφρασης· τι κάνω;**
    `Το Ellinify τη βρίσκει και σου προτείνει «Επαναφορά παλαιότερης εγκατάστασης». Κάνε την πρώτα και μετά εγκατέστησε τη νέα.`
13. **Πώς ζητάω νέο παιχνίδι;**
    `Άνοιξε τη σελίδα Αιτήματα, συμπλήρωσε τη φόρμα και στείλε το αίτημα μέσω GitHub.`

### 5.8 404 page

- Title: `Η σελίδα δεν βρέθηκε`
- Body: `Η διεύθυνση που άνοιξες δεν υπάρχει ή άλλαξε.`
- Buttons/links: `Αρχική`, `Παιχνίδια`, `Αιτήματα`

## 6. Accessibility labels (`el.a11y`)

- `skipToContent`: `Μετάβαση στο κύριο περιεχόμενο`
- `mainNav`: `Κύρια πλοήγηση`
- `footerNav`: `Πλοήγηση υποσέλιδου`
- `settingsButton`: `Άνοιγμα ρυθμίσεων`
- `aboutButton`: `Άνοιγμα σελίδας Σχετικά`
- `backToLibrary`: `Επιστροφή στη βιβλιοθήκη`
- `loading`: `Φόρτωση` / `busy`: `Φόρτωση…`
- `progress`: `Πρόοδος εγκατάστασης`
- `downloadProgress`: `Πρόοδος λήψης`
- `progressPercent`: `Ποσοστό προόδου`
- `phaseList`: `Φάσεις εγκατάστασης`
- `closeDialog`: `Κλείσιμο παραθύρου` / `dialog`: `Παράθυρο διαλόγου`
- `statusOk` / `statusWarn` / `statusFail` / `statusInfo`: `Εντάξει` / `Προσοχή` / `Αποτυχία` / `Πληροφορία`
- `externalLink`: `Ανοίγει σε νέα καρτέλα`
- `catalogBanner`: `Ειδοποίηση καταλόγου`
- `sourceBadge`: `Πηγή φακέλου`
- `gameCard`: `Κάρτα παιχνιδιού`
- `modCard`: `Κάρτα μετάφρασης`
- `safetyPanel`: `Τι θα αλλάξει`
- `checkReport`: `Αποτελέσματα ελέγχου`
- `folderPath`: `Διαδρομή φακέλου`
- `websiteMenu` / `websiteMenuOpen` / `websiteMenuClose`: `Μενού ιστότοπου` / `Άνοιγμα μενού` / `Κλείσιμο μενού`
- `currentPage`: `Τρέχουσα σελίδα`
- `fileInputHint`: `Μπορείς να επικολλήσεις τον σύνδεσμο Steam.`

## 7. Review checklist for every PR with copy

- [ ] All visible strings Greek, no English leftovers.
- [ ] «εσύ» singular in user-facing imperatives; no «εσείς».
- [ ] «» quotes, Greek `;` in questions, `…` for ellipsis, tones correct.
- [ ] Shared strings come from `el`; no copy-pasted duplicates.
- [ ] Errors show title, message, hint from `el.errors`; raw detail is collapsible.
- [ ] No overclaiming: English voice stays, Steam language English.
