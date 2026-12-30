use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};

use chrono::Utc;
use sha2::{Digest, Sha256};
use walkdir::WalkDir;

use crate::backup;
use crate::catalog::resolve_recipe_style;
use crate::config::{
    APP_VERSION, BACKUP_DIR, BACKUP_FILES_DIR, LEGACY_BACKUP_DIR, MANIFEST_FILE, OVERLAY_DIR,
};
use crate::error::{CoreError, CoreResult};
use crate::fsutil::{
    atomic_write_bytes, display_path, path_is_within, safe_game_file_path, safe_join, sha256_bytes,
    sha256_file, unique_temp_suffix, write_probe_writable,
};
use crate::hashcache::HashCache;
use crate::ltar05;
use crate::types::{
    ArchiveEntryRecord, ArchiveRecord, BackedUpFile, BackupManifest, BuiltGame, BuiltMod,
    CheckItem, CheckItemStatus, CheckReport, CompatArchiveKind, CompatArchiveMode, InstallMode,
    InstallStatus, LooseFileRecord, ManifestStatus, PayloadHash, RecipeKind, RecipeStyle,
    RestoreOutcome,
};

pub const ARCHIVE_TARGET_FILES: &[&str] = &[
    "globalresources_en.embb",
    "globalresources_en.bndlxml05",
    "font_latin.embb",
    "font_latin.bndlxml05",
];

pub const ARCHIVE_LOOSE_FILES: &[(&str, &str)] = &[
    (
        "game/globalbundles/globalresources_en.embb",
        "globalresources_en.embb",
    ),
    (
        "game/globalbundles/globalresources_en.bndlxml05",
        "globalresources_en.bndlxml05",
    ),
    (
        "game/interface/bundles/gfx/font_latin.embb",
        "font_latin.embb",
    ),
    (
        "game/interface/bundles/gfx/font_latin.bndlxml05",
        "font_latin.bndlxml05",
    ),
];

const REQUIRED_EMBB_ASSETS: [&str; 2] = ["globalresources_en.embb", "font_latin.embb"];

const SUPPORTED_ARCHIVE_PAYLOAD_FILES: &[&str] = &[
    "globalresources_en.embb",
    "globalresources_en.bndlxml05",
    "globalresources_en.subtitles.embb",
    "globalresources_en.subtitles.bndlxml05",
    "font_latin.embb",
    "font_latin.bndlxml05",
];
const BACKEND_NAME: &str = "rust-ltar05";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ArchiveCheckMode {
    /// Metadata-only checks used for library state; avoids hashing multi-GB archives.
    Fast,
    /// Full SHA-256 verification of backups, archives and loose files.
    Full,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PatchArchiveSummary {
    pub path: String,
    pub entries: Vec<String>,
    pub backend: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArchiveInstallReport {
    pub game_id: String,
    pub mod_id: String,
    pub mod_version: String,
    pub already_installed: bool,
    pub patched_archives: Vec<PatchArchiveSummary>,
    pub replaced_loose: Vec<String>,
    pub payload_files: Vec<String>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArchiveRestoreReport {
    pub outcome: RestoreOutcome,
    pub restored_files: Vec<String>,
    pub already_original: Vec<String>,
    pub kept_backup: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArchiveStateReport {
    pub status: InstallStatus,
    pub mode: Option<InstallMode>,
    pub installed_mod_id: Option<String>,
    pub installed_version: Option<String>,
    pub installed_at: Option<String>,
    pub installed_style: Option<String>,
    pub check: Option<CheckReport>,
}

#[derive(Debug, Clone)]
struct LoadedPayload {
    bytes: Vec<u8>,
    sha256: String,
    size: u64,
}

struct PlannedArchive {
    path: PathBuf,
    rel: String,
    tables: ltar05::LtarTables,
    hits: Vec<(usize, String)>,
}

struct PlannedLoose {
    path: PathBuf,
    rel: String,
    target: String,
    payload: String,
}

struct ScanResult {
    plan_archives: Vec<PlannedArchive>,
    plan_loose: Vec<PlannedLoose>,
    warnings: Vec<String>,
}

fn relative_posix(root: &Path, path: &Path) -> Option<String> {
    let relative = path.strip_prefix(root).ok()?;
    let mut parts = Vec::new();
    for component in relative.components() {
        match component {
            Component::Normal(value) => parts.push(value.to_str()?.to_string()),
            _ => return None,
        }
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

fn backup_rel_str(rel: &str) -> String {
    format!("{BACKUP_FILES_DIR}/{rel}")
}

fn backup_dir_path(game_dir: &Path) -> PathBuf {
    game_dir.join(BACKUP_DIR)
}

fn manifest_file_path(game_dir: &Path) -> PathBuf {
    backup_dir_path(game_dir).join(MANIFEST_FILE)
}

fn game_dir_string(game_dir: &Path) -> String {
    let canonical = fs::canonicalize(game_dir).unwrap_or_else(|_| game_dir.to_path_buf());
    display_path(canonical)
}

fn recipe_kind_label(kind: RecipeKind) -> &'static str {
    match kind {
        RecipeKind::Overlay => "overlay",
        RecipeKind::Archive => "archive",
    }
}

fn archive_compat_for_style<'a>(
    game: &BuiltGame,
    game_mod: &'a BuiltMod,
    style: &'a RecipeStyle,
) -> CoreResult<&'a CompatArchiveMode> {
    if game_mod.game_id != game.id {
        return Err(CoreError::game_unknown(format!(
            "mod {} belongs to game {}, not {}",
            game_mod.id, game_mod.game_id, game.id
        )));
    }
    let Some(compat) = style.compat_archive_mode.as_ref() else {
        return Err(CoreError::archive_mode_unavailable(format!(
            "mod {} style {} for {} has no archive-mode recipe",
            game_mod.id, style.id, game.id
        )));
    };
    if compat.kind != CompatArchiveKind::SomArchive {
        return Err(CoreError::archive_mode_unavailable(
            "unsupported archive compatibility kind",
        ));
    }
    Ok(compat)
}

fn has_archive_compat(game: &BuiltGame, game_mod: &BuiltMod) -> bool {
    game_mod.game_id == game.id
        && game_mod.recipe.styles.iter().any(|style| {
            style
                .compat_archive_mode
                .as_ref()
                .is_some_and(|compat| compat.kind == CompatArchiveKind::SomArchive)
        })
}

fn resolve_archive_style<'a>(
    game: &BuiltGame,
    game_mod: &'a BuiltMod,
    requested: Option<&str>,
    installed: Option<&str>,
) -> CoreResult<&'a RecipeStyle> {
    let resolved_id = match requested {
        Some(id) => Some(id),
        None => installed.filter(|id| game_mod.recipe.styles.iter().any(|style| style.id == *id)),
    };
    let style = resolve_recipe_style(&game_mod.recipe, resolved_id)?;
    archive_compat_for_style(game, game_mod, style)?;
    Ok(style)
}

fn archive_payload_map(style: &RecipeStyle) -> BTreeMap<String, String> {
    let mut map = BTreeMap::new();
    let strings_payload = style
        .files
        .iter()
        .find(|file| file.dest == "el_overlay/globalbundles/globalresources_en.embb")
        .map(|file| file.payload_file.clone())
        .or_else(|| {
            style
                .files
                .iter()
                .find(|file| {
                    file.payload_file.starts_with("globalresources_en")
                        && file.payload_file.ends_with(".embb")
                })
                .map(|file| file.payload_file.clone())
        });
    if let Some(strings) = strings_payload {
        map.insert("globalresources_en.embb".to_string(), strings.clone());
        if let Some(prefix) = strings.strip_suffix(".embb") {
            map.insert(
                "globalresources_en.bndlxml05".to_string(),
                format!("{prefix}.bndlxml05"),
            );
        }
    }
    map.insert("font_latin.embb".to_string(), "font_latin.embb".to_string());
    map.insert(
        "font_latin.bndlxml05".to_string(),
        "font_latin.bndlxml05".to_string(),
    );
    map
}

fn required_payload_names(compat: &CompatArchiveMode) -> CoreResult<Vec<String>> {
    let mut names: Vec<String> = Vec::new();
    for name in &compat.required_payload_files {
        if !SUPPORTED_ARCHIVE_PAYLOAD_FILES.contains(&name.as_str()) {
            return Err(CoreError::archive_mode_unavailable(format!(
                "unsupported required payload file for archive mode: {name}"
            )));
        }
        if !names.contains(name) {
            names.push(name.clone());
        }
    }
    for must in REQUIRED_EMBB_ASSETS {
        let present = names.iter().any(|name| {
            name == must
                || (must == "globalresources_en.embb"
                    && name == "globalresources_en.subtitles.embb")
        });
        if !present {
            return Err(CoreError::archive_mode_unavailable(format!(
                "archive mode requires payload file {must}"
            )));
        }
    }
    Ok(names)
}

fn desired_manifest_payloads(
    game_mod: &BuiltMod,
    required: &[String],
) -> CoreResult<BTreeMap<String, PayloadHash>> {
    let mut map = BTreeMap::new();
    for name in required {
        let Some(file) = game_mod
            .payload
            .files
            .iter()
            .find(|file| file.name == *name)
        else {
            return Err(CoreError::archive_mode_unavailable(format!(
                "required payload file {name} is not listed in mod payload metadata"
            )));
        };
        map.insert(
            name.clone(),
            PayloadHash {
                sha256: file.sha256.clone(),
                size: file.size,
            },
        );
    }
    Ok(map)
}

fn load_payloads(
    payload_dir: &Path,
    game_mod: &BuiltMod,
    required: &[String],
) -> CoreResult<BTreeMap<String, LoadedPayload>> {
    if !payload_dir.is_dir() {
        return Err(CoreError::payload_extract_failed(format!(
            "payload directory not found: {}",
            payload_dir.display()
        )));
    }
    let mut loaded = BTreeMap::new();
    for name in required {
        let Some(meta) = game_mod
            .payload
            .files
            .iter()
            .find(|file| file.name == *name)
        else {
            return Err(CoreError::archive_mode_unavailable(format!(
                "required payload file {name} is not listed in mod payload metadata"
            )));
        };
        let path = payload_dir.join(name);
        let bytes = match fs::read(&path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Err(CoreError::payload_extract_failed(format!(
                    "payload file missing: {}",
                    path.display()
                )));
            }
            Err(error) => return Err(CoreError::io(path.display(), error)),
        };
        let sha256 = sha256_bytes(&bytes);
        let size = bytes.len() as u64;
        if sha256 != meta.sha256 || size != meta.size {
            return Err(CoreError::payload_hash_mismatch(format!(
                "payload {name}: got sha256 {sha256} ({size} bytes), expected {} ({} bytes)",
                meta.sha256, meta.size
            )));
        }
        loaded.insert(
            name.clone(),
            LoadedPayload {
                bytes,
                sha256,
                size,
            },
        );
    }
    Ok(loaded)
}

