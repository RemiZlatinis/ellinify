use std::fmt::Display;

use thiserror::Error;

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

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("catalog fetch failed: {detail}")]
    CatalogFetchFailed { detail: String },
    #[error("catalog is invalid: {detail}")]
    CatalogInvalid { detail: String },
    #[error("catalog schema version is not supported: {detail}")]
    CatalogUnsupportedVersion { detail: String },
    #[error("unknown game: {detail}")]
    GameUnknown { detail: String },
    #[error("game directory is invalid: {detail}")]
    GameDirInvalid { detail: String },
    #[error("game directory is not writable: {detail}")]
    GameDirNotWritable { detail: String },
    #[error("x64/default.archcfg is missing: {detail}")]
    ConfigArchcfgMissing { detail: String },
    #[error("default.archcfg contains LF-only lines: {detail}")]
    ConfigInvalidCrlf { detail: String },
    #[error("payload download failed: {detail}")]
    PayloadDownloadFailed { detail: String },
    #[error("payload hash or size mismatch: {detail}")]
    PayloadHashMismatch { detail: String },
    #[error("payload extraction failed: {detail}")]
    PayloadExtractFailed { detail: String },
    #[error("payload contains an unsafe path: {detail}")]
    PayloadUnsafePath { detail: String },
    #[error("overlay directory contains foreign files: {detail}")]
    OverlayForeignFiles { detail: String },
    #[error("a legacy installation is present: {detail}")]
    LegacyInstallPresent { detail: String },
    #[error("backup already exists: {detail}")]
    BackupExists { detail: String },
    #[error("backup is damaged: {detail}")]
    BackupDamaged { detail: String },
    #[error("backup is missing: {detail}")]
    BackupMissing { detail: String },
    #[error("installation was interrupted: {detail}")]
    InstallInterrupted { detail: String },
    #[error("installation failed: {detail}")]
    InstallFailed { detail: String },
    #[error("restore was refused: {detail}")]
    RestoreRefused { detail: String },
    #[error("restore failed: {detail}")]
    RestoreFailed { detail: String },
    #[error("mod is not installed: {detail}")]
    NotInstalled { detail: String },
    #[error("platform is not supported: {detail}")]
    UnsupportedPlatform { detail: String },
    #[error("archive mode is unavailable: {detail}")]
    ArchiveModeUnavailable { detail: String },
    #[error("unknown mod style: {detail}")]
    ModStyleUnknown { detail: String },
    #[error("could not open path: {detail}")]
    OpenPathFailed { detail: String },
    #[error("I/O error: {detail}")]
    Io { detail: String },
    #[error("internal error: {detail}")]
    Internal { detail: String },
}

