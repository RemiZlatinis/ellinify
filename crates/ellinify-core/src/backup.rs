use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;

use crate::config::{BACKUP_DIR, BACKUP_FILES_DIR, MANIFEST_FILE, OVERLAY_DIR};
use crate::error::{CoreError, CoreResult};
use crate::fsutil::{
    atomic_write_bytes, path_is_within, safe_game_file_path, sha256_bytes, sha256_file,
};
use crate::types::{
    is_safe_file_name, is_safe_posix_rel_path, is_sha256_hex, ArchiveRecord, BackedUpFile,
    BackupManifest, CreatedFile, LooseFileRecord,
};

pub const MANIFEST_VERSION: u32 = 1;
pub const TOOL_NAME: &str = "ellinify";

fn damaged(detail: impl Into<String>) -> CoreError {
    CoreError::backup_damaged(detail)
}

pub fn backup_dir(game_dir: &Path) -> PathBuf {
    game_dir.join(BACKUP_DIR)
}

pub fn manifest_path(backup_dir: &Path) -> PathBuf {
    backup_dir.join(MANIFEST_FILE)
}

/// Relative backup path recorded in the manifest (e.g. `files/x64/default.archcfg`).
pub fn backup_rel_for(rel: &str) -> String {
    format!("{BACKUP_FILES_DIR}/{rel}")
}

/// Resolve a manifest `backup` path (e.g. `files/x64/default.archcfg`) inside the backup dir.
pub fn backup_path_for(backup_dir: &Path, backup_rel: &str) -> CoreResult<PathBuf> {
    if !is_safe_posix_rel_path(backup_rel) {
        return Err(damaged(format!(
            "unsafe backup path in manifest: {backup_rel:?}"
        )));
    }
    let path = safe_game_file_path(backup_dir, backup_rel).map_err(|error| {
        damaged(format!(
            "unsafe backup path in manifest: {}",
            error.detail()
        ))
    })?;
    if !path_is_within(backup_dir, &path) {
        return Err(damaged(format!(
            "backup path escapes backup directory: {backup_rel:?}"
        )));
    }
    Ok(path)
}

fn check_backup_dir(backup_dir: &Path) -> CoreResult<bool> {
    match fs::symlink_metadata(backup_dir) {
        Ok(metadata) if metadata.file_type().is_dir() => Ok(true),
        Ok(_) => Err(damaged(format!(
            "backup path {} is not a real directory",
            backup_dir.display()
        ))),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(damaged(format!(
            "backup path {} is unreadable: {error}",
            backup_dir.display()
        ))),
    }
}

fn validate_rel_path(field: &str, value: &str) -> CoreResult<()> {
    if !is_safe_posix_rel_path(value) {
        return Err(damaged(format!(
            "manifest {field} is not a safe relative path: {value:?}"
        )));
    }
    Ok(())
}

fn validate_sha(field: &str, value: &str) -> CoreResult<()> {
    if !is_sha256_hex(value) {
        return Err(damaged(format!(
            "manifest {field} is not a valid sha256: {value:?}"
        )));
    }
    Ok(())
}

fn validate_backup_rel(field: &str, value: &str) -> CoreResult<()> {
    validate_rel_path(field, value)?;
    if !value.starts_with(&format!("{BACKUP_FILES_DIR}/")) {
        return Err(damaged(format!(
            "manifest {field} must live under {BACKUP_FILES_DIR}/: {value:?}"
        )));
    }
    Ok(())
}

/// Archive-internal entry paths use the archive's own separator (`\` in LTAR),
/// so they are not POSIX filesystem paths. They must still stay relative and
/// free of traversal components.
fn validate_archive_entry_path(field: &str, value: &str) -> CoreResult<()> {
    let bad = |detail: &str| damaged(format!("manifest {field} {detail}: {value:?}"));
    if value.is_empty() {
        return Err(bad("is empty"));
    }
    if value.contains('\0') || value.contains('\r') || value.contains('\n') {
        return Err(bad("contains control characters"));
    }
    let bytes = value.as_bytes();
    if bytes[0] == b'/' || bytes[0] == b'\\' {
        return Err(bad("is absolute"));
    }
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err(bad("has a drive prefix"));
    }
    for component in value.split(['/', '\\']) {
        if component == ".." {
            return Err(bad("contains a parent component"));
        }
        if component.is_empty() {
            return Err(bad("contains an empty path component"));
        }
    }
    Ok(())
}