fn ensure_real_backup_dir(game_dir: &Path) -> CoreResult<bool> {
    let backup_dir = backup_dir_path(game_dir);
    match fs::symlink_metadata(&backup_dir) {
        Ok(metadata) if metadata.file_type().is_dir() => Ok(true),
        Ok(_) => Err(CoreError::backup_damaged(format!(
            "backup path {} is not a real directory",
            backup_dir.display()
        ))),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(CoreError::backup_damaged(format!(
            "backup path {} is unreadable: {error}",
            backup_dir.display()
        ))),
    }
}

fn read_manifest_strict(game_dir: &Path) -> CoreResult<BackupManifest> {
    if !ensure_real_backup_dir(game_dir)? {
        return Err(CoreError::backup_damaged(format!(
            "backup manifest missing: {}",
            manifest_file_path(game_dir).display()
        )));
    }
    let path = manifest_file_path(game_dir);
    let metadata = match fs::symlink_metadata(&path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Err(CoreError::backup_damaged(format!(
                "backup manifest missing: {}",
                path.display()
            )));
        }
        Err(error) => return Err(CoreError::io(path.display(), error)),
    };
    if !metadata.file_type().is_file() {
        return Err(CoreError::backup_damaged(format!(
            "backup manifest {} is not a regular file",
            path.display()
        )));
    }
    let bytes = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Err(CoreError::backup_damaged(format!(
                "backup manifest missing: {}",
                path.display()
            )));
        }
        Err(error) => return Err(CoreError::io(path.display(), error)),
    };
    let manifest: BackupManifest = serde_json::from_slice(&bytes).map_err(|error| {
        CoreError::backup_damaged(format!("backup manifest is corrupt: {error}"))
    })?;
    backup::validate_manifest(&manifest)?;
    Ok(manifest)
}

fn write_manifest(game_dir: &Path, manifest: &BackupManifest) -> CoreResult<()> {
    if !ensure_real_backup_dir(game_dir)? {
        return Err(CoreError::backup_damaged(format!(
            "backup directory missing: {}",
            backup_dir_path(game_dir).display()
        )));
    }
    let path = manifest_file_path(game_dir);
    if let Ok(metadata) = fs::symlink_metadata(&path) {
        if !metadata.file_type().is_file() {
            return Err(CoreError::backup_damaged(format!(
                "backup manifest {} is not a regular file",
                path.display()
            )));
        }
    }
    let mut text = serde_json::to_string_pretty(manifest)
        .map_err(|error| CoreError::internal(format!("could not serialize manifest: {error}")))?;
    text.push('\n');
    atomic_write_bytes(&path, text.as_bytes())?;
    Ok(())
}

fn verify_backup_files(game_dir: &Path, manifest: &BackupManifest) -> Vec<String> {
    verify_backup_files_inner(game_dir, manifest, ArchiveCheckMode::Full, &mut None)
}

fn verify_backup_files_fast(game_dir: &Path, manifest: &BackupManifest) -> Vec<String> {
    verify_backup_files_inner(game_dir, manifest, ArchiveCheckMode::Fast, &mut None)
}

fn sha256_with_cache(cache: &mut Option<&mut HashCache>, path: &Path) -> CoreResult<String> {
    match cache {
        Some(cache) => cache.hash_file(path),
        None => sha256_file(path),
    }
}

fn verify_backup_files_inner(
    game_dir: &Path,
    manifest: &BackupManifest,
    mode: ArchiveCheckMode,
    cache: &mut Option<&mut HashCache>,
) -> Vec<String> {
    let backup_dir = backup_dir_path(game_dir);
    let mut expected: BTreeMap<String, Vec<(String, u64)>> = BTreeMap::new();
    for item in &manifest.backed_up {
        expected
            .entry(item.backup.clone())
            .or_default()
            .push((item.sha256.clone(), item.size));
    }
    for archive in &manifest.archives {
        expected
            .entry(archive.backup.clone())
            .or_default()
            .push((archive.original_sha256.clone(), archive.original_size));
    }
    for loose in &manifest.loose {
        expected
            .entry(loose.backup.clone())
            .or_default()
            .push((loose.original_sha256.clone(), loose.original_size));
    }
    let mut problems = Vec::new();
    for (backup_rel, expected_files) in expected {
        let backup_path = match safe_game_file_path(&backup_dir, &backup_rel) {
            Ok(path) => path,
            Err(error) => {
                problems.push(format!(
                    "unsafe backup path {backup_rel:?}: {}",
                    error.detail()
                ));
                continue;
            }
        };
        if !path_is_within(&backup_dir, &backup_path) {
            problems.push(format!("backup path escapes backup dir: {backup_rel}"));
            continue;
        }
        let metadata = match fs::symlink_metadata(&backup_path) {
            Ok(metadata) if metadata.file_type().is_file() => metadata,
            Ok(_) => {
                problems.push(format!("backup path is not a regular file: {backup_rel}"));
                continue;
            }
            Err(_) => {
                problems.push(format!("backup file missing: {backup_rel}"));
                continue;
            }
        };
        if mode == ArchiveCheckMode::Fast {
            for (_, expected_size) in &expected_files {
                if metadata.len() != *expected_size {
                    problems.push(format!(
                        "backup file size mismatch: {backup_rel} (expected {expected_size}, found {})",
                        metadata.len()
                    ));
                }
            }
            continue;
        }
        match sha256_with_cache(cache, &backup_path) {
            Ok(actual) => {
                for (expected_sha, _) in &expected_files {
                    if actual != *expected_sha {
                        problems.push(format!(
                            "backup file corrupt: {backup_rel} (sha256 {actual}, expected {expected_sha})"
                        ));
                    }
                }
            }
            Err(error) => problems.push(format!(
                "backup file unreadable: {backup_rel}: {}",
                error.detail()
            )),
        }
    }
    let mut deduped = Vec::new();
    for problem in problems {
        if !deduped.contains(&problem) {
            deduped.push(problem);
        }
    }
    deduped
}

fn sync_dir_best_effort(dir: &Path) {
    if let Ok(file) = File::open(dir) {
        let _ = file.sync_all();
    }
}

