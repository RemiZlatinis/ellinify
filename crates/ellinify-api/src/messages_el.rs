//! Greek user-facing copy for the API layer (mirrors `docs/ux-copy.md` and `src/i18n/el.ts`).

use ellinify_core::install::check_item_label_el;
use ellinify_core::types::{
    CheckItemStatus, InstallMode, InstallStatus, ProgressPhase, RestoreKind, RestoreOutcome,
};

pub const ERROR_CODES: &[&str] = &[
    "CATALOG_FETCH_FAILED",
    "CATALOG_INVALID",
    "CATALOG_UNSUPPORTED_VERSION",
    "GAME_UNKNOWN",
    "GAME_DIR_INVALID",
    "GAME_DIR_NOT_WRITABLE",
    "CONFIG_ARCHCFG_MISSING",
    "CONFIG_INVALID_CRLF",
    "PAYLOAD_DOWNLOAD_FAILED",
    "PAYLOAD_HASH_MISMATCH",
    "PAYLOAD_EXTRACT_FAILED",
    "PAYLOAD_UNSAFE_PATH",
    "OVERLAY_FOREIGN_FILES",
    "LEGACY_INSTALL_PRESENT",
    "BACKUP_EXISTS",
    "BACKUP_DAMAGED",
    "BACKUP_MISSING",
    "INSTALL_INTERRUPTED",
    "INSTALL_FAILED",
    "RESTORE_REFUSED",
    "RESTORE_FAILED",
    "NOT_INSTALLED",
    "UNSUPPORTED_PLATFORM",
    "ARCHIVE_MODE_UNAVAILABLE",
    "MOD_STYLE_UNKNOWN",
    "OPEN_PATH_FAILED",
    "IO_ERROR",
    "INTERNAL_ERROR",
];

/// Greek user-facing error message for an error code (matches `el.errors[code].message`).
pub fn error_message(code: &str) -> &'static str {
    match code {
        "CATALOG_FETCH_FAILED" => "Δεν μπορέσαμε να κατεβάσουμε τον κατάλογο παιχνιδιών.",
        "CATALOG_INVALID" => "Τα δεδομένα του καταλόγου δεν έχουν τη σωστή μορφή ή λείπουν πεδία.",
        "CATALOG_UNSUPPORTED_VERSION" => {
            "Αυτή η έκδοση του Ellinify δεν μπορεί να διαβάσει τον κατάλογο."
        }
        "GAME_UNKNOWN" => "Το παιχνίδι δεν υπάρχει στον κατάλογο.",
        "GAME_DIR_INVALID" => "Ο φάκελος που διάλεξες δεν μοιάζει με εγκατάσταση του παιχνιδιού.",
        "GAME_DIR_NOT_WRITABLE" => "Δεν μπορούμε να γράψουμε στον φάκελο του παιχνιδιού.",
        "CONFIG_ARCHCFG_MISSING" => {
            "Δεν βρέθηκε το x64/default.archcfg μέσα στον φάκελο του παιχνιδιού."
        }
        "CONFIG_INVALID_CRLF" => {
            "Το x64/default.archcfg έχει γραμμές με αλλαγή γραμμής LF αντί για CRLF."
        }
        "PAYLOAD_DOWNLOAD_FAILED" => "Δεν ολοκληρώθηκε η λήψη του αρχείου της μετάφρασης.",
        "PAYLOAD_HASH_MISMATCH" => "Το αρχείο που κατέβηκε δεν περνά τον έλεγχο ακεραιότητας.",
        "PAYLOAD_EXTRACT_FAILED" => "Δεν μπορέσαμε να ανοίξουμε το αρχείο της μετάφρασης.",
        "PAYLOAD_UNSAFE_PATH" => "Το αρχείο της μετάφρασης περιέχει μονοπάτι που δεν επιτρέπεται.",
        "OVERLAY_FOREIGN_FILES" => {
            "Ο φάκελος el_overlay περιέχει αρχεία που δεν ανήκουν σε αυτή τη μετάφραση."
        }
        "LEGACY_INSTALL_PRESENT" => {
            "Το παιχνίδι έχει ήδη την παλιά έκδοση της μετάφρασης (φάκελος _greek_mod_backup)."
        }
        "BACKUP_EXISTS" => {
            "Βρέθηκε φάκελος _ellinify_backup που δεν μπορούμε να αντικαταστήσουμε με ασφάλεια."
        }
        "BACKUP_DAMAGED" => "Τα αρχεία του αντιγράφου ασφαλείας δεν περνούν τον έλεγχο.",
        "BACKUP_MISSING" => "Δεν βρέθηκε αντίγραφο ασφαλείας για την εγκατάσταση.",
        "INSTALL_INTERRUPTED" => "Η προηγούμενη εγκατάσταση δεν ολοκληρώθηκε.",
        "INSTALL_FAILED" => "Κάτι πήγε στραβά και οι αλλαγές δεν ολοκληρώθηκαν.",
        "RESTORE_REFUSED" => {
            "Η επαναφορά σταμάτησε επειδή κάτι δεν πληροί τους όρους ασφάλειας."
        }
        "RESTORE_FAILED" => "Δεν μπορέσαμε να επαναφέρουμε τα αρχικά αρχεία.",
        "NOT_INSTALLED" => "Δεν βρέθηκε εγκατεστημένη μετάφραση για αυτό το παιχνίδι.",
        "UNSUPPORTED_PLATFORM" => {
            "Αυτό το παιχνίδι δεν υποστηρίζεται στο λειτουργικό σου σύστημα."
        }
        "ARCHIVE_MODE_UNAVAILABLE" => {
            "Αυτό το παιχνίδι δεν υποστηρίζει τη λειτουργία αρχείου ή λείπει το απαραίτητο αρχείο μετάφρασης."
        }
        "MOD_STYLE_UNKNOWN" => "Το στυλ μετάφρασης που ζητήθηκε δεν υπάρχει στον κατάλογο.",
        "OPEN_PATH_FAILED" => "Δεν μπορέσαμε να ανοίξουμε τον φάκελο στον διαχειριστή αρχείων.",
        "IO_ERROR" => "Παρουσιάστηκε σφάλμα κατά την ανάγνωση ή την εγγραφή αρχείου.",
        "INTERNAL_ERROR" => "Κάτι δεν πήγε όπως έπρεπε μέσα στην εφαρμογή.",
        _ => "Κάτι δεν πήγε όπως έπρεπε μέσα στην εφαρμογή.",
    }
}

