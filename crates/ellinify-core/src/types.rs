use std::collections::BTreeMap;
use std::fmt;

use chrono::{DateTime, NaiveDate, Utc};
use semver::Version;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Platform {
    Windows,
    Linux,
}

impl Platform {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Windows => "windows",
            Self::Linux => "linux",
        }
    }

    pub fn current() -> Option<Self> {
        if cfg!(target_os = "windows") {
            Some(Self::Windows)
        } else if cfg!(target_os = "linux") {
            Some(Self::Linux)
        } else {
            None
        }
    }
}

impl fmt::Display for Platform {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(self.as_str())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StoreKind {
    Steam,
    Gog,
}

impl StoreKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Steam => "steam",
            Self::Gog => "gog",
        }
    }
}

impl fmt::Display for StoreKind {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(self.as_str())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RecipeKind {
    Overlay,
    Archive,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArchCfgStrategy {
    AppendEnd,
    #[serde(rename = "insert_after_hotchunk")]
    InsertAfterHotChunk,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum CompatArchiveKind {
    #[serde(rename = "som-archive")]
    SomArchive,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum InstallMode {
    Overlay,
    Archive,
}

impl InstallMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Overlay => "overlay",
            Self::Archive => "archive",
        }
    }
}

impl fmt::Display for InstallMode {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(self.as_str())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InstallStatus {
    NotInstalled,
    Installed,
    UpdateAvailable,
    NeedsRepair,
    LegacyInstalled,
    BackupDamaged,
    Interrupted,
    ForeignOverlay,
    Unsupported,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProgressPhase {
    Preparing,
    Downloading,
    Verifying,
    Extracting,
    Installing,
    Finalizing,
    Done,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CheckItemStatus {
    Ok,
    Warn,
    Fail,
    Info,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CatalogSource {
    Remote,
    Cache,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DetectionSource {
    Steam,
    Manual,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RestoreKind {
    App,
    Legacy,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RestoreOutcome {
    Restored,
    Partial,
    NothingToRestore,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum KnownPathKind {
    GameDir,
    BackupDir,
    ConfigDir,
    LogsDir,
    CacheDir,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ManifestStatus {
    Installing,
    Installed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GameStore {
    pub store: StoreKind,
    #[serde(default)]
    pub app_id: Option<String>,
    #[serde(default)]
    pub steam_dir_hints: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GameValidation {
    pub strong_markers: Vec<String>,
    pub loose_globs: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SourceGame {
    pub schema_version: u32,
    pub id: String,
    pub title: String,
    pub title_el: String,
    pub summary_el: String,
    pub stores: Vec<GameStore>,
    pub platforms: Vec<Platform>,
    pub validation: GameValidation,
    pub mods: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BuiltGame {
    pub schema_version: u32,
    pub id: String,
    pub title: String,
    pub title_el: String,
    pub summary_el: String,
    pub stores: Vec<GameStore>,
    pub platforms: Vec<Platform>,
    pub validation: GameValidation,
    pub mods: Vec<BuiltMod>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SourcePayloadRef {
    pub id: String,
    pub archive: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RecipeFile {
    pub payload_file: String,
    pub dest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ConfigLine {
    pub path: String,
    pub line: String,
    pub strategy: ArchCfgStrategy,
    pub require_crlf: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CompatArchiveMode {
    pub kind: CompatArchiveKind,
    pub required_payload_files: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RecipeStyle {
    pub id: String,
    pub name_el: String,
    pub description_el: String,
    pub files: Vec<RecipeFile>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compat_archive_mode: Option<CompatArchiveMode>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Recipe {
    pub kind: RecipeKind,
    pub config_line: ConfigLine,
    pub styles: Vec<RecipeStyle>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BackupConfig {
    pub dir: String,
    pub legacy_dirs: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChangelogEntry {
    pub version: Version,
    pub date: NaiveDate,
    pub items_el: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PayloadFile {
    pub name: String,
    pub sha256: String,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PayloadSpec {
    pub url: String,
    pub sha256: String,
    pub size: u64,
    pub files: Vec<PayloadFile>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SourceMod {
    pub schema_version: u32,
    pub game_id: String,
    pub id: String,
    pub name_el: String,
    pub version: Version,
    pub released_at: NaiveDate,
    pub summary_el: String,
    pub payload: SourcePayloadRef,
    pub recipe: Recipe,
    pub backup: BackupConfig,
    pub notes_el: Vec<String>,
    pub changelog_el: Vec<ChangelogEntry>,
    pub credits_ref: String,
    pub license: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BuiltMod {
    pub schema_version: u32,
    pub game_id: String,
    pub id: String,
    pub name_el: String,
    pub version: Version,
    pub released_at: NaiveDate,
    pub summary_el: String,
    pub payload: PayloadSpec,
    pub recipe: Recipe,
    pub backup: BackupConfig,
    pub notes_el: Vec<String>,
    pub changelog_el: Vec<ChangelogEntry>,
    pub credits_ref: String,
    pub license: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BuiltCatalog {
    pub schema_version: u32,
    pub generated_at: DateTime<Utc>,
    pub app_min_version: Version,
    pub site_url: String,
    pub games: Vec<BuiltGame>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PayloadIndexEntry {
    pub id: String,
    pub archive: String,
    pub sha256: String,
    pub size: u64,
    pub files: Vec<PayloadFile>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PayloadIndex {
    pub schema_version: u32,
    pub payloads: Vec<PayloadIndexEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ArchCfgBackup {
    pub path: String,
    pub line: String,
    pub original_sha256: String,
    pub original_size: u64,
    pub installed_sha256: String,
    pub installed_size: u64,
    pub strategy: ArchCfgStrategy,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BackedUpFile {
    pub path: String,
    pub backup: String,
    pub sha256: String,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PayloadHash {
    pub sha256: String,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CreatedFile {
    pub path: String,
    pub payload: String,
    pub sha256: String,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ArchiveEntryRecord {
    pub path: String,
    pub payload: String,
    pub original_size: u64,
    pub original_sha256: String,
    pub installed_sha256: String,
    pub installed_size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ArchiveRecord {
    pub path: String,
    pub backup: String,
    pub original_sha256: String,
    pub original_size: u64,
    pub installed_sha256: String,
    pub installed_size: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub backend: Option<String>,
    pub entries: Vec<ArchiveEntryRecord>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LooseFileRecord {
    pub path: String,
    pub payload: String,
    pub backup: String,
    pub original_sha256: String,
    pub original_size: u64,
    pub installed_sha256: String,
    pub installed_size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BackupManifest {
    pub manifest_version: u32,
    pub tool: String,
    pub app_version: String,
    pub game_id: String,
    pub mod_id: String,
    pub mod_version: String,
    pub recipe_kind: RecipeKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<String>,
    pub status: ManifestStatus,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub game_dir: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub archcfg: Option<ArchCfgBackup>,
    pub backed_up: Vec<BackedUpFile>,
    pub payloads: BTreeMap<String, PayloadHash>,
    pub created: Vec<CreatedFile>,
    pub archives: Vec<ArchiveRecord>,
    pub loose: Vec<LooseFileRecord>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Settings {
    pub schema_version: u32,
    #[serde(default)]
    pub manual_game_dirs: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub catalog_url_override: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            schema_version: 1,
            manual_game_dirs: BTreeMap::new(),
            catalog_url_override: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CheckItem {
    pub id: String,
    pub status: CheckItemStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

impl CheckItem {
    pub fn new(id: impl Into<String>, status: CheckItemStatus, detail: Option<String>) -> Self {
        Self {
            id: id.into(),
            status,
            detail,
        }
    }

    pub fn ok(id: impl Into<String>, detail: Option<String>) -> Self {
        Self::new(id, CheckItemStatus::Ok, detail)
    }

    pub fn warn(id: impl Into<String>, detail: Option<String>) -> Self {
        Self::new(id, CheckItemStatus::Warn, detail)
    }

    pub fn fail(id: impl Into<String>, detail: Option<String>) -> Self {
        Self::new(id, CheckItemStatus::Fail, detail)
    }

    pub fn info(id: impl Into<String>, detail: Option<String>) -> Self {
        Self::new(id, CheckItemStatus::Info, detail)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CheckReport {
    pub ok: bool,
    pub items: Vec<CheckItem>,
}

impl CheckReport {
    pub fn from_items(items: Vec<CheckItem>) -> Self {
        let ok = !items
            .iter()
            .any(|item| item.status == CheckItemStatus::Fail);
        Self { ok, items }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProgressUpdate {
    pub phase: ProgressPhase,
    #[serde(default)]
    pub downloaded_bytes: Option<u64>,
    #[serde(default)]
    pub total_bytes: Option<u64>,
}

impl ProgressUpdate {
    pub fn new(
        phase: ProgressPhase,
        downloaded_bytes: Option<u64>,
        total_bytes: Option<u64>,
    ) -> Self {
        Self {
            phase,
            downloaded_bytes,
            total_bytes,
        }
    }

    pub fn phase(phase: ProgressPhase) -> Self {
        Self::new(phase, None, None)
    }
}

pub fn is_sha256_hex(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

pub fn is_valid_id(value: &str) -> bool {
    !value.is_empty()
        && value.split('-').all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
        })
}

fn is_path_start(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'+' | b'-')
}

fn is_path_byte(byte: u8) -> bool {
    is_path_start(byte) || byte == b'.'
}

pub fn is_safe_posix_rel_path(value: &str) -> bool {
    if value.is_empty() || value.starts_with('/') || value.contains('\\') || value.contains("//") {
        return false;
    }
    value.split('/').all(|segment| {
        let bytes = segment.as_bytes();
        let Some(first) = bytes.first() else {
            return false;
        };
        is_path_start(*first) && bytes.iter().all(|byte| is_path_byte(*byte))
    })
}

pub fn is_safe_file_name(value: &str) -> bool {
    !value.contains('/') && is_safe_posix_rel_path(value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha256_and_id_helpers_match_contract() {
        assert!(is_sha256_hex(&"a".repeat(64)));
        assert!(is_sha256_hex(
            "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
        ));
        assert!(!is_sha256_hex(&"A".repeat(64)));
        assert!(!is_sha256_hex(&"a".repeat(63)));

        assert!(is_valid_id("shadow-of-mordor-goty"));
        assert!(is_valid_id("greek-el"));
        assert!(is_valid_id("a1"));
        assert!(!is_valid_id("Greek-el"));
        assert!(!is_valid_id("-greek"));
        assert!(!is_valid_id("greek--el"));
        assert!(!is_valid_id("greek_el"));
        assert!(!is_valid_id(""));
    }

    #[test]
    fn safe_relative_path_rejects_escapes_and_bad_characters() {
        assert!(is_safe_posix_rel_path("x64/default.archcfg"));
        assert!(is_safe_posix_rel_path(
            "el_overlay/interface/bundles/gfx/font_latin.embb"
        ));
        assert!(is_safe_posix_rel_path(
            "catalog/credits/shadow-of-mordor-goty.md"
        ));
        assert!(is_safe_file_name("globalresources_en.embb"));
        assert!(!is_safe_posix_rel_path("/abs/path"));
        assert!(!is_safe_posix_rel_path("../escape"));
        assert!(!is_safe_posix_rel_path("a/../b"));
        assert!(!is_safe_posix_rel_path("a\\b"));
        assert!(!is_safe_posix_rel_path("a//b"));
        assert!(!is_safe_posix_rel_path("a/"));
        assert!(!is_safe_posix_rel_path(""));
        assert!(!is_safe_file_name("dir/file"));
    }

    #[test]
    fn enums_serialize_to_contract_strings() {
        assert_eq!(
            serde_json::to_string(&Platform::Windows).unwrap(),
            "\"windows\""
        );
        assert_eq!(
            serde_json::to_string(&InstallMode::Overlay).unwrap(),
            "\"overlay\""
        );
        assert_eq!(
            serde_json::to_string(&InstallStatus::NeedsRepair).unwrap(),
            "\"needs_repair\""
        );
        assert_eq!(
            serde_json::to_string(&KnownPathKind::GameDir).unwrap(),
            "\"gameDir\""
        );
        assert_eq!(
            serde_json::to_string(&ArchCfgStrategy::InsertAfterHotChunk).unwrap(),
            "\"insert_after_hotchunk\""
        );
        assert_eq!(
            serde_json::to_string(&CompatArchiveKind::SomArchive).unwrap(),
            "\"som-archive\""
        );
        assert_eq!(
            serde_json::to_string(&RestoreOutcome::NothingToRestore).unwrap(),
            "\"nothing_to_restore\""
        );
        assert_eq!(
            serde_json::to_string(&ManifestStatus::Installing).unwrap(),
            "\"installing\""
        );
    }

    #[test]
    fn check_report_is_ok_unless_a_fail_item_exists() {
        let report = CheckReport::from_items(vec![
            CheckItem::ok("manifest", None),
            CheckItem::warn("backup", Some("note".into())),
        ]);
        assert!(report.ok);
        let failed = CheckReport::from_items(vec![CheckItem::fail("manifest", None)]);
        assert!(!failed.ok);
    }
}