fn validate_archive_record(record: &ArchiveRecord) -> CoreResult<()> {
    validate_rel_path("archives.path", &record.path)?;
    validate_backup_rel("archives.backup", &record.backup)?;
    validate_sha("archives.original_sha256", &record.original_sha256)?;
    validate_sha("archives.installed_sha256", &record.installed_sha256)?;
    for entry in &record.entries {
        validate_archive_entry_path("archives.entries.path", &entry.path)?;
        validate_sha("archives.entries.original_sha256", &entry.original_sha256)?;
        validate_sha("archives.entries.installed_sha256", &entry.installed_sha256)?;
    }
    Ok(())
}

fn validate_loose_record(record: &LooseFileRecord) -> CoreResult<()> {
    validate_rel_path("loose.path", &record.path)?;
    validate_backup_rel("loose.backup", &record.backup)?;
    validate_sha("loose.original_sha256", &record.original_sha256)?;
    validate_sha("loose.installed_sha256", &record.installed_sha256)?;
    if !is_safe_file_name(&record.payload) {
        return Err(damaged(format!(
            "manifest loose.payload is not a safe file name: {:?}",
            record.payload
        )));
    }
    Ok(())
}

/// Validate internal consistency and path safety of a manifest.
pub fn validate_manifest(manifest: &BackupManifest) -> CoreResult<()> {
    if manifest.manifest_version != MANIFEST_VERSION {
        return Err(damaged(format!(
            "unsupported manifest_version {}; expected {MANIFEST_VERSION}",
            manifest.manifest_version
        )));
    }
    if manifest.tool != TOOL_NAME {
        return Err(damaged(format!(
            "unexpected manifest tool {:?}; expected {TOOL_NAME:?}",
            manifest.tool
        )));
    }
    if manifest.game_id.is_empty() || manifest.mod_id.is_empty() {
        return Err(damaged("manifest game_id/mod_id must not be empty"));
    }
    if manifest.mod_version.is_empty() {
        return Err(damaged("manifest mod_version must not be empty"));
    }
    if let Some(style) = &manifest.style {
        if !is_safe_file_name(style) {
            return Err(damaged(format!(
                "manifest style is not a safe style id: {style:?}"
            )));
        }
    }
    if let Some(archcfg) = &manifest.archcfg {
        validate_rel_path("archcfg.path", &archcfg.path)?;
        if archcfg.line.is_empty() || archcfg.line.contains('\r') || archcfg.line.contains('\n') {
            return Err(damaged(
                "manifest archcfg.line must be a single non-empty line",
            ));
        }
        validate_sha("archcfg.original_sha256", &archcfg.original_sha256)?;
        validate_sha("archcfg.installed_sha256", &archcfg.installed_sha256)?;
    }
    let mut backed_up_paths = BTreeSet::new();
    for item in &manifest.backed_up {
        validate_rel_path("backed_up.path", &item.path)?;
        validate_backup_rel("backed_up.backup", &item.backup)?;
        validate_sha("backed_up.sha256", &item.sha256)?;
        if !backed_up_paths.insert(item.path.clone()) {
            return Err(damaged(format!(
                "manifest backed_up contains duplicate path: {:?}",
                item.path
            )));
        }
    }
    for (name, hash) in &manifest.payloads {
        if !is_safe_file_name(name) {
            return Err(damaged(format!(
                "manifest payloads key is not a safe file name: {name:?}"
            )));
        }
        validate_sha("payloads.sha256", &hash.sha256)?;
    }
    let mut created_paths = BTreeSet::new();
    for item in &manifest.created {
        validate_rel_path("created.path", &item.path)?;
        // Restore deletes created files whose hash matches, so they must
        // never point outside the overlay the app created them in.
        if !item.path.starts_with(&format!("{OVERLAY_DIR}/")) {
            return Err(damaged(format!(
                "manifest created.path must live under {OVERLAY_DIR}/: {:?}",
                item.path
            )));
        }
        validate_sha("created.sha256", &item.sha256)?;
        if !is_safe_file_name(&item.payload) {
            return Err(damaged(format!(
                "manifest created.payload is not a safe file name: {:?}",
                item.payload
            )));
        }
        if !created_paths.insert(item.path.clone()) {
            return Err(damaged(format!(
                "manifest created contains duplicate path: {:?}",
                item.path
            )));
        }
    }
    for record in &manifest.archives {
        validate_archive_record(record)?;
    }
    for record in &manifest.loose {
        validate_loose_record(record)?;
    }
    Ok(())
}