/// Whether retrying the same action without any change may succeed.
pub fn error_retryable(code: &str) -> bool {
    matches!(
        code,
        "CATALOG_FETCH_FAILED"
            | "PAYLOAD_DOWNLOAD_FAILED"
            | "PAYLOAD_HASH_MISMATCH"
            | "INSTALL_FAILED"
            | "RESTORE_FAILED"
            | "OPEN_PATH_FAILED"
            | "IO_ERROR"
            | "INTERNAL_ERROR"
    )
}

pub fn progress_message(phase: ProgressPhase) -> &'static str {
    match phase {
        ProgressPhase::Preparing => "Ελέγχουμε τα αρχεία του παιχνιδιού…",
        ProgressPhase::Downloading => "Κατεβάζουμε τη μετάφραση…",
        ProgressPhase::Verifying => "Ελέγχουμε την ακεραιότητα του αρχείου…",
        ProgressPhase::Extracting => "Εξάγουμε τα αρχεία…",
        ProgressPhase::Installing => "Εγκαθιστούμε τη μετάφραση…",
        ProgressPhase::Finalizing => "Γίνεται ο τελικός έλεγχος…",
        ProgressPhase::Done => "Ολοκληρώθηκε.",
        ProgressPhase::Failed => "Η εγκατάσταση σταμάτησε.",
    }
}

pub fn install_status_message(status: InstallStatus) -> &'static str {
    match status {
        InstallStatus::NotInstalled => "Δεν έχει εγκατασταθεί μετάφραση.",
        InstallStatus::Installed => "Η μετάφραση είναι εγκατεστημένη.",
        InstallStatus::UpdateAvailable => "Υπάρχει διαθέσιμη ενημέρωση για τη μετάφραση.",
        InstallStatus::NeedsRepair => "Η εγκατάσταση χρειάζεται επιδιόρθωση.",
        InstallStatus::LegacyInstalled => {
            "Βρέθηκε παλαιότερη εγκατάσταση (φάκελος _greek_mod_backup)."
        }
        InstallStatus::BackupDamaged => "Το αντίγραφο ασφαλείας λείπει ή είναι κατεστραμμένο.",
        InstallStatus::Interrupted => {
            "Η προηγούμενη εγκατάσταση διακόπηκε. Κάνε Επαναφορά και δοκίμασε ξανά."
        }
        InstallStatus::ForeignOverlay => {
            "Υπάρχουν αρχεία στον φάκελο el_overlay που δεν ανήκουν στη μετάφραση."
        }
        InstallStatus::Unsupported => {
            "Αυτό το παιχνίδι δεν υποστηρίζεται σε αυτό το λειτουργικό σύστημα."
        }
    }
}