fn create_temp_file(dir: &Path, target_name: &str) -> CoreResult<(File, PathBuf)> {
    for _ in 0..16 {
        let candidate = dir.join(format!(
            ".{target_name}.ellinify-{}.tmp",
            unique_temp_suffix()
        ));
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => return Ok((file, candidate)),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(CoreError::io(candidate.display(), error)),
        }
    }
    Err(CoreError::io_msg(format!(
        "could not create a temporary file in {}",
        dir.display()
    )))
}

fn copy_and_hash(input: &mut File, output: &mut File, hasher: &mut Sha256) -> std::io::Result<()> {
    let mut buffer = vec![0_u8; 1024 * 1024];
    loop {
        let read = input.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
        output.write_all(&buffer[..read])?;
    }
    output.flush()?;
    output.sync_all()
}

/// Move a verified backup file back to its game path. Prefers a hard link + atomic
/// rename (instant, no multi-GB copy; the backup link stays until the backup folder
/// is removed after a successful restore) and falls back to a verified streaming copy
/// when hard links are unavailable (e.g. different volume or unsupported filesystem).
fn restore_file_from_verified_backup(
    backup_path: &Path,
    target: &Path,
    item_path: &str,
    expect_sha: &str,
) -> CoreResult<()> {
    let parent = target
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let target_name = target
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".to_string());
    if fs::create_dir_all(parent).is_ok() {
        let link_path = parent.join(format!(
            ".{target_name}.ellinify-{}.link.tmp",
            unique_temp_suffix()
        ));
        if fs::hard_link(backup_path, &link_path).is_ok() {
            if fs::rename(&link_path, target).is_ok() {
                sync_dir_best_effort(parent);
                return Ok(());
            }
            let _ = fs::remove_file(&link_path);
        }
    }
    copy_file_atomic_verified(backup_path, target, Some(expect_sha))
        .map_err(|error| {
            CoreError::restore_failed(format!("could not restore {item_path}: {}", error.detail()))
        })
        .map(|_| ())
}

fn copy_file_atomic_verified(
    src: &Path,
    dst: &Path,
    expect_sha: Option<&str>,
) -> CoreResult<String> {
    let parent = dst
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    fs::create_dir_all(parent).map_err(|error| CoreError::io(parent.display(), error))?;
    let target_name = dst
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".to_string());
    let (mut output, temp_path) = create_temp_file(parent, &target_name)?;
    let mut input = match File::open(src) {
        Ok(file) => file,
        Err(error) => {
            let _ = fs::remove_file(&temp_path);
            return Err(CoreError::io(src.display(), error));
        }
    };
    let mut hasher = Sha256::new();
    let result = copy_and_hash(&mut input, &mut output, &mut hasher);
    drop(output);
    if let Err(error) = result {
        let _ = fs::remove_file(&temp_path);
        return Err(CoreError::io(temp_path.display(), error));
    }
    let digest = hex::encode(hasher.finalize());
    if let Some(expected) = expect_sha {
        if digest != expected {
            let _ = fs::remove_file(&temp_path);
            return Err(CoreError::io_msg(format!(
                "hash mismatch while copying {} to {}: got {digest}, expected {expected}",
                src.display(),
                dst.display()
            )));
        }
    }
    if let Ok(metadata) = fs::metadata(src) {
        let _ = fs::set_permissions(&temp_path, metadata.permissions());
    }
    if let Err(error) = fs::rename(&temp_path, dst) {
        let _ = fs::remove_file(&temp_path);
        return Err(CoreError::io(dst.display(), error));
    }
    sync_dir_best_effort(parent);
    Ok(digest)
}

fn find_archives(game_dir: &Path) -> CoreResult<Vec<PathBuf>> {
    let mut paths = Vec::new();
    let walker = WalkDir::new(game_dir)
        .max_depth(3)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| {
            if entry.depth() == 0 {
                return true;
            }
            if entry.file_type().is_dir() {
                let name = entry.file_name().to_string_lossy();
                if name.starts_with(BACKUP_DIR)
                    || name.starts_with(LEGACY_BACKUP_DIR)
                    || name == OVERLAY_DIR
                {
                    return false;
                }
            }
            true
        });
    for entry in walker.filter_map(Result::ok) {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.into_path();
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        if !name.ends_with(".arch05") {
            continue;
        }
        let Some(rel) = relative_posix(game_dir, &path) else {
            continue;
        };
        let components: Vec<&str> = rel.split('/').collect();
        if components.len() > 3 {
            continue;
        }
        let dirs = &components[..components.len().saturating_sub(1)];
        if dirs.iter().any(|part| {
            part.starts_with(BACKUP_DIR)
                || part.starts_with(LEGACY_BACKUP_DIR)
                || *part == OVERLAY_DIR
        }) {
            continue;
        }
        if path.is_file() {
            paths.push(path);
        }
    }
    paths.sort();
    Ok(paths)
}

fn installed_sha_of<'a>(manifest: &'a BackupManifest, path: &str) -> Option<&'a str> {
    if let Some(archive) = manifest.archives.iter().find(|record| record.path == path) {
        return Some(archive.installed_sha256.as_str());
    }
    if let Some(loose) = manifest.loose.iter().find(|record| record.path == path) {
        return Some(loose.installed_sha256.as_str());
    }
    None
}

fn safe_manifest_path(root: &Path, rel: &str, what: &str) -> CoreResult<PathBuf> {
    let path = safe_game_file_path(root, rel).map_err(|error| {
        CoreError::backup_damaged(format!("{what} path is unsafe {rel:?}: {}", error.detail()))
    })?;
    if !path_is_within(root, &path) {
        return Err(CoreError::backup_damaged(format!(
            "{what} path escapes its root: {rel}"
        )));
    }
    match fs::symlink_metadata(&path) {
        Ok(metadata) if metadata.file_type().is_symlink() => {
            return Err(CoreError::backup_damaged(format!(
                "{what} path is a symlink: {rel}"
            )));
        }
        Ok(_) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => {
            return Err(CoreError::backup_damaged(format!(
                "{what} path {rel} is unreadable: {error}"
            )));
        }
    }
    Ok(path)
}

fn rollback_modified(
    game_dir: &Path,
    manifest: &BackupManifest,
    modified: &[(String, PathBuf)],
    restore_all: bool,
) -> CoreResult<()> {
    let backup_dir = backup_dir_path(game_dir);
    let targets: Vec<&BackedUpFile> = if restore_all {
        manifest.backed_up.iter().collect()
    } else {
        let modified_rels: BTreeSet<&str> = modified.iter().map(|(rel, _)| rel.as_str()).collect();
        manifest
            .backed_up
            .iter()
            .filter(|item| modified_rels.contains(item.path.as_str()))
            .collect()
    };
    for item in targets {
        let backup_path = safe_manifest_path(&backup_dir, &item.backup, "backup")?;
        let target = safe_manifest_path(game_dir, &item.path, "target")?;
        copy_file_atomic_verified(&backup_path, &target, Some(&item.sha256))?;
    }
    Ok(())
}

