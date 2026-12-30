use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Component, Path, PathBuf};

use chrono::Utc;
use walkdir::WalkDir;

use crate::archcfg::{archcfg_install_bytes, archcfg_state, strip_marker_lines};
use crate::backup;
use crate::catalog::resolve_recipe_style;
use crate::config::{APP_VERSION, ARCHCFG_REL, BACKUP_DIR, OVERLAY_DIR};
use crate::error::{CoreError, CoreResult};
use crate::fsutil::{
    atomic_write_bytes, path_is_within, remove_empty_dirs_bottom_up, safe_game_file_path,
    safe_join, sha256_bytes, sha256_file, write_probe_writable,
};
use crate::legacy::{self, LegacyConfigAction};
use crate::types::{
    is_safe_file_name, is_safe_posix_rel_path, is_sha256_hex, ArchCfgBackup, ArchCfgStrategy,
    BackupManifest, BuiltGame, BuiltMod, CheckItem, CheckItemStatus, CheckReport, ConfigLine,
    CreatedFile, InstallMode, InstallStatus, ManifestStatus, PayloadHash, RecipeKind, RestoreKind,
    RestoreOutcome,
};

// Greek copy (docs/ux-copy.md, check report table).
const LABEL_MANIFEST: &str = "Αρχείο καταγραφής";
const LABEL_BACKUP: &str = "Αντίγραφο ασφαλείας";
const LABEL_OVERLAY_FILES: &str = "Αρχεία μετάφρασης";
const LABEL_OVERLAY_FOREIGN: &str = "Ξένα αρχεία";
const LABEL_ARCHCFG_LINE: &str = "Γραμμή ..\\el_overlay";
const LABEL_ARCHCFG_CRLF: &str = "Αλλαγές γραμμής (CRLF)";
const LABEL_ARCHCFG_ORIGINAL: &str = "Αρχικό αρχείο ρυθμίσεων";
const LABEL_CONFIG_MATCHES: &str = "Τρέχον αρχείο ρυθμίσεων";
const LABEL_STYLE: &str = "Στυλ μετάφρασης";

const DETAIL_MANIFEST_OK: &str = "Το αρχείο καταγραφής είναι έγκυρο.";
const DETAIL_MANIFEST_FAIL: &str = "Το αρχείο καταγραφής λείπει ή δεν είναι έγκυρο.";
const DETAIL_BACKUP_OK: &str = "Το αντίγραφο ασφαλείας είναι πλήρες.";
const DETAIL_BACKUP_FAIL: &str = "Το αντίγραφο ασφαλείας λείπει ή είναι κατεστραμμένο.";
const DETAIL_OVERLAY_FILES_OK: &str = "Όλα τα αρχεία της μετάφρασης είναι στη θέση τους.";
const DETAIL_OVERLAY_FILES_FAIL: &str = "Λείπει ή άλλαξε αρχείο της μετάφρασης.";
const DETAIL_OVERLAY_FOREIGN_OK: &str = "Δεν υπάρχουν ξένα αρχεία στον φάκελο el_overlay.";
const DETAIL_OVERLAY_FOREIGN_FAIL: &str =
    "Υπάρχουν αρχεία στο el_overlay που δεν ανήκουν στη μετάφραση.";
const DETAIL_ARCHCFG_LINE_OK: &str = "Η γραμμή ..\\el_overlay είναι στη σωστή θέση.";
const DETAIL_ARCHCFG_LINE_FAIL: &str =
    "Η γραμμή ..\\el_overlay λείπει ή υπάρχει πάνω από μία φορά.";
const DETAIL_ARCHCFG_CRLF_OK: &str = "Το default.archcfg διατηρεί CRLF.";
const DETAIL_ARCHCFG_CRLF_FAIL: &str = "Το default.archcfg έχει γραμμές με LF.";
const DETAIL_ARCHCFG_ORIGINAL_OK: &str = "Το αρχικό default.archcfg ταιριάζει με το αντίγραφο.";
const DETAIL_ARCHCFG_ORIGINAL_FAIL: &str =
    "Το αρχικό default.archcfg δεν ταιριάζει με το αντίγραφο.";
const DETAIL_CONFIG_MATCHES_OK: &str = "Το default.archcfg ταιριάζει με την εγκατάσταση.";
const DETAIL_CONFIG_MATCHES_FAIL: &str = "Το default.archcfg άλλαξε μετά την εγκατάσταση.";
const DETAIL_STYLE_OK: &str = "Το στυλ μετάφρασης είναι το σωστό.";
const DETAIL_STYLE_FAIL: &str = "Το εγκατεστημένο στυλ μετάφρασης δεν είναι το ζητούμενο.";

const MSG_NOT_INSTALLED: &str = "Δεν έχει εγκατασταθεί μετάφραση.";
const MSG_INSTALLED: &str = "Η μετάφραση είναι εγκατεστημένη.";
const MSG_UPDATE_AVAILABLE: &str = "Υπάρχει διαθέσιμη ενημέρωση για τη μετάφραση.";
const MSG_NEEDS_REPAIR: &str = "Η εγκατάσταση χρειάζεται επιδιόρθωση.";
const MSG_LEGACY: &str = "Βρέθηκε παλαιότερη εγκατάσταση (φάκελος _greek_mod_backup).";
const MSG_LEGACY_DAMAGED: &str = "Ο φάκελος _greek_mod_backup δεν έχει έγκυρο αρχείο καταγραφής.";
const MSG_BACKUP_DAMAGED: &str = "Το αντίγραφο ασφαλείας λείπει ή είναι κατεστραμμένο.";
const MSG_INTERRUPTED: &str =
    "Η προηγούμενη εγκατάσταση διακόπηκε. Κάνε Επαναφορά και δοκίμασε ξανά.";
const MSG_FOREIGN_OVERLAY: &str =
    "Υπάρχουν αρχεία στον φάκελο el_overlay που δεν ανήκουν στη μετάφραση.";
const MSG_UNSUPPORTED: &str = "Αυτή η κατάσταση δεν υποστηρίζεται.";