pub fn install_mode_label(mode: InstallMode) -> &'static str {
    match mode {
        InstallMode::Overlay => "Κανονική εγκατάσταση",
        InstallMode::Archive => "Λειτουργία αρχείου",
    }
}

pub fn install_phase_label(phase: ProgressPhase) -> &'static str {
    match phase {
        ProgressPhase::Preparing => "Προετοιμασία",
        ProgressPhase::Downloading => "Λήψη",
        ProgressPhase::Verifying => "Έλεγχος",
        ProgressPhase::Extracting => "Εξαγωγή",
        ProgressPhase::Installing => "Εγκατάσταση",
        ProgressPhase::Finalizing => "Τελικός έλεγχος",
        ProgressPhase::Done => "Ολοκλήρωση",
        ProgressPhase::Failed => "Αποτυχία",
    }
}

pub fn check_status_label(status: CheckItemStatus) -> &'static str {
    match status {
        CheckItemStatus::Ok => "Εντάξει",
        CheckItemStatus::Warn => "Προσοχή",
        CheckItemStatus::Fail => "Αποτυχία",
        CheckItemStatus::Info => "Πληροφορία",
    }
}

/// Greek label for a check item id; extends core's overlay labels with archive-mode items.
pub fn check_label_el(id: &str) -> String {
    let core_label = check_item_label_el(id);
    if !core_label.is_empty() {
        return core_label.to_string();
    }
    match id {
        "archive_mode" => "Λειτουργία αρχείου".to_string(),
        "status" => "Κατάσταση εγκατάστασης".to_string(),
        "payloads" => "Περιεχόμενο μετάφρασης".to_string(),
        "game_dir" => "Φάκελος παιχνιδιού".to_string(),
        other => {
            if let Some(rest) = other.strip_prefix("archive_entry:") {
                let entry = rest.rsplit("::").next().unwrap_or(rest);
                format!("Καταχώριση {entry}")
            } else if let Some(rest) = other.strip_prefix("archive:") {
                format!("Αρχείο {rest}")
            } else if let Some(rest) = other.strip_prefix("loose:") {
                format!("Αρχείο {rest}")
            } else {
                "Έλεγχος".to_string()
            }
        }
    }
}

pub fn restore_message(kind: RestoreKind, outcome: RestoreOutcome) -> &'static str {
    match outcome {
        RestoreOutcome::NothingToRestore => {
            "Δεν υπάρχει κάτι να επανέλθει. Δεν βρέθηκε εγκατάσταση της μετάφρασης ούτε αντίγραφο ασφαλείας."
        }
        RestoreOutcome::Partial => {
            "Έγινε μερική επαναφορά. Αφαιρέσαμε τη γραμμή της μετάφρασης και αφήσαμε τις δικές σου αλλαγές. Το αντίγραφο ασφαλείας κρατήθηκε."
        }
        RestoreOutcome::Restored => match kind {
            RestoreKind::Legacy => {
                "Η παλαιότερη εγκατάσταση αφαιρέθηκε. Το παιχνίδι είναι ξανά όπως πριν."
            }
            _ => "Η επαναφορά ολοκληρώθηκε. Το παιχνίδι είναι ξανά όπως πριν.",
        },
    }
}

/// Restore message that names kept modified overlay files instead of claiming the game is as before.
pub fn restore_message_with_kept(
    kind: RestoreKind,
    outcome: RestoreOutcome,
    kept_files: &[String],
) -> String {
    if kept_files.is_empty() {
        return restore_message(kind, outcome).to_string();
    }
    let list = kept_files.join(", ");
    match outcome {
        RestoreOutcome::Partial => format!(
            "{} Κρατήθηκαν αρχεία που είχαν αλλάξει: {list}.",
            restore_message(kind, outcome)
        ),
        RestoreOutcome::Restored => format!(
            "Η επαναφορά ολοκληρώθηκε, αλλά κρατήθηκαν αρχεία που είχαν αλλάξει: {list}. Το παιχνίδι δεν επανήλθε πλήρως."
        ),
        RestoreOutcome::NothingToRestore => restore_message(kind, outcome).to_string(),
    }
}