fn scan_and_plan(
    game_dir: &Path,
    required: &[String],
    payload_map: &BTreeMap<String, String>,
    payloads: &BTreeMap<String, LoadedPayload>,
    archives: &[PathBuf],
) -> CoreResult<ScanResult> {
    let mut target_by_lower: BTreeMap<String, (String, String)> = BTreeMap::new();
    let mut loose_by_rel: Vec<(&str, String, String)> = Vec::new();
    for (target, payload_name) in payload_map {
        if required.iter().any(|name| name == payload_name) {
            target_by_lower.insert(
                target.to_lowercase(),
                (target.clone(), payload_name.clone()),
            );
        }
    }
    for (rel, target) in ARCHIVE_LOOSE_FILES {
        if let Some(payload_name) = payload_map.get(*target) {
            if required.iter().any(|name| name == payload_name) {
                loose_by_rel.push((*rel, (*target).to_string(), payload_name.clone()));
            }
        }
    }
    let mut plan_archives = Vec::new();
    let mut already = Vec::new();
    let mut fuzzy = Vec::new();
    let mut unreadable = Vec::new();
    for archive_path in archives {
        let Some(rel) = relative_posix(game_dir, archive_path) else {
            continue;
        };
        let archive_path = safe_game_file_path(game_dir, &rel)?;
        let tables = match ltar05::read_tables_file(&archive_path) {
            Ok(tables) => tables,
            Err(error) => {
                unreadable.push(format!("{rel}: {error}"));
                continue;
            }
        };
        let mut hits: Vec<(usize, String)> = Vec::new();
        for entry in &tables.entries {
            let lower_name = entry.name.to_lowercase();
            if let Some((target_name, payload_name)) = target_by_lower.get(&lower_name) {
                let matches_payload = match ltar05::extract_table_entry_file(&archive_path, entry) {
                    Ok(existing) => payloads
                        .get(payload_name)
                        .is_some_and(|loaded| existing == loaded.bytes),
                    Err(_) => false,
                };
                if matches_payload {
                    already.push(target_name.clone());
                } else {
                    hits.push((entry.index, payload_name.clone()));
                }
            } else if [
                "globalresources",
                "font_latin",
                "fonts_latin",
                "string.strdb",
            ]
            .iter()
            .any(|needle| lower_name.contains(needle))
            {
                fuzzy.push(format!("{rel} :: {}", entry.path));
            }
        }
        if !hits.is_empty() {
            plan_archives.push(PlannedArchive {
                path: archive_path.clone(),
                rel,
                tables,
                hits,
            });
        }
    }

    let mut plan_loose = Vec::new();
    let mut existing_loose: BTreeSet<String> = BTreeSet::new();
    for (rel, target, payload_name) in &loose_by_rel {
        let path = safe_game_file_path(game_dir, rel)?;
        let metadata = match fs::symlink_metadata(&path) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => return Err(CoreError::io(path.display(), error)),
        };
        if !metadata.file_type().is_file() {
            return Err(CoreError::payload_unsafe_path(format!(
                "loose path is not a regular file: {rel}"
            )));
        }
        existing_loose.insert(target.clone());
        let sha = sha256_file(&path)?;
        let payload_sha = payloads
            .get(payload_name)
            .map(|loaded| loaded.sha256.as_str())
            .unwrap_or("");
        if sha != payload_sha {
            plan_loose.push(PlannedLoose {
                path,
                rel: (*rel).to_string(),
                target: target.clone(),
                payload: payload_name.clone(),
            });
        }
    }

    let mut found: BTreeSet<String> = already.into_iter().collect();
    for archive in &plan_archives {
        for (_, payload_name) in &archive.hits {
            if let Some(target) = payload_map
                .iter()
                .find(|(_, payload)| *payload == payload_name)
                .map(|(target, _)| target)
            {
                found.insert(target.clone());
            }
        }
    }
    for loose in &plan_loose {
        found.insert(loose.target.clone());
    }
    found.extend(existing_loose);
    if REQUIRED_EMBB_ASSETS
        .iter()
        .any(|asset| !found.contains(*asset))
    {
        let mut lines = vec![
            "expected game assets were not found; nothing was changed.".to_string(),
            format!(
                "Archives scanned: {}{}",
                archives.len(),
                if unreadable.is_empty() {
                    String::new()
                } else {
                    format!(" ({} unreadable)", unreadable.len())
                }
            ),
        ];
        for item in &unreadable {
            lines.push(format!("  unreadable: {item}"));
        }
        lines.push(format!(
            "Target entries looked for (by file name): {}",
            required.join(", ")
        ));
        let missing: Vec<&str> = REQUIRED_EMBB_ASSETS
            .iter()
            .copied()
            .filter(|asset| !found.contains(*asset))
            .collect();
        lines.push(format!("Missing: {}", missing.join(", ")));
        if !fuzzy.is_empty() {
            lines.push("Related entries that DO exist (for diagnostics):".to_string());
            for item in fuzzy.iter().take(25) {
                lines.push(format!("  {item}"));
            }
        }
        let loose_checked: Vec<&str> = loose_by_rel.iter().map(|(rel, _, _)| *rel).collect();
        lines.push(format!("Loose paths checked: {}", loose_checked.join(", ")));
        lines.push(
            "This install may not be a layout archive mode understands. Try overlay mode, or run check."
                .to_string(),
        );
        return Err(CoreError::archive_mode_unavailable(lines.join("\n")));
    }

    let mut warnings = Vec::new();
    for target in ["globalresources_en.bndlxml05", "font_latin.bndlxml05"] {
        let Some(payload_name) = payload_map.get(target) else {
            continue;
        };
        if required
            .iter()
            .any(|required_name| required_name == payload_name)
            && !found.contains(target)
        {
            warnings.push(format!(
                "{payload_name} not found in any archive or loose file; only the .embb will be replaced"
            ));
        }
    }
    if !unreadable.is_empty() {
        warnings.push(format!(
            "{} archive(s) could not be read (skipped): {}",
            unreadable.len(),
            unreadable.join("; ")
        ));
    }
    Ok(ScanResult {
        plan_archives,
        plan_loose,
        warnings,
    })
}

pub fn install_archive(
    game_dir: &Path,
    game: &BuiltGame,
    game_mod: &BuiltMod,
    payload_dir: &Path,
) -> CoreResult<ArchiveInstallReport> {
    install_archive_with_style(game_dir, game, game_mod, payload_dir, None)
}

