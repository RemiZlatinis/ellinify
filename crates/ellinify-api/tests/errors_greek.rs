use ellinify_api::errors::ApiError;
use ellinify_api::messages_el;
use ellinify_core::error::{CoreError, ERROR_CODES};
use ellinify_core::types::{
    CheckItemStatus, InstallMode, InstallStatus, ProgressPhase, RestoreKind, RestoreOutcome,
};

fn has_greek(text: &str) -> bool {
    text.chars()
        .any(|ch| ('\u{0370}'..='\u{03FF}').contains(&ch))
}

#[test]
fn every_core_error_maps_to_greek_api_error() {
    let errors = vec![
        CoreError::catalog_fetch_failed("x"),
        CoreError::catalog_invalid("x"),
        CoreError::catalog_unsupported_version("x"),
        CoreError::game_unknown("x"),
        CoreError::game_dir_invalid("x"),
        CoreError::game_dir_not_writable("x"),
        CoreError::config_archcfg_missing("x"),
        CoreError::config_invalid_crlf("x"),
        CoreError::payload_download_failed("x"),
        CoreError::payload_hash_mismatch("x"),
        CoreError::payload_extract_failed("x"),
        CoreError::payload_unsafe_path("x"),
        CoreError::overlay_foreign_files("x"),
        CoreError::legacy_install_present("x"),
        CoreError::backup_exists("x"),
        CoreError::backup_damaged("x"),
        CoreError::backup_missing("x"),
        CoreError::install_interrupted("x"),
        CoreError::install_failed("x"),
        CoreError::restore_refused("x"),
        CoreError::restore_failed("x"),
        CoreError::not_installed("x"),
        CoreError::unsupported_platform("x"),
        CoreError::archive_mode_unavailable("x"),
        CoreError::mod_style_unknown("x"),
        CoreError::open_path_failed("x"),
        CoreError::io_msg("x"),
        CoreError::internal("x"),
    ];
    let mut codes = Vec::new();
    for error in errors {
        let expected_code = error.code().to_string();
        let api = ApiError::from_core(error);
        assert_eq!(api.code, expected_code);
        assert_eq!(api.detail.as_deref(), Some("x"));
        assert!(!api.message.is_empty(), "empty message for {}", api.code);
        assert!(
            has_greek(&api.message),
            "message not Greek for {}: {}",
            api.code,
            api.message
        );
        assert_eq!(api.message, messages_el::error_message(&api.code));
        codes.push(api.code);
    }
    codes.sort();
    codes.dedup();
    let mut expected = ERROR_CODES.to_vec();
    expected.sort();
    assert_eq!(codes, expected);
    assert_eq!(messages_el::ERROR_CODES.len(), ERROR_CODES.len());
}

#[test]
fn error_messages_and_retryability_are_sensible() {
    for &code in ERROR_CODES {
        let message = messages_el::error_message(code);
        assert!(!message.is_empty(), "missing message for {code}");
        assert!(
            has_greek(message),
            "message for {code} is not Greek: {message}"
        );
    }
    for code in [
        "CATALOG_FETCH_FAILED",
        "PAYLOAD_DOWNLOAD_FAILED",
        "PAYLOAD_HASH_MISMATCH",
        "INSTALL_FAILED",
        "RESTORE_FAILED",
        "OPEN_PATH_FAILED",
        "IO_ERROR",
        "INTERNAL_ERROR",
    ] {
        assert!(
            messages_el::error_retryable(code),
            "{code} should be retryable"
        );
    }
    for code in [
        "GAME_UNKNOWN",
        "GAME_DIR_INVALID",
        "GAME_DIR_NOT_WRITABLE",
        "CONFIG_ARCHCFG_MISSING",
        "CONFIG_INVALID_CRLF",
        "OVERLAY_FOREIGN_FILES",
        "LEGACY_INSTALL_PRESENT",
        "BACKUP_DAMAGED",
        "RESTORE_REFUSED",
        "ARCHIVE_MODE_UNAVAILABLE",
        "MOD_STYLE_UNKNOWN",
    ] {
        assert!(
            !messages_el::error_retryable(code),
            "{code} should not be retryable"
        );
    }
    let error = ApiError::new("GAME_DIR_INVALID", Some("detail".into()));
    assert_eq!(error.code, "GAME_DIR_INVALID");
    assert!(error.message.starts_with("Ο φάκελος"));
    assert!(!error.retryable);
}

#[test]
fn greek_progress_status_check_and_restore_messages_exist() {
    for phase in [
        ProgressPhase::Preparing,
        ProgressPhase::Downloading,
        ProgressPhase::Verifying,
        ProgressPhase::Extracting,
        ProgressPhase::Installing,
        ProgressPhase::Finalizing,
        ProgressPhase::Done,
        ProgressPhase::Failed,
    ] {
        let message = messages_el::progress_message(phase);
        assert!(!message.is_empty());
        assert!(
            has_greek(message),
            "progress message for {phase:?} not Greek"
        );
        assert!(!messages_el::install_phase_label(phase).is_empty());
    }
    for status in [
        InstallStatus::NotInstalled,
        InstallStatus::Installed,
        InstallStatus::UpdateAvailable,
        InstallStatus::NeedsRepair,
        InstallStatus::LegacyInstalled,
        InstallStatus::BackupDamaged,
        InstallStatus::Interrupted,
        InstallStatus::ForeignOverlay,
        InstallStatus::Unsupported,
    ] {
        let message = messages_el::install_status_message(status);
        assert!(
            has_greek(message),
            "status message for {status:?} not Greek"
        );
    }
    for id in [
        "manifest",
        "backup",
        "overlay_files",
        "overlay_foreign",
        "archcfg_line",
        "archcfg_crlf",
        "archcfg_original_match",
        "config_matches_manifest",
        "archive_mode",
        "status",
        "payloads",
        "game_dir",
        "archive:global.arch05",
        "archive_entry:global.arch05::globalbundles\\x.embb",
        "loose:game/x.embb",
        "unknown_id",
    ] {
        let label = messages_el::check_label_el(id);
        assert!(!label.is_empty(), "empty label for {id}");
        assert!(has_greek(&label), "label for {id} not Greek: {label}");
    }
    for status in [
        CheckItemStatus::Ok,
        CheckItemStatus::Warn,
        CheckItemStatus::Fail,
        CheckItemStatus::Info,
    ] {
        assert!(has_greek(messages_el::check_status_label(status)));
    }
    for mode in [InstallMode::Overlay, InstallMode::Archive] {
        assert!(has_greek(messages_el::install_mode_label(mode)));
    }
    for (kind, outcome) in [
        (RestoreKind::App, RestoreOutcome::Restored),
        (RestoreKind::Legacy, RestoreOutcome::Restored),
        (RestoreKind::App, RestoreOutcome::Partial),
        (RestoreKind::None, RestoreOutcome::NothingToRestore),
    ] {
        let message = messages_el::restore_message(kind, outcome);
        assert!(!message.is_empty());
        assert!(has_greek(message));
    }
}
