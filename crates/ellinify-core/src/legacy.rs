use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde::Deserialize;

use crate::archcfg::strip_marker_lines;
use crate::config::{LEGACY_BACKUP_DIR, LEGACY_TOOLS, MANIFEST_FILE};
use crate::error::{CoreError, CoreResult};
use crate::fsutil::{
    atomic_write_bytes, path_is_within, remove_empty_dirs_bottom_up, safe_game_file_path,
    sha256_bytes, sha256_file,
};
use crate::types::{
    is_safe_file_name, is_safe_posix_rel_path, is_sha256_hex, InstallMode, RestoreOutcome,
};

fn damaged(detail: impl Into<String>) -> CoreError {
    CoreError::backup_damaged(detail.into())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LegacyMode {
    Overlay,
    Archive,
}

impl LegacyMode {
    pub fn install_mode(self) -> InstallMode {
        match self {
            Self::Overlay => InstallMode::Overlay,
            Self::Archive => InstallMode::Archive,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct LegacyArchCfg {
    pub path: String,
    #[serde(default)]
    pub line: Option<String>,
    pub original_sha256: String,
    #[serde(default)]
    pub original_size: Option<u64>,
    #[serde(default)]
    pub installed_sha256: Option<String>,
    #[serde(default)]
    pub installed_size: Option<u64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LegacyBackedUpFile {
    pub path: String,
    pub backup: String,
    pub sha256: String,
    #[serde(default)]
    pub size: Option<u64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LegacyPayloadHash {
    pub sha256: String,
    #[serde(default)]
    pub size: Option<u64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LegacyCreatedFile {
    pub path: String,
    #[serde(default)]
    pub payload: Option<String>,
    pub sha256: String,
    #[serde(default)]
    pub size: Option<u64>,
}

/// Legacy `_greek_mod_backup/manifest.json` document (tolerant of extra legacy fields).
#[derive(Debug, Clone, Deserialize)]
pub struct LegacyManifest {
    #[serde(default)]
    pub manifest_version: Option<u32>,
    pub tool: String,
    #[serde(default)]
    pub package_version: Option<String>,
    pub mode: String,
    #[serde(default)]
    pub style: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default)]
    pub game_dir: Option<String>,
    #[serde(default)]
    pub archcfg: Option<LegacyArchCfg>,
    #[serde(default)]
    pub backed_up: Vec<LegacyBackedUpFile>,
    #[serde(default)]
    pub payloads: BTreeMap<String, LegacyPayloadHash>,
    #[serde(default)]
    pub created: Vec<LegacyCreatedFile>,
    #[serde(default)]
    pub archives: Vec<serde_json::Value>,
    #[serde(default)]
    pub loose: Vec<serde_json::Value>,
}

impl LegacyManifest {
    pub fn mode(&self) -> CoreResult<LegacyMode> {
        parse_mode(&self.mode)
    }

    /// Installed style id; older v0.1 manifests omitted `style` and default to `full`.
    pub fn style_id(&self) -> String {
        self.style.clone().unwrap_or_else(|| "full".to_string())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LegacyInstallInfo {
    pub tool: String,
    pub mode: LegacyMode,
    pub style: Option<String>,
    pub package_version: Option<String>,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LegacyConfigAction {
    LeftOriginal,
    RestoredOriginal,
    StrippedMarker { removed: usize },
    UnchangedNoMarker,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LegacyRestoreReport {
    pub outcome: RestoreOutcome,
    pub kept_backup: bool,
    pub removed_files: Vec<String>,
    pub kept_files: Vec<String>,
    pub config_action: LegacyConfigAction,
    pub removed_backup: bool,
}

pub fn legacy_backup_dir(game_dir: &Path) -> PathBuf {
    game_dir.join(LEGACY_BACKUP_DIR)
}

pub fn legacy_manifest_path(game_dir: &Path) -> PathBuf {
    legacy_backup_dir(game_dir).join(MANIFEST_FILE)
}

pub fn legacy_backup_present(game_dir: &Path) -> bool {
    fs::symlink_metadata(legacy_backup_dir(game_dir)).is_ok()
}

fn parse_mode(value: &str) -> CoreResult<LegacyMode> {
    match value {
        "overlay" => Ok(LegacyMode::Overlay),
        "archive" => Ok(LegacyMode::Archive),
        other => Err(damaged(format!("unknown legacy install mode: {other:?}"))),
    }
}

fn validate_rel(field: &str, value: &str) -> CoreResult<()> {
    if !is_safe_posix_rel_path(value) {
        return Err(damaged(format!(
            "legacy manifest {field} is not a safe relative path: {value:?}"
        )));
    }
    Ok(())
}

fn validate_sha(field: &str, value: &str) -> CoreResult<()> {
    if !is_sha256_hex(value) {
        return Err(damaged(format!(
            "legacy manifest {field} is not a valid sha256: {value:?}"
        )));
    }
    Ok(())
}

pub fn validate_legacy_manifest(manifest: &LegacyManifest) -> CoreResult<()> {
    if let Some(version) = manifest.manifest_version {
        if version != 1 {
            return Err(damaged(format!(
                "unsupported legacy manifest_version {version}"
            )));
        }
    }
    if !LEGACY_TOOLS.contains(&manifest.tool.as_str()) {
        return Err(damaged(format!(
            "unknown legacy manifest tool: {:?}",
            manifest.tool
        )));
    }
    parse_mode(&manifest.mode)?;
    if let Some(style) = &manifest.style {
        if !is_safe_file_name(style) {
            return Err(damaged(format!(
                "legacy manifest style is not a safe id: {style:?}"
            )));
        }
    }
    if let Some(archcfg) = &manifest.archcfg {
        validate_rel("archcfg.path", &archcfg.path)?;
        validate_sha("archcfg.original_sha256", &archcfg.original_sha256)?;
        if let Some(installed) = &archcfg.installed_sha256 {
            validate_sha("archcfg.installed_sha256", installed)?;
        }
    }
    for item in &manifest.backed_up {
        validate_rel("backed_up.path", &item.path)?;
        validate_rel("backed_up.backup", &item.backup)?;
        validate_sha("backed_up.sha256", &item.sha256)?;
    }
    for item in &manifest.created {
        validate_rel("created.path", &item.path)?;
        validate_sha("created.sha256", &item.sha256)?;
        if let Some(payload) = &item.payload {
            if !is_safe_file_name(payload) {
                return Err(damaged(format!(
                    "legacy manifest created.payload is not a safe file name: {payload:?}"
                )));
            }
        }
    }
    Ok(())
}

fn check_legacy_backup_dir(backup_dir: &Path) -> CoreResult<bool> {
    match fs::symlink_metadata(backup_dir) {
        Ok(metadata) if metadata.file_type().is_dir() => Ok(true),
        Ok(_) => Err(damaged(format!(
            "legacy backup path {} is not a real directory",
            backup_dir.display()
        ))),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(damaged(format!(
            "legacy backup path {} is unreadable: {error}",
            backup_dir.display()
        ))),
    }
}

fn check_regular_manifest(path: &Path) -> CoreResult<bool> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_file() => Ok(true),
        Ok(_) => Err(damaged(format!(
            "legacy manifest {} is not a regular file",
            path.display()
        ))),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(damaged(format!(
            "legacy manifest {} is unreadable: {error}",
            path.display()
        ))),
    }
}

/// Parse and validate the legacy manifest; `Ok(None)` when `manifest.json` is absent.
pub fn load_legacy_manifest(game_dir: &Path) -> CoreResult<Option<LegacyManifest>> {
    let backup_dir = legacy_backup_dir(game_dir);
    if !check_legacy_backup_dir(&backup_dir)? {
        return Ok(None);
    }
    let path = legacy_manifest_path(game_dir);
    if !check_regular_manifest(&path)? {
        return Ok(None);
    }
    let bytes = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => {
            return Err(damaged(format!(
                "legacy manifest {} is unreadable: {error}",
                path.display()
            )));
        }
    };
    let manifest: LegacyManifest = serde_json::from_slice(&bytes).map_err(|error| {
        damaged(format!(
            "legacy manifest {} is corrupt: {error}",
            path.display()
        ))
    })?;
    validate_legacy_manifest(&manifest)?;
    Ok(Some(manifest))
}

/// Raw legacy manifest JSON for archive-mode tooling (A11).
pub fn load_legacy_manifest_raw(game_dir: &Path) -> CoreResult<Option<serde_json::Value>> {
    let backup_dir = legacy_backup_dir(game_dir);
    if !check_legacy_backup_dir(&backup_dir)? {
        return Ok(None);
    }
    let path = legacy_manifest_path(game_dir);
    if !check_regular_manifest(&path)? {
        return Ok(None);
    }
    let bytes = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => {
            return Err(damaged(format!(
                "legacy manifest {} is unreadable: {error}",
                path.display()
            )));
        }
    };
    let value: serde_json::Value = serde_json::from_slice(&bytes).map_err(|error| {
        damaged(format!(
            "legacy manifest {} is corrupt: {error}",
            path.display()
        ))
    })?;
    Ok(Some(value))
}

/// Detect a valid legacy installation. Returns `Ok(None)` when no manifest exists.
pub fn detect_legacy(game_dir: &Path) -> CoreResult<Option<LegacyInstallInfo>> {
    let Some(manifest) = load_legacy_manifest(game_dir)? else {
        return Ok(None);
    };
    Ok(Some(LegacyInstallInfo {
        tool: manifest.tool.clone(),
        mode: manifest.mode()?,
        style: Some(manifest.style_id()),
        package_version: manifest.package_version.clone(),
        created_at: manifest.created_at.clone(),
    }))
}

fn collect_ancestors(game_dir: &Path, rel: &str) -> Vec<PathBuf> {
    let parts: Vec<&str> = rel.split('/').collect();
    if parts.len() <= 1 {
        return Vec::new();
    }
    let mut out = Vec::new();
    let mut current = game_dir.to_path_buf();
    for part in &parts[..parts.len() - 1] {
        current.push(part);
        out.push(current.clone());
    }
    out
}

fn write_verified(path: &Path, bytes: &[u8]) -> CoreResult<()> {
    atomic_write_bytes(path, bytes)
        .map_err(|error| CoreError::restore_failed(format!("write {}: {error}", path.display())))?;
    let written = fs::read(path)
        .map_err(|error| CoreError::restore_failed(format!("read {}: {error}", path.display())))?;
    if written != bytes {
        return Err(CoreError::restore_failed(format!(
            "verification failed after writing {}",
            path.display()
        )));
    }
    Ok(())
}

fn verify_legacy_backup(backup_dir: &Path, manifest: &LegacyManifest) -> CoreResult<()> {
    let mut problems = Vec::new();
    for item in &manifest.backed_up {
        let path = match safe_game_file_path(backup_dir, &item.backup) {
            Ok(path) if path_is_within(backup_dir, &path) => path,
            Ok(_) => {
                problems.push(format!(
                    "legacy backup path escapes backup dir: {}",
                    item.backup
                ));
                continue;
            }
            Err(error) => {
                problems.push(error.detail().to_string());
                continue;
            }
        };
        let metadata = match fs::symlink_metadata(&path) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                problems.push(format!("backup file missing: {}", path.display()));
                continue;
            }
            Err(error) => {
                problems.push(format!(
                    "backup file unreadable: {} ({error})",
                    path.display()
                ));
                continue;
            }
        };
        if !metadata.file_type().is_file() {
            problems.push(format!(
                "backup path is not a regular file: {}",
                path.display()
            ));
            continue;
        }
        if let Some(size) = item.size {
            if metadata.len() != size {
                problems.push(format!(
                    "backup file size mismatch: {} (expected {size}, found {})",
                    item.path,
                    metadata.len()
                ));
            }
        }
        match sha256_file(&path) {
            Ok(actual) if actual.eq_ignore_ascii_case(&item.sha256) => {}
            Ok(actual) => problems.push(format!(
                "backup file hash mismatch: {} (expected {}, found {actual})",
                item.path, item.sha256
            )),
            Err(error) => problems.push(format!(
                "backup file unreadable: {} ({})",
                path.display(),
                error.detail()
            )),
        }
    }
    if problems.is_empty() {
        Ok(())
    } else {
        Err(damaged(format!(
            "legacy backup files failed verification: {}",
            problems.join("; ")
        )))
    }
}

/// Restore a legacy overlay installation using legacy restore semantics.
pub fn restore_legacy_overlay(game_dir: &Path) -> CoreResult<LegacyRestoreReport> {
    let backup_dir = legacy_backup_dir(game_dir);
    check_legacy_backup_dir(&backup_dir)?;
    let Some(manifest) = load_legacy_manifest(game_dir)? else {
        if fs::symlink_metadata(&backup_dir).is_ok() {
            return Err(damaged(format!(
                "legacy backup folder {} exists without manifest.json",
                backup_dir.display()
            )));
        }
        return Err(CoreError::backup_missing(format!(
            "legacy backup manifest is missing at {}",
            legacy_manifest_path(game_dir).display()
        )));
    };
    if manifest.mode()? != LegacyMode::Overlay {
        return Err(CoreError::restore_refused(
            "legacy installation is in archive mode; restore it with archive mode",
        ));
    }
    let archcfg = manifest
        .archcfg
        .as_ref()
        .ok_or_else(|| damaged("legacy manifest has no archcfg record"))?;
    verify_legacy_backup(&backup_dir, &manifest)?;

    let original_path = if let Some(entry) = manifest
        .backed_up
        .iter()
        .find(|item| item.path == archcfg.path)
    {
        let path = safe_game_file_path(&backup_dir, &entry.backup)
            .map_err(|error| damaged(format!("legacy backup path: {}", error.detail())))?;
        if !path_is_within(&backup_dir, &path) {
            return Err(damaged("legacy backup path escapes backup directory"));
        }
        path
    } else {
        let fallback_rel = format!("files/{}", archcfg.path);
        if !is_safe_posix_rel_path(&fallback_rel) {
            return Err(damaged("legacy archcfg path is unsafe"));
        }
        let path = safe_game_file_path(&backup_dir, &fallback_rel)
            .map_err(|error| damaged(format!("legacy backup path: {}", error.detail())))?;
        if !path_is_within(&backup_dir, &path) {
            return Err(damaged("legacy backup path escapes backup directory"));
        }
        path
    };
    let original = fs::read(&original_path).map_err(|error| {
        damaged(format!(
            "legacy backup default.archcfg unreadable at {}: {error}",
            original_path.display()
        ))
    })?;
    if sha256_bytes(&original) != archcfg.original_sha256
        || archcfg
            .original_size
            .is_some_and(|size| size != original.len() as u64)
    {
        return Err(damaged(
            "legacy backup default.archcfg does not match manifest sha256/size",
        ));
    }

    let archcfg_path = safe_game_file_path(game_dir, &archcfg.path)
        .map_err(|error| damaged(format!("legacy archcfg path: {}", error.detail())))?;
    // Reject unsafe/symlinked overlay paths before touching config or deleting anything.
    for item in &manifest.created {
        if !is_safe_posix_rel_path(&item.path) {
            return Err(damaged(format!(
                "legacy manifest created path is unsafe: {:?}",
                item.path
            )));
        }
        safe_game_file_path(game_dir, &item.path).map_err(|error| {
            damaged(format!("legacy created path is unsafe: {}", error.detail()))
        })?;
    }
    let metadata = fs::symlink_metadata(&archcfg_path).map_err(|_| {
        CoreError::restore_refused(format!(
            "{} is missing; cannot restore safely",
            archcfg.path
        ))
    })?;
    if !metadata.file_type().is_file() {
        return Err(CoreError::restore_refused(format!(
            "{} is not a regular file; cannot restore safely",
            archcfg.path
        )));
    }
    let current = fs::read(&archcfg_path)
        .map_err(|error| CoreError::restore_failed(format!("read {}: {error}", archcfg.path)))?;
    let current_sha = sha256_bytes(&current);
    let original_sha = archcfg.original_sha256.clone();
    let kept_backup;
    let config_action;
    if current_sha == original_sha {
        config_action = LegacyConfigAction::LeftOriginal;
        kept_backup = false;
    } else if archcfg
        .installed_sha256
        .as_deref()
        .is_some_and(|installed| current_sha == installed)
    {
        write_verified(&archcfg_path, &original)?;
        config_action = LegacyConfigAction::RestoredOriginal;
        kept_backup = false;
    } else {
        let (stripped, removed) = strip_marker_lines(&current);
        if removed > 0 {
            write_verified(&archcfg_path, &stripped)?;
            config_action = LegacyConfigAction::StrippedMarker { removed };
        } else {
            config_action = LegacyConfigAction::UnchangedNoMarker;
        }
        let after = fs::read(&archcfg_path).map_err(|error| {
            CoreError::restore_failed(format!("read {}: {error}", archcfg.path))
        })?;
        kept_backup = sha256_bytes(&after) != original_sha;
    }
    if !kept_backup {
        let after = fs::read(&archcfg_path).map_err(|error| {
            CoreError::restore_failed(format!("read {}: {error}", archcfg.path))
        })?;
        if sha256_bytes(&after) != original_sha {
            return Err(CoreError::restore_failed(
                "restore verification failed: default.archcfg does not match original",
            ));
        }
    }

    let mut removed_files = Vec::new();
    let mut kept_files = Vec::new();
    let mut cleanup_dirs = Vec::new();
    for item in &manifest.created {
        if !is_safe_posix_rel_path(&item.path) {
            return Err(damaged(format!(
                "legacy manifest created path is unsafe: {:?}",
                item.path
            )));
        }
        cleanup_dirs.extend(collect_ancestors(game_dir, &item.path));
        let dest = safe_game_file_path(game_dir, &item.path)
            .map_err(|error| damaged(format!("legacy created path: {}", error.detail())))?;
        let metadata = match fs::symlink_metadata(&dest) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => {
                return Err(CoreError::restore_failed(format!(
                    "cannot inspect {}: {error}",
                    dest.display()
                )));
            }
        };
        if metadata.file_type().is_file() {
            let sha = sha256_file(&dest).map_err(|error| {
                CoreError::restore_failed(format!("hash {}: {}", dest.display(), error.detail()))
            })?;
            if sha.eq_ignore_ascii_case(&item.sha256) {
                fs::remove_file(&dest).map_err(|error| {
                    CoreError::restore_failed(format!("remove {}: {error}", dest.display()))
                })?;
                removed_files.push(item.path.clone());
            } else {
                kept_files.push(item.path.clone());
            }
        } else {
            kept_files.push(item.path.clone());
        }
    }
    remove_empty_dirs_bottom_up(cleanup_dirs);

    if kept_backup {
        return Ok(LegacyRestoreReport {
            outcome: RestoreOutcome::Partial,
            kept_backup: true,
            removed_files,
            kept_files,
            config_action,
            removed_backup: false,
        });
    }
    fs::remove_dir_all(&backup_dir).map_err(|error| {
        CoreError::restore_failed(format!(
            "failed to remove legacy backup dir {}: {error}",
            backup_dir.display()
        ))
    })?;
    if backup_dir.exists() {
        return Err(CoreError::restore_failed(format!(
            "legacy backup dir still exists after removal: {}",
            backup_dir.display()
        )));
    }
    Ok(LegacyRestoreReport {
        outcome: RestoreOutcome::Restored,
        kept_backup: false,
        removed_files,
        kept_files,
        config_action,
        removed_backup: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_mode_accepts_known_modes() {
        assert_eq!(parse_mode("overlay").unwrap(), LegacyMode::Overlay);
        assert_eq!(parse_mode("archive").unwrap(), LegacyMode::Archive);
        assert_eq!(parse_mode("other").unwrap_err().code(), "BACKUP_DAMAGED");
    }
}