pub fn install_archive_with_style(
    game_dir: &Path,
    game: &BuiltGame,
    game_mod: &BuiltMod,
    payload_dir: &Path,
    style: Option<&str>,
) -> CoreResult<ArchiveInstallReport> {
    if !game_dir.is_dir() {
        return Err(CoreError::game_dir_invalid(format!(
            "not a directory: {}",
            game_dir.display()
        )));
    }
    let backup_dir = backup_dir_path(game_dir);
    let backup_dir_exists = ensure_real_backup_dir(game_dir)?;
    let preexisting_manifest = if backup_dir_exists {
        Some(read_manifest_strict(game_dir)?)
    } else {
        None
    };
    let installed_style = preexisting_manifest
        .as_ref()
        .and_then(|manifest| manifest.style.clone());
    let style = resolve_archive_style(game, game_mod, style, installed_style.as_deref())?;
    let compat = archive_compat_for_style(game, game_mod, style)?;
    let required = required_payload_names(compat)?;
    let payload_map = archive_payload_map(style);
    let payloads = load_payloads(payload_dir, game_mod, &required)?;
    let desired = desired_manifest_payloads(game_mod, &required)?;

    let mut existing_manifest: Option<BackupManifest> = None;
    if !backup_dir_exists {
        for legacy in &game_mod.backup.legacy_dirs {
            if let Ok(legacy_dir) = safe_join(game_dir, legacy) {
                if legacy_dir.join(MANIFEST_FILE).is_file() {
                    return Err(CoreError::legacy_install_present(format!(
                        "legacy backup found at {legacy}; restore it first"
                    )));
                }
            }
        }
    }
    if backup_dir_exists {
        let manifest = preexisting_manifest.ok_or_else(|| {
            CoreError::backup_damaged("backup manifest missing while backup dir exists")
        })?;
        if manifest.recipe_kind != RecipeKind::Archive {
            return Err(CoreError::backup_exists(format!(
                "existing backup is for {} mode; restore it first",
                recipe_kind_label(manifest.recipe_kind)
            )));
        }
        if manifest.game_id != game.id || manifest.mod_id != game_mod.id {
            return Err(CoreError::backup_exists(format!(
                "existing backup belongs to {}/{}, not {}/{}; restore it first",
                manifest.game_id, manifest.mod_id, game.id, game_mod.id
            )));
        }
        let problems = verify_backup_files(game_dir, &manifest);
        if !problems.is_empty() {
            return Err(CoreError::backup_damaged(format!(
                "existing backup is damaged: {}",
                problems.join("; ")
            )));
        }
        if manifest.status == ManifestStatus::Installing {
            return Err(CoreError::install_interrupted(
                "previous archive installation was interrupted; restore first",
            ));
        }
        for item in &manifest.backed_up {
            let target = safe_manifest_path(game_dir, &item.path, "target")?;
            let current = if target.is_file() {
                Some(sha256_file(&target)?)
            } else {
                None
            };
            let installed = installed_sha_of(&manifest, &item.path);
            let is_original = current.as_deref() == Some(item.sha256.as_str());
            let is_installed = installed.is_some_and(|sha| current.as_deref() == Some(sha));
            if !is_original && !is_installed {
                return Err(CoreError::install_failed(format!(
                    "file changed since the last archive install: {}; restore first before reinstalling",
                    item.path
                )));
            }
        }
        existing_manifest = Some(manifest);
    }
    if !write_probe_writable(game_dir) {
        return Err(CoreError::game_dir_not_writable(format!(
            "game directory is not writable: {}",
            game_dir.display()
        )));
    }

    let archives = find_archives(game_dir)?;
    let scan = scan_and_plan(game_dir, &required, &payload_map, &payloads, &archives)?;
    let plan_archives = scan.plan_archives;
    let plan_loose = scan.plan_loose;
    let warnings = scan.warnings;
    let nothing_to_patch = plan_archives.is_empty() && plan_loose.is_empty();

    if nothing_to_patch {
        if let Some(mut manifest) = existing_manifest.clone() {
            if manifest.status == ManifestStatus::Installed {
                let want_version = game_mod.version.to_string();
                let want_style = style.id.clone();
                if manifest.payloads != desired
                    || manifest.mod_version != want_version
                    || manifest.style.as_deref() != Some(want_style.as_str())
                {
                    manifest.payloads = desired;
                    manifest.mod_version = want_version.clone();
                    manifest.style = Some(want_style);
                    manifest.updated_at = Utc::now();
                    write_manifest(game_dir, &manifest)?;
                }
                return Ok(ArchiveInstallReport {
                    game_id: game.id.clone(),
                    mod_id: game_mod.id.clone(),
                    mod_version: want_version,
                    already_installed: true,
                    patched_archives: Vec::new(),
                    replaced_loose: Vec::new(),
                    payload_files: required,
                    warnings,
                });
            }
        }
    }

    let old_manifest = existing_manifest.clone();
    let existed_backup_dir = backup_dir_exists;
    let old_manifest_path = manifest_file_path(game_dir);
    let old_manifest_bytes =
        if fs::symlink_metadata(&old_manifest_path).is_ok_and(|meta| meta.file_type().is_file()) {
            fs::read(&old_manifest_path).ok()
        } else {
            None
        };
    let mut newly_created_backup_files: Vec<PathBuf> = Vec::new();

    let backup_result: CoreResult<BackupManifest> = (|| {
        fs::create_dir_all(&backup_dir)
            .map_err(|error| CoreError::io(backup_dir.display(), error))?;
        let old_backed: BTreeMap<String, BackedUpFile> = old_manifest
            .as_ref()
            .map(|manifest| {
                manifest
                    .backed_up
                    .iter()
                    .map(|item| (item.path.clone(), item.clone()))
                    .collect()
            })
            .unwrap_or_default();
        let mut new_backed: Vec<BackedUpFile> = Vec::new();
        let mut planned_files: Vec<(String, PathBuf)> = Vec::new();
        for archive in &plan_archives {
            planned_files.push((archive.rel.clone(), archive.path.clone()));
        }
        for loose in &plan_loose {
            planned_files.push((loose.rel.clone(), loose.path.clone()));
        }
        for (rel, path) in &planned_files {
            if let Some(item) = old_backed.get(rel) {
                new_backed.push(item.clone());
                continue;
            }
            let orig_sha = sha256_file(path)?;
            let size = fs::metadata(path)
                .map_err(|error| CoreError::io(path.display(), error))?
                .len();
            let backup_rel = backup_rel_str(rel);
            let backup_path = safe_manifest_path(&backup_dir, &backup_rel, "backup")?;
            let _ = copy_file_atomic_verified(path, &backup_path, Some(&orig_sha))?;
            newly_created_backup_files.push(backup_path);
            new_backed.push(BackedUpFile {
                path: rel.clone(),
                backup: backup_rel,
                sha256: orig_sha,
                size,
            });
        }
        let backed_rels: BTreeSet<String> =
            new_backed.iter().map(|item| item.path.clone()).collect();
        if let Some(old) = &old_manifest {
            for item in &old.backed_up {
                if !backed_rels.contains(&item.path) {
                    let target = safe_manifest_path(game_dir, &item.path, "target")?;
                    if target.is_file() {
                        new_backed.push(item.clone());
                    }
                }
            }
        }
        let now = Utc::now();
        let manifest = BackupManifest {
            manifest_version: 1,
            tool: "ellinify".to_string(),
            app_version: APP_VERSION.to_string(),
            game_id: game.id.clone(),
            mod_id: game_mod.id.clone(),
            mod_version: game_mod.version.to_string(),
            recipe_kind: RecipeKind::Archive,
            style: Some(style.id.clone()),
            status: ManifestStatus::Installing,
            created_at: old_manifest.as_ref().map_or(now, |old| old.created_at),
            updated_at: now,
            game_dir: game_dir_string(game_dir),
            archcfg: None,
            backed_up: new_backed,
            payloads: desired.clone(),
            created: Vec::new(),
            archives: Vec::new(),
            loose: Vec::new(),
        };
        write_manifest(game_dir, &manifest)?;
        let parsed = read_manifest_strict(game_dir)?;
        if parsed != manifest {
            return Err(CoreError::backup_damaged(
                "backup manifest did not round-trip after writing",
            ));
        }
        let problems = verify_backup_files(game_dir, &manifest);
        if !problems.is_empty() {
            return Err(CoreError::backup_damaged(format!(
                "backup verification failed before modifying game files: {}",
                problems.join("; ")
            )));
        }
        Ok(manifest)
    })();

    let manifest = match backup_result {
        Ok(manifest) => manifest,
        Err(error) => {
            if existed_backup_dir {
                for path in &newly_created_backup_files {
                    let _ = fs::remove_file(path);
                }
                if let Some(bytes) = &old_manifest_bytes {
                    let _ = atomic_write_bytes(manifest_file_path(game_dir), bytes);
                }
            } else {
                let _ = fs::remove_dir_all(&backup_dir);
            }
            return Err(error);
        }
    };

    let mut modified_files: Vec<(String, PathBuf)> = Vec::new();
    let phase_c_result: CoreResult<(Vec<PatchArchiveSummary>, Vec<String>)> = (|| {
        let mut final_manifest = manifest.clone();
        let old_archives: BTreeMap<String, ArchiveRecord> = old_manifest
            .as_ref()
            .map(|old| {
                old.archives
                    .iter()
                    .map(|record| (record.path.clone(), record.clone()))
                    .collect()
            })
            .unwrap_or_default();
        let old_loose: BTreeMap<String, LooseFileRecord> = old_manifest
            .as_ref()
            .map(|old| {
                old.loose
                    .iter()
                    .map(|record| (record.path.clone(), record.clone()))
                    .collect()
            })
            .unwrap_or_default();
        let mut patched_archives = Vec::new();
        let mut replaced_loose = Vec::new();
        let mut handled_archives: BTreeSet<String> = BTreeSet::new();

        for archive in &plan_archives {
            let backup_arch =
                safe_manifest_path(&backup_dir, &backup_rel_str(&archive.rel), "backup")?;
            let backup_tables = ltar05::read_tables_file(&backup_arch).map_err(|error| {
                CoreError::install_failed(format!(
                    "cannot read backup archive {}: {error}",
                    backup_arch.display()
                ))
            })?;
            let backup_by_path: BTreeMap<&str, &ltar05::LtarTableEntry> = backup_tables
                .entries
                .iter()
                .map(|entry| (entry.path.as_str(), entry))
                .collect();
            let prev_entries: BTreeMap<String, ArchiveEntryRecord> = old_archives
                .get(&archive.rel)
                .map(|record| {
                    record
                        .entries
                        .iter()
                        .map(|entry| (entry.path.clone(), entry.clone()))
                        .collect()
                })
                .unwrap_or_default();

            let mut replacements: BTreeMap<usize, Vec<u8>> = BTreeMap::new();
            let mut entry_records: Vec<ArchiveEntryRecord> = Vec::new();
            for (entry_index, payload_name) in &archive.hits {
                let loaded = payloads.get(payload_name).ok_or_else(|| {
                    CoreError::internal(format!("payload {payload_name} missing from cache"))
                })?;
                let table_entry = archive.tables.entries.get(*entry_index).ok_or_else(|| {
                    CoreError::internal(format!("entry index {entry_index} missing from tables"))
                })?;
                replacements.insert(*entry_index, loaded.bytes.clone());
                let (original_sha256, original_size) =
                    match backup_by_path.get(table_entry.path.as_str()) {
                        Some(backup_entry) => {
                            match ltar05::extract_table_entry_file(&backup_arch, backup_entry) {
                                Ok(original_bytes) => {
                                    (sha256_bytes(&original_bytes), backup_entry.size)
                                }
                                Err(_) => match prev_entries.get(&table_entry.path) {
                                    Some(previous) => {
                                        (previous.original_sha256.clone(), previous.original_size)
                                    }
                                    None => {
                                        return Err(CoreError::install_failed(format!(
                                        "cannot read original entry {:?} from backup archive {}",
                                        table_entry.path, archive.rel
                                    )));
                                    }
                                },
                            }
                        }
                        None => match prev_entries.get(&table_entry.path) {
                            Some(previous) => {
                                (previous.original_sha256.clone(), previous.original_size)
                            }
                            None => {
                                return Err(CoreError::install_failed(format!(
                                    "entry {:?} not found in backup archive {}",
                                    table_entry.path, archive.rel
                                )));
                            }
                        },
                    };
                entry_records.push(ArchiveEntryRecord {
                    path: table_entry.path.clone(),
                    payload: payload_name.clone(),
                    original_size,
                    original_sha256,
                    installed_sha256: loaded.sha256.clone(),
                    installed_size: loaded.size,
                });
            }
            let hit_paths: Vec<String> = entry_records
                .iter()
                .map(|entry| entry.path.clone())
                .collect();
            let parent = archive.path.parent().unwrap_or(Path::new("."));
            let file_name = archive
                .path
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("archive");
            let temp_path = parent.join(format!(
                ".{file_name}.ellinify-{}.tmp",
                unique_temp_suffix()
            ));
            if let Err(error) = ltar05::patch_archive_file(
                &archive.path,
                &temp_path,
                &archive.tables,
                &replacements,
            ) {
                let _ = fs::remove_file(&temp_path);
                return Err(CoreError::install_failed(format!(
                    "failed to patch {}: {error}",
                    archive.rel
                )));
            }
            if let Err(error) = ltar05::verify_patched_archive(
                &archive.path,
                &temp_path,
                &archive.tables,
                &replacements,
            ) {
                let _ = fs::remove_file(&temp_path);
                return Err(CoreError::install_failed(format!(
                    "verification failed for {}: {error}",
                    archive.rel
                )));
            }
            if let Ok(metadata) = fs::metadata(&archive.path) {
                let _ = fs::set_permissions(&temp_path, metadata.permissions());
            }
            if let Err(error) = fs::rename(&temp_path, &archive.path) {
                let _ = fs::remove_file(&temp_path);
                return Err(CoreError::io(archive.path.display(), error));
            }
            sync_dir_best_effort(parent);
            modified_files.push((archive.rel.clone(), archive.path.clone()));

            let installed_sha = sha256_file(&archive.path)?;
            let installed_size = fs::metadata(&archive.path)
                .map_err(|error| CoreError::io(archive.path.display(), error))?
                .len();
            let original_sha = sha256_file(&backup_arch)?;
            let original_size = fs::metadata(&backup_arch)
                .map_err(|error| CoreError::io(backup_arch.display(), error))?
                .len();
            final_manifest.archives.push(ArchiveRecord {
                path: archive.rel.clone(),
                backup: backup_rel_str(&archive.rel),
                original_sha256: original_sha,
                original_size,
                installed_sha256: installed_sha,
                installed_size,
                backend: Some(BACKEND_NAME.to_string()),
                entries: entry_records,
            });
            handled_archives.insert(archive.rel.clone());
            patched_archives.push(PatchArchiveSummary {
                path: archive.rel.clone(),
                entries: hit_paths,
                backend: BACKEND_NAME.to_string(),
            });
        }

        for (rel, previous) in &old_archives {
            if handled_archives.contains(rel) {
                continue;
            }
            let target = safe_manifest_path(game_dir, rel, "target")?;
            if !target.is_file() {
                continue;
            }
            let mut record = previous.clone();
            for entry in &mut record.entries {
                if let Some(loaded) = payloads.get(&entry.payload) {
                    entry.installed_sha256 = loaded.sha256.clone();
                    entry.installed_size = loaded.size;
                }
            }
            record.installed_sha256 = sha256_file(&target)?;
            record.installed_size = fs::metadata(&target)
                .map_err(|error| CoreError::io(target.display(), error))?
                .len();
            final_manifest.archives.push(record);
        }

        let mut handled_loose: BTreeSet<String> = BTreeSet::new();
        for loose in &plan_loose {
            let loaded = payloads.get(&loose.payload).ok_or_else(|| {
                CoreError::internal(format!("payload {} missing from cache", loose.payload))
            })?;
            let backup_path =
                safe_manifest_path(&backup_dir, &backup_rel_str(&loose.rel), "backup")?;
            let original_sha = sha256_file(&backup_path)?;
            let original_size = fs::metadata(&backup_path)
                .map_err(|error| CoreError::io(backup_path.display(), error))?
                .len();
            final_manifest.loose.push(LooseFileRecord {
                path: loose.rel.clone(),
                payload: loose.payload.clone(),
                backup: backup_rel_str(&loose.rel),
                original_sha256: original_sha,
                original_size,
                installed_sha256: loaded.sha256.clone(),
                installed_size: loaded.size,
            });
            handled_loose.insert(loose.rel.clone());
            if sha256_file(&loose.path)? != loaded.sha256 {
                atomic_write_bytes(&loose.path, &loaded.bytes)?;
                modified_files.push((loose.rel.clone(), loose.path.clone()));
            }
            if sha256_file(&loose.path)? != loaded.sha256 {
                return Err(CoreError::install_failed(format!(
                    "verification failed right after writing {}",
                    loose.path.display()
                )));
            }
            replaced_loose.push(loose.rel.clone());
        }
        for (rel, previous) in &old_loose {
            if handled_loose.contains(rel) {
                continue;
            }
            let target = safe_manifest_path(game_dir, rel, "target")?;
            if !target.is_file() {
                continue;
            }
            let mut record = previous.clone();
            if let Some(loaded) = payloads.get(&record.payload) {
                record.installed_sha256 = loaded.sha256.clone();
                record.installed_size = loaded.size;
            }
            final_manifest.loose.push(record);
        }

        final_manifest.status = ManifestStatus::Installed;
        final_manifest.updated_at = Utc::now();
        write_manifest(game_dir, &final_manifest)?;
        let parsed = read_manifest_strict(game_dir)?;
        if parsed != final_manifest {
            return Err(CoreError::backup_damaged(
                "manifest did not round-trip after final write",
            ));
        }
        let problems = verify_backup_files(game_dir, &final_manifest);
        if !problems.is_empty() {
            return Err(CoreError::backup_damaged(format!(
                "backup verification failed after install: {}",
                problems.join("; ")
            )));
        }
        Ok((patched_archives, replaced_loose))
    })();

    match phase_c_result {
        Ok((patched_archives, replaced_loose)) => Ok(ArchiveInstallReport {
            game_id: game.id.clone(),
            mod_id: game_mod.id.clone(),
            mod_version: game_mod.version.to_string(),
            already_installed: nothing_to_patch,
            patched_archives,
            replaced_loose,
            payload_files: required,
            warnings,
        }),
        Err(error) => {
            let restore_all = old_manifest.is_some();
            let detail = format!("{}: {}", error.code(), error.detail());
            match rollback_modified(game_dir, &manifest, &modified_files, restore_all) {
                Ok(()) => {
                    let removed = fs::remove_dir_all(&backup_dir).is_ok();
                    if removed {
                        Err(CoreError::install_failed(format!(
                            "archive installation failed and was rolled back: {detail}"
                        )))
                    } else {
                        let mut kept = manifest.clone();
                        kept.status = ManifestStatus::Installing;
                        kept.updated_at = Utc::now();
                        let _ = write_manifest(game_dir, &kept);
                        Err(CoreError::install_failed(format!(
                            "archive installation failed: {detail}; rollback restored files but backup folder could not be removed; run restore"
                        )))
                    }
                }
                Err(rollback_error) => {
                    let mut kept = manifest.clone();
                    kept.status = ManifestStatus::Installing;
                    kept.updated_at = Utc::now();
                    let _ = write_manifest(game_dir, &kept);
                    Err(CoreError::install_failed(format!(
                        "archive installation failed: {detail}; rollback failed: {}; backup kept, run restore to recover",
                        rollback_error.detail()
                    )))
                }
            }
        }
    }
}