impl CoreError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::CatalogFetchFailed { .. } => "CATALOG_FETCH_FAILED",
            Self::CatalogInvalid { .. } => "CATALOG_INVALID",
            Self::CatalogUnsupportedVersion { .. } => "CATALOG_UNSUPPORTED_VERSION",
            Self::GameUnknown { .. } => "GAME_UNKNOWN",
            Self::GameDirInvalid { .. } => "GAME_DIR_INVALID",
            Self::GameDirNotWritable { .. } => "GAME_DIR_NOT_WRITABLE",
            Self::ConfigArchcfgMissing { .. } => "CONFIG_ARCHCFG_MISSING",
            Self::ConfigInvalidCrlf { .. } => "CONFIG_INVALID_CRLF",
            Self::PayloadDownloadFailed { .. } => "PAYLOAD_DOWNLOAD_FAILED",
            Self::PayloadHashMismatch { .. } => "PAYLOAD_HASH_MISMATCH",
            Self::PayloadExtractFailed { .. } => "PAYLOAD_EXTRACT_FAILED",
            Self::PayloadUnsafePath { .. } => "PAYLOAD_UNSAFE_PATH",
            Self::OverlayForeignFiles { .. } => "OVERLAY_FOREIGN_FILES",
            Self::LegacyInstallPresent { .. } => "LEGACY_INSTALL_PRESENT",
            Self::BackupExists { .. } => "BACKUP_EXISTS",
            Self::BackupDamaged { .. } => "BACKUP_DAMAGED",
            Self::BackupMissing { .. } => "BACKUP_MISSING",
            Self::InstallInterrupted { .. } => "INSTALL_INTERRUPTED",
            Self::InstallFailed { .. } => "INSTALL_FAILED",
            Self::RestoreRefused { .. } => "RESTORE_REFUSED",
            Self::RestoreFailed { .. } => "RESTORE_FAILED",
            Self::NotInstalled { .. } => "NOT_INSTALLED",
            Self::UnsupportedPlatform { .. } => "UNSUPPORTED_PLATFORM",
            Self::ArchiveModeUnavailable { .. } => "ARCHIVE_MODE_UNAVAILABLE",
            Self::ModStyleUnknown { .. } => "MOD_STYLE_UNKNOWN",
            Self::OpenPathFailed { .. } => "OPEN_PATH_FAILED",
            Self::Io { .. } => "IO_ERROR",
            Self::Internal { .. } => "INTERNAL_ERROR",
        }
    }

    pub fn detail(&self) -> &str {
        match self {
            Self::CatalogFetchFailed { detail }
            | Self::CatalogInvalid { detail }
            | Self::CatalogUnsupportedVersion { detail }
            | Self::GameUnknown { detail }
            | Self::GameDirInvalid { detail }
            | Self::GameDirNotWritable { detail }
            | Self::ConfigArchcfgMissing { detail }
            | Self::ConfigInvalidCrlf { detail }
            | Self::PayloadDownloadFailed { detail }
            | Self::PayloadHashMismatch { detail }
            | Self::PayloadExtractFailed { detail }
            | Self::PayloadUnsafePath { detail }
            | Self::OverlayForeignFiles { detail }
            | Self::LegacyInstallPresent { detail }
            | Self::BackupExists { detail }
            | Self::BackupDamaged { detail }
            | Self::BackupMissing { detail }
            | Self::InstallInterrupted { detail }
            | Self::InstallFailed { detail }
            | Self::RestoreRefused { detail }
            | Self::RestoreFailed { detail }
            | Self::NotInstalled { detail }
            | Self::UnsupportedPlatform { detail }
            | Self::ArchiveModeUnavailable { detail }
            | Self::ModStyleUnknown { detail }
            | Self::OpenPathFailed { detail }
            | Self::Io { detail }
            | Self::Internal { detail } => detail,
        }
    }

    pub fn catalog_fetch_failed(detail: impl Into<String>) -> Self {
        Self::CatalogFetchFailed {
            detail: detail.into(),
        }
    }

    pub fn catalog_invalid(detail: impl Into<String>) -> Self {
        Self::CatalogInvalid {
            detail: detail.into(),
        }
    }

    pub fn catalog_unsupported_version(detail: impl Into<String>) -> Self {
        Self::CatalogUnsupportedVersion {
            detail: detail.into(),
        }
    }

    pub fn game_unknown(detail: impl Into<String>) -> Self {
        Self::GameUnknown {
            detail: detail.into(),
        }
    }

    pub fn game_dir_invalid(detail: impl Into<String>) -> Self {
        Self::GameDirInvalid {
            detail: detail.into(),
        }
    }

    pub fn game_dir_not_writable(detail: impl Into<String>) -> Self {
        Self::GameDirNotWritable {
            detail: detail.into(),
        }
    }

    pub fn config_archcfg_missing(detail: impl Into<String>) -> Self {
        Self::ConfigArchcfgMissing {
            detail: detail.into(),
        }
    }

    pub fn config_invalid_crlf(detail: impl Into<String>) -> Self {
        Self::ConfigInvalidCrlf {
            detail: detail.into(),
        }
    }

    pub fn payload_download_failed(detail: impl Into<String>) -> Self {
        Self::PayloadDownloadFailed {
            detail: detail.into(),
        }
    }

    pub fn payload_hash_mismatch(detail: impl Into<String>) -> Self {
        Self::PayloadHashMismatch {
            detail: detail.into(),
        }
    }

    pub fn payload_extract_failed(detail: impl Into<String>) -> Self {
        Self::PayloadExtractFailed {
            detail: detail.into(),
        }
    }

    pub fn payload_unsafe_path(detail: impl Into<String>) -> Self {
        Self::PayloadUnsafePath {
            detail: detail.into(),
        }
    }

    pub fn overlay_foreign_files(detail: impl Into<String>) -> Self {
        Self::OverlayForeignFiles {
            detail: detail.into(),
        }
    }

    pub fn legacy_install_present(detail: impl Into<String>) -> Self {
        Self::LegacyInstallPresent {
            detail: detail.into(),
        }
    }

    pub fn backup_exists(detail: impl Into<String>) -> Self {
        Self::BackupExists {
            detail: detail.into(),
        }
    }

    pub fn backup_damaged(detail: impl Into<String>) -> Self {
        Self::BackupDamaged {
            detail: detail.into(),
        }
    }

    pub fn backup_missing(detail: impl Into<String>) -> Self {
        Self::BackupMissing {
            detail: detail.into(),
        }
    }

    pub fn install_interrupted(detail: impl Into<String>) -> Self {
        Self::InstallInterrupted {
            detail: detail.into(),
        }
    }

    pub fn install_failed(detail: impl Into<String>) -> Self {
        Self::InstallFailed {
            detail: detail.into(),
        }
    }

    pub fn restore_refused(detail: impl Into<String>) -> Self {
        Self::RestoreRefused {
            detail: detail.into(),
        }
    }

    pub fn restore_failed(detail: impl Into<String>) -> Self {
        Self::RestoreFailed {
            detail: detail.into(),
        }
    }

    pub fn not_installed(detail: impl Into<String>) -> Self {
        Self::NotInstalled {
            detail: detail.into(),
        }
    }

    pub fn unsupported_platform(detail: impl Into<String>) -> Self {
        Self::UnsupportedPlatform {
            detail: detail.into(),
        }
    }

    pub fn archive_mode_unavailable(detail: impl Into<String>) -> Self {
        Self::ArchiveModeUnavailable {
            detail: detail.into(),
        }
    }

    pub fn mod_style_unknown(detail: impl Into<String>) -> Self {
        Self::ModStyleUnknown {
            detail: detail.into(),
        }
    }

    pub fn open_path_failed(detail: impl Into<String>) -> Self {
        Self::OpenPathFailed {
            detail: detail.into(),
        }
    }

    pub fn io(context: impl Display, error: impl Display) -> Self {
        Self::Io {
            detail: format!("{context}: {error}"),
        }
    }

    pub fn io_msg(detail: impl Into<String>) -> Self {
        Self::Io {
            detail: detail.into(),
        }
    }

    pub fn internal(detail: impl Into<String>) -> Self {
        Self::Internal {
            detail: detail.into(),
        }
    }
}

impl From<std::io::Error> for CoreError {
    fn from(value: std::io::Error) -> Self {
        Self::Io {
            detail: value.to_string(),
        }
    }
}

pub type CoreResult<T> = Result<T, CoreError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_code_is_listed_once_and_detail_is_preserved() {
        let errors = [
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
        let mut codes: Vec<&str> = errors.iter().map(CoreError::code).collect();
        codes.sort_unstable();
        codes.dedup();
        let mut expected = ERROR_CODES.to_vec();
        expected.sort_unstable();
        assert_eq!(codes, expected);
        for error in &errors {
            assert_eq!(error.detail(), "x");
            assert!(!error.to_string().is_empty());
        }
    }
}