/// Load the manifest if `manifest.json` exists; `Ok(None)` when the file is absent.
pub fn try_load_manifest(backup_dir: &Path) -> CoreResult<Option<BackupManifest>> {
    if !check_backup_dir(backup_dir)? {
        return Ok(None);
    }
    let path = manifest_path(backup_dir);
    let metadata = match fs::symlink_metadata(&path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => {
            return Err(damaged(format!(
                "backup manifest {} is unreadable: {error}",
                path.display()
            )));
        }
    };
    if !metadata.file_type().is_file() {
        return Err(damaged(format!(
            "backup manifest {} is not a regular file",
            path.display()
        )));
    }
    let bytes = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => {
            return Err(damaged(format!(
                "backup manifest {} is unreadable: {error}",
                path.display()
            )));
        }
    };
    let manifest: BackupManifest = serde_json::from_slice(&bytes).map_err(|error| {
        damaged(format!(
            "backup manifest {} is corrupt: {error}",
            path.display()
        ))
    })?;
    validate_manifest(&manifest)?;
    Ok(Some(manifest))
}

/// Load and validate the manifest; missing manifest maps to `BACKUP_MISSING`.
pub fn load_manifest(backup_dir: &Path) -> CoreResult<BackupManifest> {
    match try_load_manifest(backup_dir)? {
        Some(manifest) => Ok(manifest),
        None => Err(CoreError::backup_missing(format!(
            "backup manifest is missing at {}",
            manifest_path(backup_dir).display()
        ))),
    }
}

/// Atomically save the manifest with a fresh `updated_at`.
pub fn save_manifest(backup_dir: &Path, manifest: &mut BackupManifest) -> CoreResult<()> {
    check_backup_dir(backup_dir)?;
    manifest.updated_at = Utc::now();
    validate_manifest(manifest)?;
    let mut bytes = serde_json::to_vec_pretty(manifest)
        .map_err(|error| CoreError::internal(format!("serialize backup manifest: {error}")))?;
    bytes.push(b'\n');
    atomic_write_bytes(manifest_path(backup_dir), &bytes)
}

/// Write a game file backup under `files/<rel>` and return its manifest record.
pub fn write_backup_file(backup_dir: &Path, rel: &str, bytes: &[u8]) -> CoreResult<BackedUpFile> {
    check_backup_dir(backup_dir)?;
    if !is_safe_posix_rel_path(rel) {
        return Err(damaged(format!("unsafe backup source path: {rel:?}")));
    }
    let backup_rel = backup_rel_for(rel);
    let path = backup_path_for(backup_dir, &backup_rel)?;
    atomic_write_bytes(&path, bytes)?;
    let written = fs::read(&path).map_err(|error| {
        damaged(format!(
            "failed to read back backup file {}: {error}",
            path.display()
        ))
    })?;
    if written != bytes {
        return Err(damaged(format!(
            "backup verification failed for {}",
            path.display()
        )));
    }
    Ok(BackedUpFile {
        path: rel.to_string(),
        backup: backup_rel,
        sha256: sha256_bytes(bytes),
        size: bytes.len() as u64,
    })
}