pub fn check_archive(game_dir: &Path, game: &BuiltGame, game_mod: &BuiltMod) -> CheckReport {
    check_archive_with_style(game_dir, game, game_mod, None)
}

pub fn check_archive_with_style(
    game_dir: &Path,
    game: &BuiltGame,
    game_mod: &BuiltMod,
    requested_style: Option<&str>,
) -> CheckReport {
    check_archive_impl(
        game_dir,
        game,
        game_mod,
        requested_style,
        ArchiveCheckMode::Full,
        None,
    )
}

/// Metadata-only archive check used by state detection (no whole-file hashing).
pub fn check_archive_fast(game_dir: &Path, game: &BuiltGame, game_mod: &BuiltMod) -> CheckReport {
    check_archive_impl(game_dir, game, game_mod, None, ArchiveCheckMode::Fast, None)
}

fn check_archive_impl(
    game_dir: &Path,
    game: &BuiltGame,
    game_mod: &BuiltMod,
    requested_style: Option<&str>,
    mode: ArchiveCheckMode,
    mut cache: Option<&mut HashCache>,
) -> CheckReport {
    let mut items = Vec::new();
    if !has_archive_compat(game, game_mod) {
        let detail = game_mod
            .recipe
            .styles
            .first()
            .and_then(|style| archive_compat_for_style(game, game_mod, style).err())
            .map(|error| error.detail().to_string())
            .unwrap_or_else(|| "mod has no archive-mode recipe".to_string());
        items.push(CheckItem::fail("archive_mode", Some(detail)));
        return CheckReport::from_items(items);
    }
    if !game_dir.is_dir() {
        items.push(CheckItem::fail(
            "game_dir",
            Some(format!("not a directory: {}", game_dir.display())),
        ));
        return CheckReport::from_items(items);
    }
    match ensure_real_backup_dir(game_dir) {
        Ok(true) => {}
        Ok(false) => {
            items.push(CheckItem::fail(
                "manifest",
                Some("no archive-mode backup manifest found".to_string()),
            ));
            return CheckReport::from_items(items);
        }
        Err(error) => {
            items.push(CheckItem::fail(
                "manifest",
                Some(error.detail().to_string()),
            ));
            return CheckReport::from_items(items);
        }
    }
    let manifest = match read_manifest_strict(game_dir) {
        Ok(manifest) => manifest,
        Err(error) => {
            items.push(CheckItem::fail(
                "manifest",
                Some(error.detail().to_string()),
            ));
            return CheckReport::from_items(items);
        }
    };
    if manifest.recipe_kind != RecipeKind::Archive {
        items.push(CheckItem::fail(
            "manifest",
            Some("backup is for overlay mode, not archive mode".to_string()),
        ));
        return CheckReport::from_items(items);
    }
    let installed_style = manifest.style.clone().unwrap_or_else(|| "full".to_string());
    let style = match resolve_archive_style(
        game,
        game_mod,
        requested_style,
        Some(installed_style.as_str()),
    ) {
        Ok(style) => style,
        Err(error) => {
            items.push(CheckItem::fail(
                "archive_mode",
                Some(error.detail().to_string()),
            ));
            return CheckReport::from_items(items);
        }
    };
    let compat = match archive_compat_for_style(game, game_mod, style) {
        Ok(compat) => compat,
        Err(error) => {
            items.push(CheckItem::fail(
                "archive_mode",
                Some(error.detail().to_string()),
            ));
            return CheckReport::from_items(items);
        }
    };
    let required = match required_payload_names(compat) {
        Ok(required) => required,
        Err(error) => {
            items.push(CheckItem::fail(
                "archive_mode",
                Some(error.detail().to_string()),
            ));
            return CheckReport::from_items(items);
        }
    };
    if manifest.game_id == game.id && manifest.mod_id == game_mod.id {
        items.push(CheckItem::ok(
            "manifest",
            Some(format!("{} {}", manifest.mod_id, manifest.mod_version)),
        ));
    } else {
        items.push(CheckItem::fail(
            "manifest",
            Some(format!(
                "manifest is for {}/{} (version {}), expected {}/{}",
                manifest.game_id, manifest.mod_id, manifest.mod_version, game.id, game_mod.id
            )),
        ));
    }
    if installed_style == style.id {
        items.push(CheckItem::ok(
            "style",
            Some(format!("installed style {}", style.id)),
        ));
    } else {
        items.push(CheckItem::fail(
            "style",
            Some(format!(
                "installed style is {:?}, expected {:?}",
                installed_style, style.id
            )),
        ));
    }
    items.push(match manifest.status {
        ManifestStatus::Installed => CheckItem::ok("status", None),
        ManifestStatus::Installing => {
            CheckItem::fail("status", Some("installation was interrupted".to_string()))
        }
    });
    let problems = match mode {
        ArchiveCheckMode::Fast => verify_backup_files_fast(game_dir, &manifest),
        ArchiveCheckMode::Full => {
            verify_backup_files_inner(game_dir, &manifest, ArchiveCheckMode::Full, &mut cache)
        }
    };
    if problems.is_empty() {
        items.push(CheckItem::ok("backup", None));
    } else {
        items.push(CheckItem::fail("backup", Some(problems.join("; "))));
    }
    match desired_manifest_payloads(game_mod, &required) {
        Ok(desired) => {
            if manifest.payloads == desired {
                items.push(CheckItem::ok("payloads", None));
            } else {
                items.push(CheckItem::warn(
                    "payloads",
                    Some("installed payloads differ from current mod payload".to_string()),
                ));
            }
        }
        Err(error) => items.push(CheckItem::fail(
            "payloads",
            Some(error.detail().to_string()),
        )),
    }

    for archive in &manifest.archives {
        let archive_id = format!("archive:{}", archive.path);
        let archive_path = match safe_game_file_path(game_dir, &archive.path) {
            Ok(path) if path_is_within(game_dir, &path) => path,
            _ => {
                items.push(CheckItem::fail(
                    archive_id,
                    Some("unsafe archive path".to_string()),
                ));
                continue;
            }
        };
        let archive_meta = fs::symlink_metadata(&archive_path);
        let archive_len = match archive_meta {
            Ok(meta) if meta.file_type().is_file() => meta.len(),
            _ => {
                items.push(CheckItem::fail(
                    archive_id,
                    Some("archive missing".to_string()),
                ));
                continue;
            }
        };
        if mode == ArchiveCheckMode::Fast {
            if archive_len != archive.installed_size {
                items.push(CheckItem::fail(
                    archive_id,
                    Some(format!(
                        "size {archive_len}, expected {}",
                        archive.installed_size
                    )),
                ));
                continue;
            }
            items.push(CheckItem::ok(
                archive_id,
                Some(format!("size {archive_len} ok (fast check)")),
            ));
        } else {
            match sha256_with_cache(&mut cache, &archive_path) {
                Ok(got) => {
                    if got == archive.installed_sha256 {
                        items.push(CheckItem::ok(archive_id, Some(format!("sha256 {got}"))));
                    } else {
                        items.push(CheckItem::fail(
                            archive_id,
                            Some(format!(
                                "sha256 {got}, expected {}",
                                archive.installed_sha256
                            )),
                        ));
                    }
                }
                Err(error) => {
                    items.push(CheckItem::fail(
                        archive_id,
                        Some(format!("unreadable: {}", error.detail())),
                    ));
                    continue;
                }
            }
        }
        let tables = match ltar05::read_tables_file(&archive_path) {
            Ok(tables) => tables,
            Err(error) => {
                items.push(CheckItem::fail(
                    format!("archive:{}:tables", archive.path),
                    Some(format!("unreadable: {error}")),
                ));
                continue;
            }
        };
        let by_path: BTreeMap<&str, &ltar05::LtarTableEntry> = tables
            .entries
            .iter()
            .map(|entry| (entry.path.as_str(), entry))
            .collect();
        for entry_record in &archive.entries {
            let entry_id = format!("archive_entry:{}::{}", archive.path, entry_record.path);
            match by_path.get(entry_record.path.as_str()) {
                None => items.push(CheckItem::fail(entry_id, Some("entry missing".to_string()))),
                Some(entry) => match ltar05::extract_table_entry_file(&archive_path, entry) {
                    Ok(data) => {
                        let got = sha256_bytes(&data);
                        if got == entry_record.installed_sha256 {
                            items.push(CheckItem::ok(entry_id, Some(format!("sha256 {got}"))));
                        } else {
                            items.push(CheckItem::fail(
                                entry_id,
                                Some(format!(
                                    "sha256 {got}, expected {}",
                                    entry_record.installed_sha256
                                )),
                            ));
                        }
                    }
                    Err(error) => items.push(CheckItem::fail(
                        entry_id,
                        Some(format!("unreadable: {error}")),
                    )),
                },
            }
        }
    }

    for loose in &manifest.loose {
        let loose_id = format!("loose:{}", loose.path);
        let target = match safe_game_file_path(game_dir, &loose.path) {
            Ok(path) if path_is_within(game_dir, &path) => path,
            _ => {
                items.push(CheckItem::fail(loose_id, Some("unsafe path".to_string())));
                continue;
            }
        };
        let target_meta = fs::symlink_metadata(&target);
        let target_len = match target_meta {
            Ok(meta) if meta.file_type().is_file() => meta.len(),
            _ => {
                items.push(CheckItem::fail(loose_id, Some("missing".to_string())));
                continue;
            }
        };
        if mode == ArchiveCheckMode::Fast {
            if target_len != loose.installed_size {
                items.push(CheckItem::fail(
                    loose_id,
                    Some(format!(
                        "size {target_len}, expected {}",
                        loose.installed_size
                    )),
                ));
            } else {
                items.push(CheckItem::ok(
                    loose_id,
                    Some(format!("size {target_len} ok (fast check)")),
                ));
            }
        } else {
            match sha256_with_cache(&mut cache, &target) {
                Ok(got) => {
                    if got == loose.installed_sha256 {
                        items.push(CheckItem::ok(loose_id, Some(format!("sha256 {got}"))));
                    } else {
                        items.push(CheckItem::fail(
                            loose_id,
                            Some(format!("sha256 {got}, expected {}", loose.installed_sha256)),
                        ));
                    }
                }
                Err(error) => items.push(CheckItem::fail(
                    loose_id,
                    Some(format!("unreadable: {}", error.detail())),
                )),
            }
        }
    }

    CheckReport::from_items(items)
}

