use serde::{Deserialize, Serialize};

pub use crate::errors::ApiError;
pub use ellinify_core::types::{
    CatalogSource, CheckItemStatus, DetectionSource, InstallMode, InstallStatus, KnownPathKind,
    Platform, ProgressPhase, RestoreKind, RestoreOutcome, StoreKind,
};

/// Install-location status for a game (matches `GameInstallView.status`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InstallLocationStatus {
    NotFound,
    Invalid,
    Ok,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub subtitle_el: String,
    pub catalog_url: String,
    pub platform: Platform,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogStatus {
    pub source: CatalogSource,
    pub fetched_at: Option<String>,
    pub stale: bool,
    pub error: Option<ApiError>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameStore {
    pub store: StoreKind,
    pub app_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedCandidate {
    pub path: String,
    pub source: DetectionSource,
    pub valid: bool,
    pub problems: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameInstallView {
    pub detections: Vec<DetectedCandidate>,
    pub manual_path: Option<String>,
    pub active: Option<DetectedCandidate>,
    pub status: InstallLocationStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangelogEntryView {
    pub version: String,
    pub date: String,
    pub items_el: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModStyleView {
    pub id: String,
    pub name_el: String,
    pub description_el: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModSummaryView {
    pub id: String,
    pub name_el: String,
    pub version: String,
    pub size_bytes: u64,
    pub released_at: String,
    pub summary_el: String,
    pub notes_el: Vec<String>,
    pub changelog_el: Vec<ChangelogEntryView>,
    pub supports_archive_mode: bool,
    pub styles: Vec<ModStyleView>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckItemView {
    pub id: String,
    pub label_el: String,
    pub status: CheckItemStatus,
    pub detail_el: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckReportView {
    pub ok: bool,
    pub items: Vec<CheckItemView>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallStateView {
    pub status: InstallStatus,
    pub installed_mod_id: Option<String>,
    pub installed_version: Option<String>,
    pub installed_at: Option<String>,
    pub mode: Option<InstallMode>,
    pub installed_style: Option<String>,
    pub check: Option<CheckReportView>,
    pub message_el: Option<String>,
}

impl InstallStateView {
    pub fn not_installed() -> Self {
        Self {
            status: InstallStatus::NotInstalled,
            installed_mod_id: None,
            installed_version: None,
            installed_at: None,
            mode: None,
            installed_style: None,
            check: None,
            message_el: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModView {
    #[serde(flatten)]
    pub summary: ModSummaryView,
    pub install_state: InstallStateView,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameView {
    pub id: String,
    pub title: String,
    pub title_el: String,
    pub summary_el: String,
    pub platforms: Vec<Platform>,
    pub stores: Vec<GameStore>,
    pub install: GameInstallView,
    pub mods: Vec<ModView>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppStateView {
    pub app: AppInfo,
    pub catalog: CatalogStatus,
    pub games: Vec<GameView>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallProgressEvent {
    pub game_id: String,
    pub phase: ProgressPhase,
    pub percent: u8,
    pub downloaded_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
    pub message_el: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallResultView {
    pub game_id: String,
    pub mod_id: String,
    pub version: String,
    pub installed_path: String,
    pub check: CheckReportView,
    pub state: AppStateView,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreResultView {
    pub game_id: String,
    pub kind: RestoreKind,
    pub outcome: RestoreOutcome,
    pub kept_backup: bool,
    pub kept_files: Vec<String>,
    pub message_el: String,
    pub state: AppStateView,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct GetAppStateOptions {
    pub refresh_catalog: bool,
    pub refresh_detection: bool,
}