/// Check every backed-up file exists, is a regular file, and matches its recorded hash/size.
pub fn verify_backup_files(backup_dir: &Path, manifest: &BackupManifest) -> Vec<String> {
    let mut problems = Vec::new();
    for item in &manifest.backed_up {
        let path = match backup_path_for(backup_dir, &item.backup) {
            Ok(path) => path,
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
        if metadata.len() != item.size {
            problems.push(format!(
                "backup file size mismatch: {} (expected {}, found {})",
                item.path,
                item.size,
                metadata.len()
            ));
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
    problems
}

/// Return `BACKUP_DAMAGED` if any backed-up file fails verification.
pub fn verify_backup(backup_dir: &Path, manifest: &BackupManifest) -> CoreResult<()> {
    let problems = verify_backup_files(backup_dir, manifest);
    if problems.is_empty() {
        Ok(())
    } else {
        Err(damaged(format!(
            "backup files failed verification: {}",
            problems.join("; ")
        )))
    }
}

pub fn find_backup_entry<'a>(manifest: &'a BackupManifest, path: &str) -> Option<&'a BackedUpFile> {
    manifest.backed_up.iter().find(|item| item.path == path)
}

pub fn find_created_entry<'a>(manifest: &'a BackupManifest, path: &str) -> Option<&'a CreatedFile> {
    manifest.created.iter().find(|item| item.path == path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::ARCHCFG_REL;
    use crate::types::{ArchCfgBackup, ArchCfgStrategy, ManifestStatus, PayloadHash, RecipeKind};
    use std::collections::BTreeMap;

    fn sample_manifest() -> BackupManifest {
        BackupManifest {
            manifest_version: MANIFEST_VERSION,
            tool: TOOL_NAME.to_string(),
            app_version: "0.1.0".to_string(),
            game_id: "shadow-of-mordor-goty".to_string(),
            mod_id: "greek-el".to_string(),
            mod_version: "0.1.0".to_string(),
            recipe_kind: RecipeKind::Overlay,
            style: Some("full".to_string()),
            status: ManifestStatus::Installed,
            created_at: Utc::now(),
            updated_at: Utc::now(),
            game_dir: "/games/som".to_string(),
            archcfg: Some(ArchCfgBackup {
                path: ARCHCFG_REL.to_string(),
                line: "..\\el_overlay".to_string(),
                original_sha256: "a".repeat(64),
                original_size: 3,
                installed_sha256: "b".repeat(64),
                installed_size: 4,
                strategy: ArchCfgStrategy::AppendEnd,
            }),
            backed_up: vec![BackedUpFile {
                path: ARCHCFG_REL.to_string(),
                backup: backup_rel_for(ARCHCFG_REL),
                sha256: "a".repeat(64),
                size: 3,
            }],
            payloads: BTreeMap::from([(
                "font_latin.embb".to_string(),
                PayloadHash {
                    sha256: "c".repeat(64),
                    size: 5,
                },
            )]),
            created: vec![CreatedFile {
                path: "el_overlay/interface/bundles/gfx/font_latin.embb".to_string(),
                payload: "font_latin.embb".to_string(),
                sha256: "c".repeat(64),
                size: 5,
            }],
            archives: vec![],
            loose: vec![],
        }
    }

    #[test]
    fn manifest_roundtrip_and_updated_at() {
        let dir = tempfile::tempdir().unwrap();
        let bdir = backup_dir(dir.path());
        let mut manifest = sample_manifest();
        let before = manifest.updated_at;
        save_manifest(&bdir, &mut manifest).unwrap();
        assert!(manifest.updated_at >= before);
        let loaded = load_manifest(&bdir).unwrap();
        assert_eq!(loaded, manifest);
        assert!(try_load_manifest(&bdir).unwrap().is_some());
    }

    #[test]
    fn missing_and_corrupt_manifest_codes() {
        let dir = tempfile::tempdir().unwrap();
        let bdir = backup_dir(dir.path());
        assert!(try_load_manifest(&bdir).unwrap().is_none());
        assert_eq!(load_manifest(&bdir).unwrap_err().code(), "BACKUP_MISSING");
        fs::create_dir_all(&bdir).unwrap();
        fs::write(manifest_path(&bdir), b"{not json").unwrap();
        assert_eq!(
            try_load_manifest(&bdir).unwrap_err().code(),
            "BACKUP_DAMAGED"
        );
    }

    #[test]
    fn unsafe_manifest_paths_are_rejected() {
        let mut manifest = sample_manifest();
        manifest.created[0].path = "../escape.bin".to_string();
        assert_eq!(
            validate_manifest(&manifest).unwrap_err().code(),
            "BACKUP_DAMAGED"
        );
        let mut manifest = sample_manifest();
        manifest.backed_up[0].backup = "../outside".to_string();
        assert_eq!(
            validate_manifest(&manifest).unwrap_err().code(),
            "BACKUP_DAMAGED"
        );
        let mut manifest = sample_manifest();
        manifest.backed_up[0].backup = "other/x64/default.archcfg".to_string();
        assert_eq!(
            validate_manifest(&manifest).unwrap_err().code(),
            "BACKUP_DAMAGED"
        );
    }

    #[test]
    fn backup_file_write_and_verify() {
        let dir = tempfile::tempdir().unwrap();
        let bdir = backup_dir(dir.path());
        let entry = write_backup_file(&bdir, "x64/default.archcfg", b"abc").unwrap();
        assert_eq!(entry.backup, "files/x64/default.archcfg");
        assert_eq!(entry.sha256, sha256_bytes(b"abc"));
        let mut manifest = sample_manifest();
        manifest.backed_up = vec![entry];
        verify_backup(&bdir, &manifest).unwrap();

        fs::write(
            backup_path_for(&bdir, "files/x64/default.archcfg").unwrap(),
            b"tampered",
        )
        .unwrap();
        let problems = verify_backup_files(&bdir, &manifest);
        assert!(!problems.is_empty());
        assert_eq!(
            verify_backup(&bdir, &manifest).unwrap_err().code(),
            "BACKUP_DAMAGED"
        );
    }
}