pub fn restore_archive(game_dir: &Path, game: &BuiltGame) -> CoreResult<ArchiveRestoreReport> {
    let backup_dir = backup_dir_path(game_dir);
    if !ensure_real_backup_dir(game_dir)? {
        return Ok(ArchiveRestoreReport {
            outcome: RestoreOutcome::NothingToRestore,
            restored_files: Vec::new(),
            already_original: Vec::new(),
            kept_backup: false,
        });
    }
    let manifest = read_manifest_strict(game_dir)?;
    if manifest.recipe_kind != RecipeKind::Archive {
        return Err(CoreError::restore_refused(format!(
            "backup is for {} mode; use that mode's restore",
            recipe_kind_label(manifest.recipe_kind)
        )));
    }
    if manifest.game_id != game.id {
        return Err(CoreError::restore_refused(format!(
            "backup belongs to game {}, not {}",
            manifest.game_id, game.id
        )));
    }
    let problems = verify_backup_files(game_dir, &manifest);
    if !problems.is_empty() {
        return Err(CoreError::backup_damaged(format!(
            "backup is damaged; refusing to restore: {}",
            problems.join("; ")
        )));
    }
    let mut restored_files = Vec::new();
    let mut already_original = Vec::new();
    for item in &manifest.backed_up {
        let backup_path = safe_manifest_path(&backup_dir, &item.backup, "backup")?;
        let target = safe_manifest_path(game_dir, &item.path, "target")?;
        // Only hash the live file when its size could match the original; otherwise
        // it is clearly modified/patched and needs restoring. This avoids hashing
        // several GB of archives twice during a typical archive-mode restore.
        let target_size = fs::metadata(&target).ok().map(|meta| meta.len());
        if target_size == Some(item.size) && sha256_file(&target)? == item.sha256 {
            already_original.push(item.path.clone());
            continue;
        }
        restore_file_from_verified_backup(&backup_path, &target, &item.path, &item.sha256)?;
        restored_files.push(item.path.clone());
    }
    if let Err(error) = fs::remove_dir_all(&backup_dir) {
        return Err(CoreError::restore_failed(format!(
            "files restored but backup folder {} could not be removed: {error}",
            backup_dir.display()
        )));
    }
    Ok(ArchiveRestoreReport {
        outcome: RestoreOutcome::Restored,
        restored_files,
        already_original,
        kept_backup: false,
    })
}