/// Greek fallback label for a check item id (docs/ux-copy.md).
pub fn check_item_label_el(id: &str) -> &'static str {
    match id {
        "manifest" => LABEL_MANIFEST,
        "backup" => LABEL_BACKUP,
        "overlay_files" => LABEL_OVERLAY_FILES,
        "overlay_foreign" => LABEL_OVERLAY_FOREIGN,
        "archcfg_line" => LABEL_ARCHCFG_LINE,
        "archcfg_crlf" => LABEL_ARCHCFG_CRLF,
        "archcfg_original_match" => LABEL_ARCHCFG_ORIGINAL,
        "config_matches_manifest" => LABEL_CONFIG_MATCHES,
        "style" => LABEL_STYLE,
        _ => "",
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InstallOutcome {
    Installed,
    Updated,
    Repaired,
    Unchanged,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InstallReport {
    pub game_id: String,
    pub mod_id: String,
    pub version: String,
    pub mode: InstallMode,
    pub installed_path: PathBuf,
    pub backup_dir: PathBuf,
    pub outcome: InstallOutcome,
    pub changed: bool,
    pub files_written: Vec<String>,
    pub files_removed: Vec<String>,
    pub files_kept: Vec<String>,
    pub check: CheckReport,
}

#[doc(hidden)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InstallStage {
    AfterBackup,
    AfterFirstOverlayWrite,
    AfterOverlayWrites,
    AfterConfigWrite,
    BeforeFinalize,
    AfterFinalize,
}

#[derive(Debug, Clone, Default)]
pub struct InstallOptions {
    #[doc(hidden)]
    pub test_fail_stage: Option<InstallStage>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConfigRestoreAction {
    LeftOriginal,
    RestoredOriginal,
    StrippedMarker { removed: usize },
    UnchangedNoMarker,
    NotApplicable,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RestoreReport {
    pub kind: RestoreKind,
    pub outcome: RestoreOutcome,
    pub kept_backup: bool,
    pub backup_dir: Option<PathBuf>,
    pub removed_files: Vec<String>,
    pub kept_files: Vec<String>,
    pub config_action: ConfigRestoreAction,
    pub removed_backup: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InstallState {
    pub status: InstallStatus,
    pub installed_mod_id: Option<String>,
    pub installed_version: Option<String>,
    pub installed_at: Option<String>,
    pub mode: Option<InstallMode>,
    pub installed_style: Option<String>,
    pub check: Option<CheckReport>,
    pub message_el: Option<String>,
}

fn nothing_to_restore_report() -> RestoreReport {
    RestoreReport {
        kind: RestoreKind::None,
        outcome: RestoreOutcome::NothingToRestore,
        kept_backup: false,
        backup_dir: None,
        removed_files: Vec::new(),
        kept_files: Vec::new(),
        config_action: ConfigRestoreAction::NotApplicable,
        removed_backup: false,
    }
}

fn path_to_rel_posix(root: &Path, path: &Path) -> Option<String> {
    let rel = path.strip_prefix(root).ok()?;
    let mut parts = Vec::new();
    for component in rel.components() {
        match component {
            Component::Normal(value) => parts.push(value.to_str()?.to_string()),
            Component::CurDir => {}
            _ => return None,
        }
    }
    Some(parts.join("/"))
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

#[derive(Debug, Clone)]
struct PlannedOverlayFile {
    dest_rel: String,
    payload: String,
    sha256: String,
    size: u64,
}

struct RecipePlan {
    style_id: String,
    config_rel: String,
    config_line: String,
    config_strategy: ArchCfgStrategy,
    files: Vec<PlannedOverlayFile>,
}

#[derive(Debug)]
struct WriteAction {
    rel: String,
    dest: PathBuf,
    bytes: Vec<u8>,
    previous: Option<Vec<u8>>,
    expected_sha: String,
}

#[derive(Debug)]
struct RemovedAction {
    rel: String,
    path: PathBuf,
    bytes: Vec<u8>,
    expected_sha: String,
}

struct InstallJournal {
    archcfg_path: PathBuf,
    prior_config: Vec<u8>,
    config_touched: bool,
    backup_dir: PathBuf,
    backup_dir_created: bool,
    superseded_to: Option<PathBuf>,
    prior_manifest_bytes: Option<Vec<u8>>,
    prior_manifest: Option<BackupManifest>,
    manifest: BackupManifest,
    writes: Vec<WriteAction>,
    write_applied: Vec<bool>,
    removals: Vec<RemovedAction>,
    removal_applied: Vec<bool>,
    cleanup_dirs: Vec<PathBuf>,
    files_written: Vec<String>,
    files_removed: Vec<String>,
    files_kept: Vec<String>,
}

impl InstallJournal {
    fn rollback(&mut self) -> Vec<String> {
        let mut problems = Vec::new();

        if self.config_touched {
            match atomic_write_bytes(&self.archcfg_path, &self.prior_config) {
                Ok(()) => match fs::read(&self.archcfg_path) {
                    Ok(bytes) if bytes == self.prior_config => {}
                    Ok(_) => problems.push(format!(
                        "config {} content mismatch after rollback",
                        self.archcfg_path.display()
                    )),
                    Err(error) => problems.push(format!(
                        "config {} unreadable after rollback: {error}",
                        self.archcfg_path.display()
                    )),
                },
                Err(error) => problems.push(format!(
                    "restore config {}: {error}",
                    self.archcfg_path.display()
                )),
            }
        }

        for index in 0..self.removals.len() {
            if !self.removal_applied[index] {
                continue;
            }
            let action = &self.removals[index];
            match atomic_write_bytes(&action.path, &action.bytes) {
                Ok(()) => match fs::read(&action.path) {
                    Ok(bytes) if bytes == action.bytes => {}
                    Ok(_) => problems.push(format!(
                        "removed file {} content mismatch after rollback",
                        action.rel
                    )),
                    Err(error) => problems.push(format!(
                        "removed file {} unreadable after rollback: {error}",
                        action.rel
                    )),
                },
                Err(error) => {
                    problems.push(format!("restore removed file {}: {error}", action.rel))
                }
            }
        }

        for index in (0..self.writes.len()).rev() {
            if !self.write_applied[index] {
                continue;
            }
            let action = &self.writes[index];
            match &action.previous {
                Some(previous) => match atomic_write_bytes(&action.dest, previous) {
                    Ok(()) => match fs::read(&action.dest) {
                        Ok(bytes) if &bytes == previous => {}
                        Ok(_) => problems.push(format!(
                            "overlay file {} content mismatch after rollback",
                            action.rel
                        )),
                        Err(error) => problems.push(format!(
                            "overlay file {} unreadable after rollback: {error}",
                            action.rel
                        )),
                    },
                    Err(error) => {
                        problems.push(format!("restore overlay file {}: {error}", action.rel))
                    }
                },
                None => match fs::remove_file(&action.dest) {
                    Ok(()) => {}
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                    Err(error) => problems.push(format!(
                        "remove created overlay file {}: {error}",
                        action.rel
                    )),
                },
            }
        }

        if problems.is_empty() {
            remove_empty_dirs_bottom_up(self.cleanup_dirs.clone());
            if self.backup_dir_created || self.superseded_to.is_some() {
                if self.backup_dir.exists() {
                    if let Err(error) = fs::remove_dir_all(&self.backup_dir) {
                        problems.push(format!(
                            "remove new backup dir {}: {error}",
                            self.backup_dir.display()
                        ));
                    }
                }
                if problems.is_empty() {
                    if let Some(old) = &self.superseded_to {
                        if let Err(error) = fs::rename(old, &self.backup_dir) {
                            problems.push(format!(
                                "restore superseded backup {}: {error}",
                                old.display()
                            ));
                        }
                    }
                }
            } else if let Some(prior_bytes) = &self.prior_manifest_bytes {
                if let Err(error) =
                    atomic_write_bytes(backup::manifest_path(&self.backup_dir), prior_bytes)
                {
                    problems.push(format!("restore prior manifest: {error}"));
                }
            } else if let Some(prior_manifest) = &self.prior_manifest {
                let mut restored = prior_manifest.clone();
                if let Err(error) = backup::save_manifest(&self.backup_dir, &mut restored) {
                    problems.push(format!("restore prior manifest: {error}"));
                }
            }
        }

        if !problems.is_empty() && self.backup_dir.exists() {
            let mut interrupted = self.manifest.clone();
            interrupted.status = ManifestStatus::Installing;
            if let Err(error) = backup::save_manifest(&self.backup_dir, &mut interrupted) {
                problems.push(format!("save interrupted manifest: {error}"));
            }
        }
        problems
    }
}

fn maybe_trigger(options: &InstallOptions, current: InstallStage) -> CoreResult<()> {
    if options.test_fail_stage == Some(current) {
        Err(CoreError::install_failed(format!(
            "injected failure at {current:?}"
        )))
    } else {
        Ok(())
    }
}

fn validate_payload_spec_structure(
    payload: &crate::types::PayloadSpec,
) -> CoreResult<BTreeMap<String, crate::types::PayloadFile>> {
    let mut map = BTreeMap::new();
    for file in &payload.files {
        if !is_safe_file_name(&file.name) {
            return Err(CoreError::payload_unsafe_path(format!(
                "payload file name is unsafe: {:?}",
                file.name
            )));
        }
        if !is_sha256_hex(&file.sha256) {
            return Err(CoreError::payload_extract_failed(format!(
                "payload file {} has invalid sha256 {:?}",
                file.name, file.sha256
            )));
        }
        if map.insert(file.name.clone(), file.clone()).is_some() {
            return Err(CoreError::payload_extract_failed(format!(
                "duplicate payload file in spec: {}",
                file.name
            )));
        }
    }
    Ok(map)
}

fn validate_payload_dir(
    payload_dir: &Path,
    spec_map: &BTreeMap<String, crate::types::PayloadFile>,
) -> CoreResult<()> {
    let metadata = fs::symlink_metadata(payload_dir).map_err(|error| {
        CoreError::payload_extract_failed(format!(
            "payload staging directory {} is missing: {error}",
            payload_dir.display()
        ))
    })?;
    if !metadata.file_type().is_dir() {
        return Err(CoreError::payload_extract_failed(format!(
            "payload staging path {} is not a directory",
            payload_dir.display()
        )));
    }
    for (name, expected) in spec_map {
        let path = safe_join(payload_dir, name)?;
        let metadata = fs::symlink_metadata(&path).map_err(|error| {
            CoreError::payload_extract_failed(format!(
                "payload file {name} is missing from staging: {error}"
            ))
        })?;
        if !metadata.file_type().is_file() {
            return Err(CoreError::payload_extract_failed(format!(
                "payload file {name} is not a regular file"
            )));
        }
        if metadata.len() != expected.size {
            return Err(CoreError::payload_hash_mismatch(format!(
                "payload file {name} size mismatch: expected {} bytes, found {}",
                expected.size,
                metadata.len()
            )));
        }
        let actual = sha256_file(&path)?;
        if !actual.eq_ignore_ascii_case(&expected.sha256) {
            return Err(CoreError::payload_hash_mismatch(format!(
                "payload file {name} sha256 mismatch: expected {}, got {actual}",
                expected.sha256
            )));
        }
    }
    Ok(())
}

fn build_recipe_plan(
    game: &BuiltGame,
    game_mod: &BuiltMod,
    spec_map: &BTreeMap<String, crate::types::PayloadFile>,
    style_id: Option<&str>,
) -> CoreResult<RecipePlan> {
    if game_mod.game_id != game.id {
        return Err(CoreError::install_failed(format!(
            "mod {} belongs to game {}, not {}",
            game_mod.id, game_mod.game_id, game.id
        )));
    }
    if game_mod.recipe.kind != RecipeKind::Overlay {
        return Err(CoreError::install_failed(format!(
            "mod {} recipe is {:?}, not overlay",
            game_mod.id, game_mod.recipe.kind
        )));
    }
    let style = resolve_recipe_style(&game_mod.recipe, style_id)?;
    let config_line = &game_mod.recipe.config_line;
    if !is_safe_posix_rel_path(&config_line.path) {
        return Err(CoreError::payload_unsafe_path(format!(
            "recipe config path is unsafe: {:?}",
            config_line.path
        )));
    }
    if config_line.line.is_empty()
        || config_line.line.contains('\r')
        || config_line.line.contains('\n')
    {
        return Err(CoreError::install_failed(
            "recipe config line must be a single non-empty line",
        ));
    }
    if style.files.is_empty() {
        return Err(CoreError::install_failed(
            "recipe overlay file list is empty",
        ));
    }
    let mut dests = BTreeSet::new();
    let mut files = Vec::new();
    for file in &style.files {
        if !is_safe_posix_rel_path(&file.dest) || !file.dest.starts_with(&format!("{OVERLAY_DIR}/"))
        {
            return Err(CoreError::payload_unsafe_path(format!(
                "recipe destination must stay inside {OVERLAY_DIR}/: {:?}",
                file.dest
            )));
        }
        if !is_safe_file_name(&file.payload_file) {
            return Err(CoreError::payload_unsafe_path(format!(
                "recipe payload_file is unsafe: {:?}",
                file.payload_file
            )));
        }
        if !dests.insert(file.dest.clone()) {
            return Err(CoreError::install_failed(format!(
                "duplicate recipe destination: {}",
                file.dest
            )));
        }
        let expected = spec_map.get(&file.payload_file).ok_or_else(|| {
            CoreError::payload_extract_failed(format!(
                "recipe references payload file {:?} missing from payload spec",
                file.payload_file
            ))
        })?;
        files.push(PlannedOverlayFile {
            dest_rel: file.dest.clone(),
            payload: file.payload_file.clone(),
            sha256: expected.sha256.clone(),
            size: expected.size,
        });
    }
    Ok(RecipePlan {
        style_id: style.id.clone(),
        config_rel: config_line.path.clone(),
        config_line: config_line.line.clone(),
        config_strategy: config_line.strategy,
        files,
    })
}

fn validate_overlay_recipe_basics<'a>(
    game: &BuiltGame,
    game_mod: &'a BuiltMod,
) -> CoreResult<&'a ConfigLine> {
    if game_mod.game_id != game.id {
        return Err(CoreError::install_failed(format!(
            "mod {} belongs to game {}, not {}",
            game_mod.id, game_mod.game_id, game.id
        )));
    }
    if game_mod.recipe.kind != RecipeKind::Overlay {
        return Err(CoreError::install_failed(format!(
            "mod {} recipe is {:?}, not overlay",
            game_mod.id, game_mod.recipe.kind
        )));
    }
    let config_line = &game_mod.recipe.config_line;
    if !is_safe_posix_rel_path(&config_line.path) {
        return Err(CoreError::payload_unsafe_path(format!(
            "recipe config path is unsafe: {:?}",
            config_line.path
        )));
    }
    if config_line.line.is_empty()
        || config_line.line.contains('\r')
        || config_line.line.contains('\n')
    {
        return Err(CoreError::install_failed(
            "recipe config line must be a single non-empty line",
        ));
    }
    Ok(config_line)
}

fn default_style_id(game_mod: &BuiltMod) -> String {
    game_mod
        .recipe
        .styles
        .first()
        .map(|style| style.id.clone())
        .unwrap_or_else(|| "full".to_string())
}

fn manifest_style_id(game_mod: &BuiltMod, manifest: &BackupManifest) -> String {
    manifest
        .style
        .clone()
        .unwrap_or_else(|| default_style_id(game_mod))
}

struct ExistingBackup {
    manifest: BackupManifest,
    original_bytes: Vec<u8>,
    raw_manifest_bytes: Vec<u8>,
}

fn load_existing_backup(
    game_dir: &Path,
    game: &BuiltGame,
    game_mod: &BuiltMod,
    config_rel: &str,
) -> CoreResult<Option<ExistingBackup>> {
    let backup_dir = backup::backup_dir(game_dir);
    let metadata = match fs::symlink_metadata(&backup_dir) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => {
            return Err(CoreError::backup_damaged(format!(
                "backup path {} is unreadable: {error}",
                backup_dir.display()
            )));
        }
    };
    if !metadata.file_type().is_dir() {
        return Err(CoreError::backup_damaged(format!(
            "backup path {} exists but is not a directory",
            backup_dir.display()
        )));
    }
    let manifest = match backup::try_load_manifest(&backup_dir)? {
        Some(manifest) => manifest,
        None => {
            return Err(CoreError::backup_damaged(format!(
                "backup folder {} exists without manifest.json",
                backup_dir.display()
            )));
        }
    };
    if manifest.game_id != game.id
        || manifest.mod_id != game_mod.id
        || manifest.recipe_kind != RecipeKind::Overlay
    {
        return Err(CoreError::backup_exists(format!(
            "existing backup belongs to game={} mod={} kind={:?}",
            manifest.game_id, manifest.mod_id, manifest.recipe_kind
        )));
    }
    if manifest.status != ManifestStatus::Installed {
        return Err(CoreError::install_interrupted(format!(
            "existing backup at {} is not in installed state",
            backup_dir.display()
        )));
    }
    backup::verify_backup(&backup_dir, &manifest)?;
    let archcfg = manifest
        .archcfg
        .as_ref()
        .ok_or_else(|| CoreError::backup_damaged("manifest has no archcfg record"))?;
    if archcfg.path != config_rel {
        return Err(CoreError::backup_damaged(format!(
            "manifest archcfg path {:?} does not match recipe path {:?}",
            archcfg.path, config_rel
        )));
    }
    let entry = backup::find_backup_entry(&manifest, &archcfg.path).ok_or_else(|| {
        CoreError::backup_damaged("manifest has no backed_up entry for default.archcfg")
    })?;
    let original_path = backup::backup_path_for(&backup_dir, &entry.backup)?;
    let metadata = fs::symlink_metadata(&original_path).map_err(|error| {
        CoreError::backup_damaged(format!(
            "backup original config {} is missing: {error}",
            original_path.display()
        ))
    })?;
    if !metadata.file_type().is_file() {
        return Err(CoreError::backup_damaged(format!(
            "backup original config {} is not a regular file",
            original_path.display()
        )));
    }
    let original_bytes = fs::read(&original_path).map_err(|error| {
        CoreError::backup_damaged(format!(
            "backup original config {} is unreadable: {error}",
            original_path.display()
        ))
    })?;
    if sha256_bytes(&original_bytes) != archcfg.original_sha256
        || original_bytes.len() as u64 != archcfg.original_size
        || !entry.sha256.eq_ignore_ascii_case(&archcfg.original_sha256)
    {
        return Err(CoreError::backup_damaged(
            "backup original config does not match manifest hash/size",
        ));
    }
    let raw_manifest_bytes = fs::read(backup::manifest_path(&backup_dir))
        .map_err(|error| CoreError::backup_damaged(format!("manifest is unreadable: {error}")))?;
    Ok(Some(ExistingBackup {
        manifest,
        original_bytes,
        raw_manifest_bytes,
    }))
}

fn unique_superseded_path(game_dir: &Path) -> PathBuf {
    let stamp = Utc::now().format("%Y%m%dT%H%M%SZ").to_string();
    let mut candidate = game_dir.join(format!("{BACKUP_DIR}.superseded-{stamp}"));
    let mut index = 1;
    while fs::symlink_metadata(&candidate).is_ok() {
        candidate = game_dir.join(format!("{BACKUP_DIR}.superseded-{stamp}-{index}"));
        index += 1;
    }
    candidate
}

fn check_existing_parents(game_dir: &Path, dest_rel: &str) -> CoreResult<()> {
    let parts: Vec<&str> = dest_rel.split('/').collect();
    if parts.len() <= 1 {
        return Ok(());
    }
    let mut current = game_dir.to_path_buf();
    for part in &parts[..parts.len() - 1] {
        current.push(part);
        match fs::symlink_metadata(&current) {
            Ok(metadata) if metadata.file_type().is_dir() => {}
            Ok(_) => {
                return Err(CoreError::overlay_foreign_files(format!(
                    "{} is not a directory (needed for {dest_rel})",
                    current.display()
                )));
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => break,
            Err(error) => return Err(CoreError::io(current.display(), error)),
        }
    }
    Ok(())
}

fn overlay_scan_foreign(game_dir: &Path, allowed: &BTreeSet<String>) -> CoreResult<Vec<String>> {
    let overlay_root = game_dir.join(OVERLAY_DIR);
    let metadata = match fs::symlink_metadata(&overlay_root) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(CoreError::io(overlay_root.display(), error)),
    };
    if !metadata.file_type().is_dir() {
        return Ok(vec![OVERLAY_DIR.to_string()]);
    }
    let mut foreign = Vec::new();
    for entry in WalkDir::new(&overlay_root).follow_links(false).min_depth(1) {
        let entry = match entry {
            Ok(entry) => entry,
            Err(error) => {
                return Err(CoreError::overlay_foreign_files(format!(
                    "cannot read {OVERLAY_DIR}: {error}"
                )));
            }
        };
        let file_type = entry.file_type();
        if file_type.is_dir() {
            continue;
        }
        let rel = path_to_rel_posix(game_dir, entry.path())
            .unwrap_or_else(|| entry.path().display().to_string());
        if !file_type.is_file() || !allowed.contains(&rel) {
            foreign.push(rel);
        }
    }
    foreign.sort();
    Ok(foreign)
}

fn overlay_has_any_entries(game_dir: &Path) -> bool {
    let overlay_root = game_dir.join(OVERLAY_DIR);
    let metadata = match fs::symlink_metadata(&overlay_root) {
        Ok(metadata) => metadata,
        Err(_) => return false,
    };
    if !metadata.file_type().is_dir() {
        return true;
    }
    for entry in WalkDir::new(&overlay_root).follow_links(false).min_depth(1) {
        match entry {
            Ok(entry) => {
                if !entry.file_type().is_dir() {
                    return true;
                }
            }
            Err(_) => return true,
        }
    }
    false
}

/// Install or update a Greek overlay for `game_mod`.
pub fn install_overlay(
    game_dir: &Path,
    game: &BuiltGame,
    game_mod: &BuiltMod,
    payload_dir: &Path,
) -> CoreResult<InstallReport> {
    install_overlay_with_options(
        game_dir,
        game,
        game_mod,
        payload_dir,
        &InstallOptions::default(),
    )
}

pub fn install_overlay_with_style(
    game_dir: &Path,
    game: &BuiltGame,
    game_mod: &BuiltMod,
    payload_dir: &Path,
    style: Option<&str>,
) -> CoreResult<InstallReport> {
    install_overlay_impl(
        game_dir,
        game,
        game_mod,
        payload_dir,
        &InstallOptions::default(),
        style,
    )
}

pub fn install_overlay_with_options(
    game_dir: &Path,
    game: &BuiltGame,
    game_mod: &BuiltMod,
    payload_dir: &Path,
    options: &InstallOptions,
) -> CoreResult<InstallReport> {
    install_overlay_impl(game_dir, game, game_mod, payload_dir, options, None)
}

fn install_overlay_impl(
    game_dir: &Path,
    game: &BuiltGame,
    game_mod: &BuiltMod,
    payload_dir: &Path,
    options: &InstallOptions,
    style: Option<&str>,
) -> CoreResult<InstallReport> {
    // ---- preflight (must not modify the game tree) ----
    let metadata = fs::symlink_metadata(game_dir)
        .map_err(|error| CoreError::game_dir_invalid(format!("{}: {error}", game_dir.display())))?;
    if !metadata.file_type().is_dir() {
        return Err(CoreError::game_dir_invalid(format!(
            "{} is not a directory",
            game_dir.display()
        )));
    }

    let config_line = validate_overlay_recipe_basics(game, game_mod)?;
    let spec_map = validate_payload_spec_structure(&game_mod.payload)?;
    validate_payload_dir(payload_dir, &spec_map)?;

    let archcfg_path = safe_game_file_path(game_dir, &config_line.path)?;
    let config_meta = match fs::symlink_metadata(&archcfg_path) {
        Ok(meta) => meta,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Err(CoreError::config_archcfg_missing(format!(
                "{} is missing",
                config_line.path
            )));
        }
        Err(error) => {
            return Err(CoreError::io(archcfg_path.display(), error));
        }
    };
    if !config_meta.file_type().is_file() {
        return Err(CoreError::config_archcfg_missing(format!(
            "{} is not a regular file",
            config_line.path
        )));
    }
    let current_config =
        fs::read(&archcfg_path).map_err(|error| CoreError::io(archcfg_path.display(), error))?;
    let current_state = archcfg_state(&current_config, config_line.strategy);
    if config_line.require_crlf && !current_state.crlf_ok {
        return Err(CoreError::config_invalid_crlf(format!(
            "{} contains {} LF-only line(s)",
            config_line.path, current_state.lf_only_lines
        )));
    }

    let existing = load_existing_backup(game_dir, game, game_mod, &config_line.path)?;
    let explicit_style = style.map(str::to_string);
    let preserved_style = existing.as_ref().and_then(|info| {
        info.manifest
            .style
            .clone()
            .filter(|id| game_mod.recipe.styles.iter().any(|style| &style.id == id))
    });
    let target_style = explicit_style.or(preserved_style);
    let plan = build_recipe_plan(game, game_mod, &spec_map, target_style.as_deref())?;
    if existing.is_none() && legacy::legacy_backup_present(game_dir) {
        return Err(CoreError::legacy_install_present(format!(
            "found legacy backup directory {}",
            legacy::legacy_backup_dir(game_dir).display()
        )));
    }
    let current_sha = sha256_bytes(&current_config);
    let (original_config, supersede_existing) = match &existing {
        Some(info) => {
            let archcfg = info
                .manifest
                .archcfg
                .as_ref()
                .ok_or_else(|| CoreError::backup_damaged("manifest has no archcfg record"))?;
            // The marker line is ours: an edited config whose non-marker bytes
            // still equal the pristine original keeps that backup. Otherwise
            // the marker-stripped edited config becomes the new baseline, so
            // a later restore removes the marker but preserves user edits.
            let stripped_current = strip_marker_lines(&current_config).0;
            if current_sha == archcfg.original_sha256
                || current_sha == archcfg.installed_sha256
                || stripped_current == info.original_bytes
            {
                (info.original_bytes.clone(), false)
            } else {
                (stripped_current, true)
            }
        }
        None => (current_config.clone(), false),
    };
    let desired_config = archcfg_install_bytes(&original_config, plan.config_strategy);
    let desired_state = archcfg_state(&desired_config, plan.config_strategy);
    if !desired_state.active {
        return Err(CoreError::install_failed(
            "configured marker line cannot be placed canonically",
        ));
    }

    let prior_created: BTreeMap<String, String> = existing
        .as_ref()
        .map(|info| {
            info.manifest
                .created
                .iter()
                .map(|item| (item.path.clone(), item.sha256.clone()))
                .collect()
        })
        .unwrap_or_default();

    let mut allowed: BTreeSet<String> = plan.files.iter().map(|f| f.dest_rel.clone()).collect();
    allowed.extend(prior_created.keys().cloned());
    let foreign = overlay_scan_foreign(game_dir, &allowed)?;
    if !foreign.is_empty() {
        return Err(CoreError::overlay_foreign_files(format!(
            "unexpected file(s) in {OVERLAY_DIR}: {}",
            foreign.join(", ")
        )));
    }

    if !write_probe_writable(game_dir) {
        return Err(CoreError::game_dir_not_writable(format!(
            "cannot write into {}",
            game_dir.display()
        )));
    }

    // Plan overlay writes and stale removals.
    let mut writes: Vec<WriteAction> = Vec::new();
    for file in &plan.files {
        let dest = safe_join(game_dir, &file.dest_rel)?;
        if !path_is_within(game_dir, &dest) {
            return Err(CoreError::payload_unsafe_path(format!(
                "destination escapes game directory: {}",
                file.dest_rel
            )));
        }
        check_existing_parents(game_dir, &file.dest_rel)?;
        let dest = safe_game_file_path(game_dir, &file.dest_rel)?;
        let previous = match fs::symlink_metadata(&dest) {
            Ok(meta) => {
                if !meta.file_type().is_file() {
                    return Err(CoreError::overlay_foreign_files(format!(
                        "{} exists and is not a regular file",
                        file.dest_rel
                    )));
                }
                Some(fs::read(&dest).map_err(|error| CoreError::io(dest.display(), error))?)
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
            Err(error) => return Err(CoreError::io(dest.display(), error)),
        };
        if let Some(prev) = &previous {
            if sha256_bytes(prev).eq_ignore_ascii_case(&file.sha256) {
                continue;
            }
            if !prior_created.contains_key(&file.dest_rel) {
                return Err(CoreError::overlay_foreign_files(format!(
                    "{} already exists with different content",
                    file.dest_rel
                )));
            }
        }
        let src = safe_join(payload_dir, &file.payload)?;
        let bytes = fs::read(&src).map_err(|error| {
            CoreError::payload_extract_failed(format!(
                "failed to read payload file {}: {error}",
                src.display()
            ))
        })?;
        if bytes.len() as u64 != file.size
            || !sha256_bytes(&bytes).eq_ignore_ascii_case(&file.sha256)
        {
            return Err(CoreError::payload_hash_mismatch(format!(
                "payload file {} changed after verification",
                file.payload
            )));
        }
        writes.push(WriteAction {
            rel: file.dest_rel.clone(),
            dest,
            bytes,
            previous,
            expected_sha: file.sha256.clone(),
        });
    }

    let new_dest_set: BTreeSet<String> = plan.files.iter().map(|f| f.dest_rel.clone()).collect();
    let mut removals: Vec<RemovedAction> = Vec::new();
    let mut files_kept: Vec<String> = Vec::new();
    if let Some(info) = &existing {
        for item in &info.manifest.created {
            if new_dest_set.contains(&item.path) {
                continue;
            }
            let dest = safe_join(game_dir, &item.path)?;
            if !path_is_within(game_dir, &dest) {
                return Err(CoreError::payload_unsafe_path(format!(
                    "stale overlay path escapes game directory: {}",
                    item.path
                )));
            }
            let dest = safe_game_file_path(game_dir, &item.path)?;
            let metadata = match fs::symlink_metadata(&dest) {
                Ok(metadata) => metadata,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
                Err(error) => return Err(CoreError::io(dest.display(), error)),
            };
            if metadata.file_type().is_file() {
                let sha = sha256_file(&dest)?;
                if sha.eq_ignore_ascii_case(&item.sha256) {
                    let bytes =
                        fs::read(&dest).map_err(|error| CoreError::io(dest.display(), error))?;
                    removals.push(RemovedAction {
                        rel: item.path.clone(),
                        path: dest,
                        bytes,
                        expected_sha: item.sha256.clone(),
                    });
                } else {
                    files_kept.push(item.path.clone());
                }
            } else {
                files_kept.push(item.path.clone());
            }
        }
    }

    let version_str = game_mod.version.to_string();
    let original_sha = sha256_bytes(&original_config);
    let desired_sha = sha256_bytes(&desired_config);
    let expected_payloads: BTreeMap<String, PayloadHash> = plan
        .files
        .iter()
        .filter_map(|file| {
            game_mod
                .payload
                .files
                .iter()
                .find(|payload| payload.name == file.payload)
                .map(|payload| {
                    (
                        payload.name.clone(),
                        PayloadHash {
                            sha256: payload.sha256.clone(),
                            size: payload.size,
                        },
                    )
                })
        })
        .collect();
    let expected_created: Vec<CreatedFile> = plan
        .files
        .iter()
        .map(|file| CreatedFile {
            path: file.dest_rel.clone(),
            payload: file.payload.clone(),
            sha256: file.sha256.clone(),
            size: file.size,
        })
        .collect();
    let config_changed_needed = desired_config != current_config;
    let fresh_backup = existing.is_none() || supersede_existing;

    if let Some(info) = &existing {
        if !supersede_existing {
            let m = &info.manifest;
            let arch_ok = m.archcfg.as_ref().is_some_and(|archcfg| {
                archcfg.path == plan.config_rel
                    && archcfg.line == plan.config_line
                    && archcfg.original_sha256 == original_sha
                    && archcfg.original_size == original_config.len() as u64
                    && archcfg.installed_sha256 == desired_sha
                    && archcfg.installed_size == desired_config.len() as u64
                    && archcfg.strategy == plan.config_strategy
            });
            let up_to_date = m.status == ManifestStatus::Installed
                && m.style.as_deref() == Some(plan.style_id.as_str())
                && m.mod_version == version_str
                && m.payloads == expected_payloads
                && m.created == expected_created
                && arch_ok
                && writes.is_empty()
                && removals.is_empty()
                && !config_changed_needed
                && files_kept.is_empty();
            if up_to_date {
                let check = check_overlay_with_style(
                    game_dir,
                    game,
                    &game_mod.id,
                    Some(plan.style_id.as_str()),
                );
                return Ok(InstallReport {
                    game_id: game.id.clone(),
                    mod_id: game_mod.id.clone(),
                    version: version_str,
                    mode: InstallMode::Overlay,
                    installed_path: game_dir.to_path_buf(),
                    backup_dir: backup::backup_dir(game_dir),
                    outcome: InstallOutcome::Unchanged,
                    changed: false,
                    files_written: Vec::new(),
                    files_removed: Vec::new(),
                    files_kept: Vec::new(),
                    check,
                });
            }
        }
    }

    let style_changed = existing
        .as_ref()
        .is_some_and(|info| info.manifest.style.as_deref() != Some(plan.style_id.as_str()));
    let outcome = match &existing {
        None => InstallOutcome::Installed,
        Some(info) if info.manifest.mod_version != version_str || style_changed => {
            InstallOutcome::Updated
        }
        Some(_) => InstallOutcome::Repaired,
    };

    let now = Utc::now();
    let backup_dir = backup::backup_dir(game_dir);
    let manifest = BackupManifest {
        manifest_version: backup::MANIFEST_VERSION,
        tool: backup::TOOL_NAME.to_string(),
        app_version: APP_VERSION.to_string(),
        game_id: game.id.clone(),
        mod_id: game_mod.id.clone(),
        mod_version: version_str.clone(),
        recipe_kind: RecipeKind::Overlay,
        style: Some(plan.style_id.clone()),
        status: ManifestStatus::Installing,
        created_at: if fresh_backup {
            now
        } else {
            existing
                .as_ref()
                .map(|info| info.manifest.created_at)
                .unwrap_or(now)
        },
        updated_at: now,
        game_dir: game_dir.display().to_string(),
        archcfg: Some(ArchCfgBackup {
            path: plan.config_rel.clone(),
            line: plan.config_line.clone(),
            original_sha256: original_sha.clone(),
            original_size: original_config.len() as u64,
            installed_sha256: desired_sha.clone(),
            installed_size: desired_config.len() as u64,
            strategy: plan.config_strategy,
        }),
        backed_up: if fresh_backup {
            Vec::new()
        } else {
            existing
                .as_ref()
                .map(|info| info.manifest.backed_up.clone())
                .unwrap_or_default()
        },
        payloads: expected_payloads.clone(),
        created: expected_created.clone(),
        archives: if fresh_backup {
            Vec::new()
        } else {
            existing
                .as_ref()
                .map(|info| info.manifest.archives.clone())
                .unwrap_or_default()
        },
        loose: if fresh_backup {
            Vec::new()
        } else {
            existing
                .as_ref()
                .map(|info| info.manifest.loose.clone())
                .unwrap_or_default()
        },
    };

    let mut cleanup_dirs: Vec<PathBuf> = Vec::new();
    for file in &plan.files {
        cleanup_dirs.extend(collect_ancestors(game_dir, &file.dest_rel));
    }
    for removal in &removals {
        cleanup_dirs.extend(collect_ancestors(game_dir, &removal.rel));
    }

    let mut journal = InstallJournal {
        archcfg_path: archcfg_path.clone(),
        prior_config: current_config.clone(),
        config_touched: false,
        backup_dir: backup_dir.clone(),
        backup_dir_created: false,
        superseded_to: None,
        prior_manifest_bytes: if fresh_backup {
            None
        } else {
            existing
                .as_ref()
                .map(|info| info.raw_manifest_bytes.clone())
        },
        prior_manifest: if fresh_backup {
            None
        } else {
            existing.as_ref().map(|info| info.manifest.clone())
        },
        manifest,
        write_applied: vec![false; writes.len()],
        writes,
        removal_applied: vec![false; removals.len()],
        removals,
        cleanup_dirs,
        files_written: Vec::new(),
        files_removed: Vec::new(),
        files_kept,
    };

    let apply_result = (|| -> CoreResult<InstallReport> {
        if supersede_existing {
            let old = backup_dir.clone();
            let destination = unique_superseded_path(game_dir);
            fs::rename(&old, &destination).map_err(|error| {
                CoreError::install_failed(format!(
                    "failed to move old backup {} aside: {error}",
                    old.display()
                ))
            })?;
            journal.superseded_to = Some(destination);
        }
        if fresh_backup {
            if journal.backup_dir.exists() {
                return Err(CoreError::backup_exists(format!(
                    "backup directory {} already exists",
                    journal.backup_dir.display()
                )));
            }
            fs::create_dir_all(&journal.backup_dir).map_err(|error| {
                CoreError::install_failed(format!(
                    "failed to create backup directory {}: {error}",
                    journal.backup_dir.display()
                ))
            })?;
            journal.backup_dir_created = true;
            let entry =
                backup::write_backup_file(&journal.backup_dir, &plan.config_rel, &original_config)?;
            if !entry.sha256.eq_ignore_ascii_case(&original_sha) {
                return Err(CoreError::install_failed(
                    "backup file hash does not match original config",
                ));
            }
            journal.manifest.backed_up = vec![entry];
            backup::save_manifest(&journal.backup_dir, &mut journal.manifest)?;
            backup::verify_backup(&journal.backup_dir, &journal.manifest)?;
        } else {
            backup::save_manifest(&journal.backup_dir, &mut journal.manifest)?;
        }
        maybe_trigger(options, InstallStage::AfterBackup)?;

        for index in 0..journal.writes.len() {
            let write_result = {
                let action = &journal.writes[index];
                atomic_write_bytes(&action.dest, &action.bytes)
            };
            match write_result {
                Ok(()) => journal.write_applied[index] = true,
                Err(error) => {
                    let rel = journal.writes[index].rel.clone();
                    return Err(CoreError::install_failed(format!(
                        "failed to write overlay file {rel}: {error}"
                    )));
                }
            }
            let verified = {
                let action = &journal.writes[index];
                sha256_file(&action.dest).map(|got| got.eq_ignore_ascii_case(&action.expected_sha))
            };
            match verified {
                Ok(true) => {}
                Ok(false) => {
                    return Err(CoreError::install_failed(format!(
                        "verification failed after writing {}",
                        journal.writes[index].rel
                    )));
                }
                Err(error) => {
                    return Err(CoreError::install_failed(format!(
                        "failed to verify {}: {}",
                        journal.writes[index].rel,
                        error.detail()
                    )));
                }
            }
            let rel = journal.writes[index].rel.clone();
            journal.files_written.push(rel);
            if index == 0 {
                maybe_trigger(options, InstallStage::AfterFirstOverlayWrite)?;
            }
        }
        maybe_trigger(options, InstallStage::AfterOverlayWrites)?;

        let mut stale_dirs: Vec<PathBuf> = Vec::new();
        for index in 0..journal.removals.len() {
            let still_matches = {
                let action = &journal.removals[index];
                match fs::symlink_metadata(&action.path) {
                    Ok(meta) if meta.file_type().is_file() => sha256_file(&action.path)
                        .map(|sha| sha.eq_ignore_ascii_case(&action.expected_sha))
                        .unwrap_or(false),
                    _ => false,
                }
            };
            if !still_matches {
                let rel = journal.removals[index].rel.clone();
                journal.files_kept.push(rel);
                continue;
            }
            let path = journal.removals[index].path.clone();
            let rel = journal.removals[index].rel.clone();
            match fs::remove_file(&path) {
                Ok(()) => {
                    journal.removal_applied[index] = true;
                    journal.files_removed.push(rel);
                    stale_dirs.extend(collect_ancestors(game_dir, &journal.removals[index].rel));
                }
                Err(error) => {
                    return Err(CoreError::install_failed(format!(
                        "failed to remove stale overlay file {}: {error}",
                        journal.removals[index].rel
                    )));
                }
            }
        }
        if !stale_dirs.is_empty() {
            remove_empty_dirs_bottom_up(stale_dirs);
        }

        if config_changed_needed {
            journal.config_touched = true;
            match atomic_write_bytes(&archcfg_path, &desired_config) {
                Ok(()) => {}
                Err(error) => {
                    return Err(CoreError::install_failed(format!(
                        "failed to write {}: {error}",
                        plan.config_rel
                    )));
                }
            }
            let written = fs::read(&archcfg_path).map_err(|error| {
                CoreError::install_failed(format!(
                    "failed to read {} after write: {error}",
                    plan.config_rel
                ))
            })?;
            if written != desired_config {
                return Err(CoreError::install_failed(format!(
                    "verification failed after writing {}",
                    plan.config_rel
                )));
            }
            maybe_trigger(options, InstallStage::AfterConfigWrite)?;
        }

        maybe_trigger(options, InstallStage::BeforeFinalize)?;

        journal.manifest.status = ManifestStatus::Installed;
        journal.manifest.created = expected_created.clone();
        journal.manifest.payloads = expected_payloads.clone();
        journal.manifest.mod_version = version_str.clone();
        journal.manifest.game_dir = game_dir.display().to_string();
        backup::save_manifest(&journal.backup_dir, &mut journal.manifest)?;
        backup::verify_backup(&journal.backup_dir, &journal.manifest)?;
        let reloaded = backup::load_manifest(&journal.backup_dir)?;
        if reloaded.status != ManifestStatus::Installed
            || reloaded.created != expected_created
            || reloaded.mod_version != version_str
        {
            return Err(CoreError::install_failed(
                "manifest verification failed after finalize",
            ));
        }
        for file in &plan.files {
            let dest = safe_game_file_path(game_dir, &file.dest_rel)?;
            let actual = sha256_file(&dest).map_err(|error| {
                CoreError::install_failed(format!(
                    "failed to hash {}: {}",
                    file.dest_rel,
                    error.detail()
                ))
            })?;
            if !actual.eq_ignore_ascii_case(&file.sha256) {
                return Err(CoreError::install_failed(format!(
                    "overlay file verification failed: {}",
                    file.dest_rel
                )));
            }
        }
        maybe_trigger(options, InstallStage::AfterFinalize)?;

        let check =
            check_overlay_with_style(game_dir, game, &game_mod.id, Some(plan.style_id.as_str()));
        if !check.ok {
            let only_kept_foreign = !journal.files_kept.is_empty()
                && check.items.iter().all(|item| {
                    item.status != CheckItemStatus::Fail || item.id == "overlay_foreign"
                });
            if !only_kept_foreign {
                let failed: Vec<&str> = check
                    .items
                    .iter()
                    .filter(|item| item.status == CheckItemStatus::Fail)
                    .map(|item| item.id.as_str())
                    .collect();
                return Err(CoreError::install_failed(format!(
                    "post-install verification check failed: {}",
                    failed.join(", ")
                )));
            }
        }
        // Commit point passed: drop the superseded backup moved aside at the
        // start of a superseding reinstall. Removal is best-effort: the new
        // install is already verified, so a leftover `.superseded-*` dir is
        // harmless, while failing here would roll back over a partially
        // deleted backup and corrupt the pristine copy.
        if let Some(old) = journal.superseded_to.clone() {
            if let Err(error) = fs::remove_dir_all(&old) {
                tracing::warn!(
                    "failed to remove superseded backup {}: {error}",
                    old.display()
                );
            }
            journal.superseded_to = None;
        }
        Ok(InstallReport {
            game_id: game.id.clone(),
            mod_id: game_mod.id.clone(),
            version: version_str.clone(),
            mode: InstallMode::Overlay,
            installed_path: game_dir.to_path_buf(),
            backup_dir: backup_dir.clone(),
            outcome,
            changed: true,
            files_written: journal.files_written.clone(),
            files_removed: journal.files_removed.clone(),
            files_kept: journal.files_kept.clone(),
            check,
        })
    })();

    match apply_result {
        Ok(report) => Ok(report),
        Err(error) => {
            let problems = journal.rollback();
            if problems.is_empty() {
                Err(CoreError::install_failed(format!(
                    "{}: {} (changes rolled back)",
                    error.code(),
                    error.detail()
                )))
            } else {
                Err(CoreError::install_failed(format!(
                    "{}: {} (rollback incomplete: {})",
                    error.code(),
                    error.detail(),
                    problems.join("; ")
                )))
            }
        }
    }
}

fn verify_created_file(game_dir: &Path, item: &CreatedFile) -> bool {
    let Ok(dest) = safe_game_file_path(game_dir, &item.path) else {
        return false;
    };
    let Ok(metadata) = fs::symlink_metadata(&dest) else {
        return false;
    };
    if !metadata.file_type().is_file() || metadata.len() != item.size {
        return false;
    }
    sha256_file(&dest)
        .map(|sha| sha.eq_ignore_ascii_case(&item.sha256))
        .unwrap_or(false)
}

fn overlay_is_clean(game_dir: &Path, allowed: &BTreeSet<String>) -> bool {
    let overlay_root = game_dir.join(OVERLAY_DIR);
    let metadata = match fs::symlink_metadata(&overlay_root) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return true,
        Err(_) => return false,
    };
    if !metadata.file_type().is_dir() {
        return false;
    }
    for entry in WalkDir::new(&overlay_root).follow_links(false).min_depth(1) {
        let Ok(entry) = entry else {
            return false;
        };
        let file_type = entry.file_type();
        if file_type.is_dir() {
            continue;
        }
        let Some(rel) = path_to_rel_posix(game_dir, entry.path()) else {
            return false;
        };
        if !file_type.is_file() || !allowed.contains(&rel) {
            return false;
        }
    }
    true
}

/// Verify an installed overlay and return the contract check items.
pub fn check_overlay(game_dir: &Path, game: &BuiltGame, mod_id: &str) -> CheckReport {
    check_overlay_with_style(game_dir, game, mod_id, None)
}

pub fn check_overlay_with_style(
    game_dir: &Path,
    game: &BuiltGame,
    mod_id: &str,
    requested_style: Option<&str>,
) -> CheckReport {
    let game_mod = game.mods.iter().find(|item| item.id == mod_id);
    let backup_dir = backup::backup_dir(game_dir);
    let loaded = backup::try_load_manifest(&backup_dir);
    let loaded_manifest = match loaded {
        Ok(Some(manifest)) => Some(manifest),
        _ => None,
    };
    let manifest = loaded_manifest.filter(|manifest| {
        manifest.game_id == game.id
            && manifest.mod_id == mod_id
            && manifest.recipe_kind == RecipeKind::Overlay
    });
    let manifest_valid = manifest
        .as_ref()
        .is_some_and(|manifest| manifest.status == ManifestStatus::Installed);

    let backup_ok = manifest
        .as_ref()
        .filter(|manifest| !manifest.backed_up.is_empty())
        .is_some_and(|manifest| backup::verify_backup_files(&backup_dir, manifest).is_empty());

    let overlay_files_ok = manifest
        .as_ref()
        .filter(|manifest| !manifest.created.is_empty())
        .is_some_and(|manifest| {
            manifest
                .created
                .iter()
                .all(|item| verify_created_file(game_dir, item))
        });

    let mut allowed: BTreeSet<String> = manifest
        .as_ref()
        .map(|manifest| {
            manifest
                .created
                .iter()
                .map(|item| item.path.clone())
                .collect()
        })
        .unwrap_or_default();
    if let Some(game_mod) = game_mod {
        for style in &game_mod.recipe.styles {
            for file in &style.files {
                allowed.insert(file.dest.clone());
            }
        }
    }
    let overlay_foreign_ok = overlay_is_clean(game_dir, &allowed);

    let expected_style = match requested_style {
        Some(style) => Some(style.to_string()),
        None => manifest
            .as_ref()
            .map(|manifest| {
                manifest.style.clone().unwrap_or_else(|| {
                    game_mod
                        .map(default_style_id)
                        .unwrap_or_else(|| "full".to_string())
                })
            })
            .or_else(|| game_mod.map(default_style_id)),
    };
    let installed_style = manifest.as_ref().map(|manifest| {
        manifest.style.clone().unwrap_or_else(|| {
            game_mod
                .map(default_style_id)
                .unwrap_or_else(|| "full".to_string())
        })
    });
    let style_ok = manifest_valid
        && matches!(
            (&installed_style, &expected_style),
            (Some(installed), Some(expected)) if installed == expected
        );

    let config_rel = manifest
        .as_ref()
        .and_then(|manifest| manifest.archcfg.as_ref())
        .map(|archcfg| archcfg.path.clone())
        .or_else(|| game_mod.map(|item| item.recipe.config_line.path.clone()))
        .unwrap_or_else(|| ARCHCFG_REL.to_string());
    let config_bytes = safe_game_file_path(game_dir, &config_rel)
        .ok()
        .and_then(|path| {
            let metadata = fs::symlink_metadata(&path).ok()?;
            if !metadata.file_type().is_file() {
                return None;
            }
            fs::read(&path).ok()
        });
    let strategy = manifest
        .as_ref()
        .and_then(|manifest| manifest.archcfg.as_ref())
        .map(|archcfg| archcfg.strategy)
        .or_else(|| game_mod.map(|item| item.recipe.config_line.strategy))
        .unwrap_or(ArchCfgStrategy::AppendEnd);
    let config_state = config_bytes
        .as_ref()
        .map(|bytes| archcfg_state(bytes, strategy));
    let archcfg_line_ok = config_state.as_ref().is_some_and(|state| state.active);
    let archcfg_crlf_ok = config_state.as_ref().is_some_and(|state| state.crlf_ok);

    let original_backup: Option<Vec<u8>> = manifest.as_ref().and_then(|manifest| {
        let archcfg = manifest.archcfg.as_ref()?;
        let entry = backup::find_backup_entry(manifest, &archcfg.path)?;
        if !entry.sha256.eq_ignore_ascii_case(&archcfg.original_sha256) {
            return None;
        }
        let path = backup::backup_path_for(&backup_dir, &entry.backup).ok()?;
        let metadata = fs::symlink_metadata(&path).ok()?;
        if !metadata.file_type().is_file() {
            return None;
        }
        let bytes = fs::read(&path).ok()?;
        if sha256_bytes(&bytes) != archcfg.original_sha256 {
            return None;
        }
        Some(bytes)
    });
    let archcfg_original_ok = original_backup.is_some();

    let config_matches_ok = match (
        manifest.as_ref().and_then(|m| m.archcfg.as_ref()),
        config_bytes.as_ref(),
        original_backup.as_ref(),
    ) {
        (Some(archcfg), Some(current), Some(original)) => {
            let current_sha = sha256_bytes(current);
            if current_sha != archcfg.installed_sha256 {
                false
            } else {
                let (rest_current, marker_count) = strip_marker_lines(current);
                let (rest_original, _) = strip_marker_lines(original);
                // Appending the marker to an unterminated last line adds CRLF;
                // strip_marker_lines leaves that boundary CRLF behind.
                let matched_original = rest_current == rest_original
                    || (!rest_original.is_empty()
                        && !rest_original.ends_with(b"\n")
                        && rest_current == [rest_original.as_slice(), b"\r\n"].concat());
                marker_count > 0 && matched_original
            }
        }
        _ => false,
    };

    let items = vec![
        if manifest_valid {
            CheckItem::ok("manifest", Some(DETAIL_MANIFEST_OK.to_string()))
        } else {
            CheckItem::fail("manifest", Some(DETAIL_MANIFEST_FAIL.to_string()))
        },
        if backup_ok {
            CheckItem::ok("backup", Some(DETAIL_BACKUP_OK.to_string()))
        } else {
            CheckItem::fail("backup", Some(DETAIL_BACKUP_FAIL.to_string()))
        },
        if overlay_files_ok {
            CheckItem::ok("overlay_files", Some(DETAIL_OVERLAY_FILES_OK.to_string()))
        } else {
            CheckItem::fail("overlay_files", Some(DETAIL_OVERLAY_FILES_FAIL.to_string()))
        },
        if overlay_foreign_ok {
            CheckItem::ok(
                "overlay_foreign",
                Some(DETAIL_OVERLAY_FOREIGN_OK.to_string()),
            )
        } else {
            CheckItem::fail(
                "overlay_foreign",
                Some(DETAIL_OVERLAY_FOREIGN_FAIL.to_string()),
            )
        },
        if archcfg_line_ok {
            CheckItem::ok("archcfg_line", Some(DETAIL_ARCHCFG_LINE_OK.to_string()))
        } else {
            CheckItem::fail("archcfg_line", Some(DETAIL_ARCHCFG_LINE_FAIL.to_string()))
        },
        if archcfg_crlf_ok {
            CheckItem::ok("archcfg_crlf", Some(DETAIL_ARCHCFG_CRLF_OK.to_string()))
        } else {
            CheckItem::fail("archcfg_crlf", Some(DETAIL_ARCHCFG_CRLF_FAIL.to_string()))
        },
        if archcfg_original_ok {
            CheckItem::ok(
                "archcfg_original_match",
                Some(DETAIL_ARCHCFG_ORIGINAL_OK.to_string()),
            )
        } else {
            CheckItem::fail(
                "archcfg_original_match",
                Some(DETAIL_ARCHCFG_ORIGINAL_FAIL.to_string()),
            )
        },
        if config_matches_ok {
            CheckItem::ok(
                "config_matches_manifest",
                Some(DETAIL_CONFIG_MATCHES_OK.to_string()),
            )
        } else {
            CheckItem::fail(
                "config_matches_manifest",
                Some(DETAIL_CONFIG_MATCHES_FAIL.to_string()),
            )
        },
        if style_ok {
            CheckItem::ok("style", Some(DETAIL_STYLE_OK.to_string()))
        } else {
            let detail = match (&installed_style, &expected_style) {
                (Some(installed), Some(expected)) if installed != expected => format!(
                    "{DETAIL_STYLE_FAIL} (εγκατεστημένο: {installed}, ζητούμενο: {expected})"
                ),
                _ => DETAIL_STYLE_FAIL.to_string(),
            };
            CheckItem::fail("style", Some(detail))
        },
    ];
    CheckReport::from_items(items)
}

fn write_restore_file(path: &Path, bytes: &[u8]) -> CoreResult<()> {
    atomic_write_bytes(path, bytes).map_err(|error| {
        CoreError::restore_failed(format!("failed to write {}: {error}", path.display()))
    })?;
    let written = fs::read(path).map_err(|error| {
        CoreError::restore_failed(format!("failed to read {}: {error}", path.display()))
    })?;
    if written != bytes {
        return Err(CoreError::restore_failed(format!(
            "verification failed after writing {}",
            path.display()
        )));
    }
    Ok(())
}

/// Restore an Ellinify app overlay installation. Does not touch legacy backups.
pub fn restore_overlay(game_dir: &Path, game: &BuiltGame) -> CoreResult<RestoreReport> {
    let backup_dir = backup::backup_dir(game_dir);
    let metadata = match fs::symlink_metadata(&backup_dir) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(nothing_to_restore_report());
        }
        Err(error) => return Err(CoreError::io(backup_dir.display(), error)),
    };
    if !metadata.file_type().is_dir() {
        return Err(CoreError::backup_damaged(format!(
            "{} exists but is not a directory",
            backup_dir.display()
        )));
    }
    let manifest = match backup::try_load_manifest(&backup_dir)? {
        Some(manifest) => manifest,
        None => {
            return Err(CoreError::backup_damaged(format!(
                "{} exists without manifest.json",
                backup_dir.display()
            )));
        }
    };
    if manifest.game_id != game.id {
        return Err(CoreError::restore_refused(format!(
            "backup belongs to game {}, not {}",
            manifest.game_id, game.id
        )));
    }
    if manifest.recipe_kind != RecipeKind::Overlay {
        return Err(CoreError::restore_refused(
            "backup is for archive mode; restore it in archive mode",
        ));
    }
    backup::verify_backup(&backup_dir, &manifest)?;
    let archcfg = manifest
        .archcfg
        .as_ref()
        .ok_or_else(|| CoreError::backup_damaged("manifest has no archcfg record"))?;
    let entry = backup::find_backup_entry(&manifest, &archcfg.path).ok_or_else(|| {
        CoreError::backup_damaged("manifest has no backed_up entry for default.archcfg")
    })?;
    let original_path = backup::backup_path_for(&backup_dir, &entry.backup)?;
    let original = fs::read(&original_path).map_err(|error| {
        CoreError::backup_damaged(format!(
            "backup original config {} is unreadable: {error}",
            original_path.display()
        ))
    })?;
    if sha256_bytes(&original) != archcfg.original_sha256
        || original.len() as u64 != archcfg.original_size
        || !entry.sha256.eq_ignore_ascii_case(&archcfg.original_sha256)
    {
        return Err(CoreError::backup_damaged(
            "backup default.archcfg does not match manifest hash/size",
        ));
    }
    let archcfg_path = safe_game_file_path(game_dir, &archcfg.path).map_err(|error| {
        if error.code() == "PAYLOAD_UNSAFE_PATH" {
            error
        } else {
            CoreError::backup_damaged(format!(
                "invalid archcfg path in manifest: {}",
                error.detail()
            ))
        }
    })?;
    let config_meta = fs::symlink_metadata(&archcfg_path).map_err(|_| {
        CoreError::restore_refused(format!(
            "{} is missing; cannot restore safely",
            archcfg.path
        ))
    })?;
    if !config_meta.file_type().is_file() {
        return Err(CoreError::restore_refused(format!(
            "{} is not a regular file; cannot restore safely",
            archcfg.path
        )));
    }
    // Reject unsafe/symlinked overlay paths before touching config or deleting anything.
    for item in &manifest.created {
        safe_game_file_path(game_dir, &item.path)?;
    }
    let current = fs::read(&archcfg_path).map_err(|error| {
        CoreError::restore_failed(format!("failed to read {}: {error}", archcfg.path))
    })?;
    let current_sha = sha256_bytes(&current);
    let original_sha = archcfg.original_sha256.clone();
    let kept_backup;
    let config_action;
    if current_sha == original_sha {
        config_action = ConfigRestoreAction::LeftOriginal;
        kept_backup = false;
    } else if current_sha == archcfg.installed_sha256 {
        write_restore_file(&archcfg_path, &original)?;
        config_action = ConfigRestoreAction::RestoredOriginal;
        kept_backup = false;
    } else {
        let (stripped, removed) = strip_marker_lines(&current);
        if removed > 0 {
            write_restore_file(&archcfg_path, &stripped)?;
            config_action = ConfigRestoreAction::StrippedMarker { removed };
        } else {
            config_action = ConfigRestoreAction::UnchangedNoMarker;
        }
        let after = fs::read(&archcfg_path).map_err(|error| {
            CoreError::restore_failed(format!("failed to read {}: {error}", archcfg.path))
        })?;
        kept_backup = sha256_bytes(&after) != original_sha;
    }
    if !kept_backup {
        let after = fs::read(&archcfg_path).map_err(|error| {
            CoreError::restore_failed(format!("failed to read {}: {error}", archcfg.path))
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
        cleanup_dirs.extend(collect_ancestors(game_dir, &item.path));
        let dest = safe_join(game_dir, &item.path).map_err(|error| {
            CoreError::restore_failed(format!("unsafe path in manifest: {}", error.detail()))
        })?;
        if !path_is_within(game_dir, &dest) {
            return Err(CoreError::restore_failed(format!(
                "unsafe path in manifest: {}",
                item.path
            )));
        }
        let dest = safe_game_file_path(game_dir, &item.path)?;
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
                CoreError::restore_failed(format!(
                    "failed to hash {}: {}",
                    dest.display(),
                    error.detail()
                ))
            })?;
            if sha.eq_ignore_ascii_case(&item.sha256) {
                fs::remove_file(&dest).map_err(|error| {
                    CoreError::restore_failed(format!(
                        "failed to remove {}: {error}",
                        dest.display()
                    ))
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
        return Ok(RestoreReport {
            kind: RestoreKind::App,
            outcome: RestoreOutcome::Partial,
            kept_backup: true,
            backup_dir: Some(backup_dir),
            removed_files,
            kept_files,
            config_action,
            removed_backup: false,
        });
    }
    fs::remove_dir_all(&backup_dir).map_err(|error| {
        CoreError::restore_failed(format!(
            "failed to remove backup dir {}: {error}",
            backup_dir.display()
        ))
    })?;
    if backup_dir.exists() {
        return Err(CoreError::restore_failed(format!(
            "backup dir still exists after removal: {}",
            backup_dir.display()
        )));
    }
    Ok(RestoreReport {
        kind: RestoreKind::App,
        outcome: RestoreOutcome::Restored,
        kept_backup: false,
        backup_dir: Some(backup_dir),
        removed_files,
        kept_files,
        config_action,
        removed_backup: true,
    })
}

/// Restore a legacy `_greek_mod_backup` overlay installation.
pub fn restore_legacy(game_dir: &Path) -> CoreResult<RestoreReport> {
    let report = legacy::restore_legacy_overlay(game_dir)?;
    Ok(RestoreReport {
        kind: RestoreKind::Legacy,
        outcome: report.outcome,
        kept_backup: report.kept_backup,
        backup_dir: Some(legacy::legacy_backup_dir(game_dir)),
        removed_files: report.removed_files,
        kept_files: report.kept_files,
        config_action: match report.config_action {
            LegacyConfigAction::LeftOriginal => ConfigRestoreAction::LeftOriginal,
            LegacyConfigAction::RestoredOriginal => ConfigRestoreAction::RestoredOriginal,
            LegacyConfigAction::StrippedMarker { removed } => {
                ConfigRestoreAction::StrippedMarker { removed }
            }
            LegacyConfigAction::UnchangedNoMarker => ConfigRestoreAction::UnchangedNoMarker,
        },
        removed_backup: report.removed_backup,
    })
}

/// Restore whichever installation exists (app first, then legacy).
pub fn restore_mod(game_dir: &Path, game: &BuiltGame) -> CoreResult<RestoreReport> {
    if fs::symlink_metadata(backup::backup_dir(game_dir)).is_ok() {
        return restore_overlay(game_dir, game);
    }
    if legacy::legacy_backup_present(game_dir) {
        return restore_legacy(game_dir);
    }
    Ok(nothing_to_restore_report())
}

fn make_state(status: InstallStatus, message: &'static str) -> InstallState {
    InstallState {
        status,
        installed_mod_id: None,
        installed_version: None,
        installed_at: None,
        mode: None,
        installed_style: None,
        check: None,
        message_el: Some(message.to_string()),
    }
}

/// Classify the current install state of `mod_id` in `game_dir`.
pub fn detect_install_state(game_dir: &Path, game: &BuiltGame, mod_id: &str) -> InstallState {
    let Some(game_mod) = game.mods.iter().find(|item| item.id == mod_id) else {
        return make_state(InstallStatus::Unsupported, MSG_UNSUPPORTED);
    };

    let backup_dir = backup::backup_dir(game_dir);
    if let Ok(metadata) = fs::symlink_metadata(&backup_dir) {
        if !metadata.file_type().is_dir() {
            let mut state = make_state(InstallStatus::BackupDamaged, MSG_BACKUP_DAMAGED);
            state.check = Some(check_overlay(game_dir, game, mod_id));
            return state;
        }
        let manifest = match backup::try_load_manifest(&backup_dir) {
            Ok(Some(manifest)) => manifest,
            _ => {
                let mut state = make_state(InstallStatus::BackupDamaged, MSG_BACKUP_DAMAGED);
                state.check = Some(check_overlay(game_dir, game, mod_id));
                return state;
            }
        };
        let check = check_overlay(game_dir, game, mod_id);
        let mode = Some(match manifest.recipe_kind {
            RecipeKind::Overlay => InstallMode::Overlay,
            RecipeKind::Archive => InstallMode::Archive,
        });
        let base = InstallState {
            status: InstallStatus::Unsupported,
            installed_mod_id: Some(manifest.mod_id.clone()),
            installed_version: Some(manifest.mod_version.clone()),
            installed_at: Some(manifest.created_at.to_rfc3339()),
            mode,
            installed_style: Some(manifest_style_id(game_mod, &manifest)),
            check: Some(check.clone()),
            message_el: Some(MSG_UNSUPPORTED.to_string()),
        };
        if manifest.game_id != game.id
            || manifest.mod_id != mod_id
            || manifest.recipe_kind != RecipeKind::Overlay
        {
            return base;
        }
        if manifest.status != ManifestStatus::Installed {
            return InstallState {
                status: InstallStatus::Interrupted,
                message_el: Some(MSG_INTERRUPTED.to_string()),
                ..base
            };
        }
        let backup_problems = backup::verify_backup_files(&backup_dir, &manifest);
        let backup_item_ok = check
            .items
            .iter()
            .find(|item| item.id == "backup")
            .is_some_and(|item| item.status == CheckItemStatus::Ok);
        let original_item_ok = check
            .items
            .iter()
            .find(|item| item.id == "archcfg_original_match")
            .is_some_and(|item| item.status == CheckItemStatus::Ok);
        if !backup_problems.is_empty() || !backup_item_ok || !original_item_ok {
            return InstallState {
                status: InstallStatus::BackupDamaged,
                message_el: Some(MSG_BACKUP_DAMAGED.to_string()),
                ..base
            };
        }
        if manifest.mod_version != game_mod.version.to_string() {
            return InstallState {
                status: InstallStatus::UpdateAvailable,
                message_el: Some(MSG_UPDATE_AVAILABLE.to_string()),
                ..base
            };
        }
        if !check.ok {
            return InstallState {
                status: InstallStatus::NeedsRepair,
                message_el: Some(MSG_NEEDS_REPAIR.to_string()),
                ..base
            };
        }
        return InstallState {
            status: InstallStatus::Installed,
            message_el: Some(MSG_INSTALLED.to_string()),
            ..base
        };
    }

    // No app backup: fall back to a legacy `_greek_mod_backup` installation.
    if legacy::legacy_backup_present(game_dir) {
        return match legacy::load_legacy_manifest(game_dir) {
            Ok(Some(manifest)) => InstallState {
                status: InstallStatus::LegacyInstalled,
                installed_mod_id: None,
                installed_version: manifest.package_version.clone(),
                installed_at: manifest.created_at.clone(),
                mode: manifest.mode().ok().map(|mode| mode.install_mode()),
                installed_style: Some(manifest.style.clone().unwrap_or_else(|| "full".to_string())),
                check: None,
                message_el: Some(MSG_LEGACY.to_string()),
            },
            _ => make_state(InstallStatus::BackupDamaged, MSG_LEGACY_DAMAGED),
        };
    }

    if overlay_has_any_entries(game_dir) {
        return make_state(InstallStatus::ForeignOverlay, MSG_FOREIGN_OVERLAY);
    }
    make_state(InstallStatus::NotInstalled, MSG_NOT_INSTALLED)
}