pub fn detect_archive_state(
    game_dir: &Path,
    game: &BuiltGame,
    game_mod: &BuiltMod,
) -> CoreResult<ArchiveStateReport> {
    detect_archive_state_impl(game_dir, game, game_mod, ArchiveCheckMode::Full, None)
}

/// Fast state detection using metadata/size checks only (no whole-file hashing).
pub fn detect_archive_state_fast(
    game_dir: &Path,
    game: &BuiltGame,
    game_mod: &BuiltMod,
) -> CoreResult<ArchiveStateReport> {
    detect_archive_state_impl(game_dir, game, game_mod, ArchiveCheckMode::Fast, None)
}

/// Full state detection that reuses the on-disk hash cache for unchanged files.
pub fn detect_archive_state_cached(
    game_dir: &Path,
    game: &BuiltGame,
    game_mod: &BuiltMod,
    cache: &mut HashCache,
) -> CoreResult<ArchiveStateReport> {
    detect_archive_state_impl(
        game_dir,
        game,
        game_mod,
        ArchiveCheckMode::Full,
        Some(cache),
    )
}

fn detect_archive_state_impl(
    game_dir: &Path,
    game: &BuiltGame,
    game_mod: &BuiltMod,
    mode: ArchiveCheckMode,
    mut cache: Option<&mut HashCache>,
) -> CoreResult<ArchiveStateReport> {
    if !game_dir.is_dir() {
        return Err(CoreError::game_dir_invalid(format!(
            "not a directory: {}",
            game_dir.display()
        )));
    }
    if !has_archive_compat(game, game_mod) {
        return Ok(ArchiveStateReport {
            status: InstallStatus::Unsupported,
            mode: None,
            installed_mod_id: None,
            installed_version: None,
            installed_at: None,
            installed_style: None,
            check: None,
        });
    }
    let backup_dir_exists = match ensure_real_backup_dir(game_dir) {
        Ok(value) => value,
        Err(_) => {
            let check =
                check_archive_impl(game_dir, game, game_mod, None, mode, cache.as_deref_mut());
            return Ok(ArchiveStateReport {
                status: InstallStatus::BackupDamaged,
                mode: Some(InstallMode::Archive),
                installed_mod_id: None,
                installed_version: None,
                installed_at: None,
                installed_style: None,
                check: Some(check),
            });
        }
    };
    if !backup_dir_exists {
        return Ok(ArchiveStateReport {
            status: InstallStatus::NotInstalled,
            mode: None,
            installed_mod_id: None,
            installed_version: None,
            installed_at: None,
            installed_style: None,
            check: None,
        });
    }
    let manifest = match read_manifest_strict(game_dir) {
        Ok(manifest) => manifest,
        Err(_) => {
            let check =
                check_archive_impl(game_dir, game, game_mod, None, mode, cache.as_deref_mut());
            return Ok(ArchiveStateReport {
                status: InstallStatus::BackupDamaged,
                mode: Some(InstallMode::Archive),
                installed_mod_id: None,
                installed_version: None,
                installed_at: None,
                installed_style: None,
                check: Some(check),
            });
        }
    };
    let installed_mod_id = Some(manifest.mod_id.clone());
    let installed_version = Some(manifest.mod_version.clone());
    let installed_at = Some(manifest.created_at.to_rfc3339());
    let installed_style = Some(manifest.style.clone().unwrap_or_else(|| "full".to_string()));
    if manifest.recipe_kind != RecipeKind::Archive {
        return Ok(ArchiveStateReport {
            status: InstallStatus::NotInstalled,
            mode: Some(InstallMode::Overlay),
            installed_mod_id,
            installed_version,
            installed_at,
            installed_style,
            check: None,
        });
    }
    let check = check_archive_impl(game_dir, game, game_mod, None, mode, cache);
    let backup_failed = check
        .items
        .iter()
        .any(|item| item.id == "backup" && item.status == CheckItemStatus::Fail);
    let status = if backup_failed {
        InstallStatus::BackupDamaged
    } else if manifest.status == ManifestStatus::Installing {
        InstallStatus::Interrupted
    } else if !check.ok {
        InstallStatus::NeedsRepair
    } else {
        let desired = resolve_archive_style(game, game_mod, None, installed_style.as_deref())
            .and_then(|style| {
                let compat = archive_compat_for_style(game, game_mod, style)?;
                let required = required_payload_names(compat)?;
                desired_manifest_payloads(game_mod, &required)
            });
        match desired {
            Ok(desired)
                if manifest.mod_version == game_mod.version.to_string()
                    && manifest.payloads == desired =>
            {
                InstallStatus::Installed
            }
            _ => InstallStatus::UpdateAvailable,
        }
    };
    Ok(ArchiveStateReport {
        status,
        mode: Some(InstallMode::Archive),
        installed_mod_id,
        installed_version,
        installed_at,
        installed_style,
        check: Some(check),
    })
}
