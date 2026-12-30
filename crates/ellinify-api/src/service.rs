use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use ellinify_core::archcfg;
use ellinify_core::archive;
use ellinify_core::backup;
use ellinify_core::catalog::{resolve_recipe_style, Catalog};
use ellinify_core::config;
use ellinify_core::detect::{self, DetectEnv};
use ellinify_core::error::{CoreError, CoreResult};
use ellinify_core::fsutil::{display_path, safe_game_file_path, write_probe_writable};
use ellinify_core::hashcache::HashCache;
use ellinify_core::install::{self, InstallState};
use ellinify_core::legacy;
use ellinify_core::paths::{self, AppPaths};
use ellinify_core::payload;
use ellinify_core::settings::{self, CatalogCacheMeta};
use ellinify_core::types::{
    BuiltGame, BuiltMod, CatalogSource, CheckItemStatus, CheckReport, CompatArchiveKind,
    InstallMode, InstallStatus, Platform, ProgressPhase, RecipeKind, RestoreKind, RestoreOutcome,
    Settings,
};
use reqwest::blocking::Client;
use reqwest::redirect::Policy;

use crate::dto::{
    AppInfo, AppStateView, CatalogStatus, ChangelogEntryView, CheckItemView, CheckReportView,
    DetectedCandidate, GameInstallView, GameStore, GameView, GetAppStateOptions,
    InstallLocationStatus, InstallProgressEvent, InstallResultView, InstallStateView,
    KnownPathKind, ModStyleView, ModSummaryView, ModView, RestoreResultView,
};
use crate::errors::ApiError;
use crate::messages_el;

const CATALOG_CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
const CATALOG_REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
const CATALOG_MAX_BYTES: u64 = 10 * 1024 * 1024;
const CATALOG_REDIRECT_LIMIT: usize = 5;

/// Explicit catalog source override (local file for CLI/tests, or URL).
#[derive(Debug, Clone)]
pub enum CatalogOverride {
    LocalFile(PathBuf),
    Url(String),
}

#[derive(Debug, Clone)]
enum CatalogTarget {
    LocalFile(PathBuf),
    Url(String),
}

struct LoadedCatalog {
    catalog: Catalog,
    status: CatalogStatus,
}

struct FetchedCatalog {
    json: String,
    meta: CatalogCacheMeta,
    catalog: Catalog,
}

/// Application-facing synchronous service. Safe to share across threads (`Send + Sync`).
pub struct AppService {
    paths: AppPaths,
    detect_env: DetectEnv,
    settings: Mutex<Settings>,
    hash_cache: Mutex<HashCache>,
    catalog_override: Option<CatalogOverride>,
}

impl AppService {
    pub fn new(paths: AppPaths) -> Self {
        let loaded = settings::load_settings(&paths);
        let hash_cache = Mutex::new(HashCache::load(paths.hash_cache_file()));
        Self {
            paths,
            detect_env: DetectEnv::from_system(),
            settings: Mutex::new(loaded.settings),
            hash_cache,
            catalog_override: None,
        }
    }

    pub fn with_settings(paths: AppPaths, settings: Settings) -> Self {
        let hash_cache = Mutex::new(HashCache::load(paths.hash_cache_file()));
        Self {
            paths,
            detect_env: DetectEnv::from_system(),
            settings: Mutex::new(settings),
            hash_cache,
            catalog_override: None,
        }
    }

    fn lock_hash_cache(&self) -> std::sync::MutexGuard<'_, HashCache> {
        self.hash_cache
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn with_detect_env(mut self, detect_env: DetectEnv) -> Self {
        self.detect_env = detect_env;
        self
    }

    pub fn with_catalog_file(mut self, path: impl AsRef<Path>) -> Self {
        self.catalog_override = Some(CatalogOverride::LocalFile(path.as_ref().to_path_buf()));
        self
    }

    pub fn with_catalog_url(mut self, url: impl AsRef<str>) -> Self {
        self.catalog_override = Some(CatalogOverride::Url(url.as_ref().to_string()));
        self
    }

    pub fn with_catalog_override(mut self, catalog_override: CatalogOverride) -> Self {
        self.catalog_override = Some(catalog_override);
        self
    }

    pub fn paths(&self) -> &AppPaths {
        &self.paths
    }

    pub fn settings_snapshot(&self) -> Settings {
        self.settings
            .lock()
            .map(|guard| guard.clone())
            .unwrap_or_else(|poisoned| poisoned.into_inner().clone())
    }

    fn catalog_target(&self) -> CatalogTarget {
        if let Some(override_value) = &self.catalog_override {
            return match override_value {
                CatalogOverride::LocalFile(path) => CatalogTarget::LocalFile(path.clone()),
                CatalogOverride::Url(url) => CatalogTarget::Url(url.clone()),
            };
        }
        let settings = self.settings_snapshot();
        if let Some(url) = settings
            .catalog_url_override
            .filter(|value| !value.trim().is_empty())
        {
            return CatalogTarget::Url(url);
        }
        if let Ok(url) = std::env::var(config::ENV_CATALOG_URL) {
            if !url.trim().is_empty() {
                return CatalogTarget::Url(url);
            }
        }
        CatalogTarget::Url(config::DEFAULT_CATALOG_URL.to_string())
    }

    pub fn app_info(&self) -> AppInfo {
        let catalog_url = match self.catalog_target() {
            CatalogTarget::LocalFile(path) => path.to_string_lossy().into_owned(),
            CatalogTarget::Url(url) => url,
        };
        AppInfo {
            name: config::APP_NAME.to_string(),
            version: config::APP_VERSION.to_string(),
            subtitle_el: config::SUBTITLE_EL.to_string(),
            catalog_url,
            platform: Platform::current().unwrap_or(Platform::Linux),
        }
    }

    pub fn get_app_info(&self) -> AppInfo {
        self.app_info()
    }

    fn empty_state(&self, status: CatalogStatus) -> AppStateView {
        AppStateView {
            app: self.app_info(),
            catalog: status,
            games: Vec::new(),
        }
    }

    fn read_cached_catalog(&self, expected_url: &str) -> Option<LoadedCatalog> {
        let (meta, json) = settings::read_catalog_cache_for_url(&self.paths, expected_url)?;
        let catalog = Catalog::from_json_str_remote(&json).ok()?;
        Some(LoadedCatalog {
            catalog,
            status: CatalogStatus {
                source: CatalogSource::Cache,
                fetched_at: Some(meta.fetched_at),
                stale: false,
                error: None,
            },
        })
    }

    fn load_local_catalog(path: &Path) -> CoreResult<LoadedCatalog> {
        let catalog = Catalog::from_file(path)?;
        Ok(LoadedCatalog {
            catalog,
            status: CatalogStatus {
                source: CatalogSource::Remote,
                fetched_at: Some(utc_now_rfc3339()),
                stale: false,
                error: None,
            },
        })
    }

    fn fetch_and_cache(&self, url: &str) -> CoreResult<LoadedCatalog> {
        let fetched = fetch_remote_catalog(url)?;
        let _ = settings::write_catalog_cache(&self.paths, &fetched.meta, &fetched.json);
        Ok(LoadedCatalog {
            catalog: fetched.catalog,
            status: CatalogStatus {
                source: CatalogSource::Remote,
                fetched_at: Some(fetched.meta.fetched_at),
                stale: false,
                error: None,
            },
        })
    }

    fn refresh_loaded(&self) -> CoreResult<LoadedCatalog> {
        match self.catalog_target() {
            CatalogTarget::LocalFile(path) => Self::load_local_catalog(&path),
            CatalogTarget::Url(url) => self.fetch_and_cache(&url),
        }
    }

    fn load_for_work(&self) -> CoreResult<LoadedCatalog> {
        match self.catalog_target() {
            CatalogTarget::LocalFile(path) => Self::load_local_catalog(&path),
            CatalogTarget::Url(url) => {
                if let Some(cached) = self.read_cached_catalog(&url) {
                    return Ok(cached);
                }
                self.fetch_and_cache(&url)
            }
        }
    }

    /// Returns the app state. Catalog network failures are captured in `catalog.error` and never
    /// returned as an error.
    pub fn get_app_state(&self, opts: GetAppStateOptions) -> AppStateView {
        match self.catalog_target() {
            CatalogTarget::LocalFile(path) => match Self::load_local_catalog(&path) {
                Ok(loaded) => self.build_state(&loaded.catalog, loaded.status),
                Err(error) => self.empty_state(CatalogStatus {
                    source: CatalogSource::None,
                    fetched_at: None,
                    stale: false,
                    error: Some(ApiError::from_core(error)),
                }),
            },
            CatalogTarget::Url(url) => {
                if opts.refresh_catalog {
                    match self.fetch_and_cache(&url) {
                        Ok(loaded) => self.build_state(&loaded.catalog, loaded.status),
                        Err(error) => {
                            let api_error = ApiError::from_core(error);
                            if let Some(mut cached) = self.read_cached_catalog(&url) {
                                cached.status.stale = true;
                                cached.status.error = Some(api_error);
                                self.build_state(&cached.catalog, cached.status)
                            } else {
                                self.empty_state(CatalogStatus {
                                    source: CatalogSource::None,
                                    fetched_at: None,
                                    stale: false,
                                    error: Some(api_error),
                                })
                            }
                        }
                    }
                } else if let Some(cached) = self.read_cached_catalog(&url) {
                    self.build_state(&cached.catalog, cached.status)
                } else {
                    match self.fetch_and_cache(&url) {
                        Ok(loaded) => self.build_state(&loaded.catalog, loaded.status),
                        Err(error) => self.empty_state(CatalogStatus {
                            source: CatalogSource::None,
                            fetched_at: None,
                            stale: false,
                            error: Some(ApiError::from_core(error)),
                        }),
                    }
                }
            }
        }
    }

    /// Forces a catalog refresh. Returns an error on failure and leaves any existing cache intact.
    pub fn refresh_catalog(&self) -> Result<AppStateView, ApiError> {
        let loaded = self.refresh_loaded().map_err(ApiError::from_core)?;
        Ok(self.build_state(&loaded.catalog, loaded.status))
    }

    pub fn refresh_detection(&self) -> AppStateView {
        self.get_app_state(GetAppStateOptions::default())
    }

    pub fn set_manual_game_dir(&self, game_id: &str, path: &str) -> Result<AppStateView, ApiError> {
        let loaded = self.load_for_work().map_err(ApiError::from_core)?;
        let game = find_game(&loaded.catalog, game_id).map_err(ApiError::from_core)?;
        if path.trim().is_empty() {
            return Err(ApiError::from_core(CoreError::game_dir_invalid(
                "manual game folder path is empty",
            )));
        }
        let canonical = fs::canonicalize(Path::new(path)).map_err(|error| {
            ApiError::from_core(CoreError::game_dir_invalid(format!(
                "{path}: cannot resolve folder: {error}"
            )))
        })?;
        let candidate = detect::detect_manual(game, &canonical);
        if !candidate.valid {
            return Err(ApiError::from_core(CoreError::game_dir_invalid(format!(
                "{}: {}",
                canonical.display(),
                candidate.problems.join("; ")
            ))));
        }
        let normalized = display_path(&canonical);
        self.mutate_settings(|settings| {
            settings.set_manual_game_dir(game.id.clone(), normalized);
        })
        .map_err(ApiError::from_core)?;
        Ok(self.build_state(&loaded.catalog, loaded.status))
    }

    pub fn clear_manual_game_dir(&self, game_id: &str) -> AppStateView {
        if let Ok(mut guard) = self.settings.lock() {
            let mut next = guard.clone();
            if next.clear_manual_game_dir(game_id)
                && settings::save_settings(&self.paths, &next).is_ok()
            {
                *guard = next;
            }
        }
        self.get_app_state(GetAppStateOptions::default())
    }

    fn mutate_settings(&self, update: impl FnOnce(&mut Settings)) -> CoreResult<()> {
        let mut guard = self
            .settings
            .lock()
            .map_err(|_| CoreError::internal("settings lock is poisoned"))?;
        let mut next = guard.clone();
        update(&mut next);
        settings::save_settings(&self.paths, &next)?;
        *guard = next;
        Ok(())
    }

    pub fn install_mod(
        &self,
        game_id: &str,
        mode: Option<InstallMode>,
        progress_cb: &mut dyn FnMut(InstallProgressEvent),
    ) -> Result<InstallResultView, ApiError> {
        self.install_mod_with_style(game_id, mode, None, progress_cb)
    }

    pub fn install_mod_with_style(
        &self,
        game_id: &str,
        mode: Option<InstallMode>,
        style: Option<&str>,
        progress_cb: &mut dyn FnMut(InstallProgressEvent),
    ) -> Result<InstallResultView, ApiError> {
        let loaded = self.load_for_work().map_err(ApiError::from_core)?;
        let game = find_game(&loaded.catalog, game_id).map_err(ApiError::from_core)?;
        let game_mod = find_mod(game).map_err(ApiError::from_core)?;
        ensure_platform_supported(game).map_err(ApiError::from_core)?;
        let settings = self.settings_snapshot();
        let game_dir = self
            .active_dir(game, &settings)
            .map_err(ApiError::from_core)?;
        let existing_manifest = backup::try_load_manifest(&backup::backup_dir(&game_dir))
            .ok()
            .flatten()
            .filter(|manifest| manifest.game_id == game.id && manifest.mod_id == game_mod.id);
        // Requested style defaults to the installed style for updates/repairs, else first style.
        let requested_style = match style {
            Some(explicit) => Some(explicit.to_string()),
            None => existing_manifest
                .as_ref()
                .and_then(|manifest| manifest.style.clone())
                .filter(|id| game_mod.recipe.styles.iter().any(|style| style.id == *id)),
        };
        let resolved_style = resolve_recipe_style(&game_mod.recipe, requested_style.as_deref())
            .map_err(ApiError::from_core)?;
        let style_id = resolved_style.id.clone();
        // Updates/repairs without an explicit mode keep the installed mode (overlay or archive).
        let installed_mode =
            existing_manifest
                .as_ref()
                .map(|manifest| match manifest.recipe_kind {
                    RecipeKind::Overlay => InstallMode::Overlay,
                    RecipeKind::Archive => InstallMode::Archive,
                });
        let effective_mode = mode.or(installed_mode).unwrap_or(InstallMode::Overlay);
        validate_archive_mode(game_mod, effective_mode, Some(&style_id))
            .map_err(ApiError::from_core)?;

        let mut emitter = ProgressEmitter::new(&game.id, progress_cb);
        emitter.emit(
            ProgressPhase::Preparing,
            0,
            None,
            None,
            messages_el::progress_message(ProgressPhase::Preparing),
        );
        match self.install_inner(
            &loaded,
            game,
            game_mod,
            &game_dir,
            effective_mode,
            &style_id,
            &mut emitter,
        ) {
            Ok(result) => Ok(result),
            Err(error) => {
                let api_error = ApiError::from_core(error);
                emitter.emit(
                    ProgressPhase::Failed,
                    emitter.last_percent(),
                    None,
                    None,
                    messages_el::progress_message(ProgressPhase::Failed),
                );
                Err(api_error)
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn install_inner(
        &self,
        loaded: &LoadedCatalog,
        game: &BuiltGame,
        game_mod: &BuiltMod,
        game_dir: &Path,
        mode: InstallMode,
        style_id: &str,
        emitter: &mut ProgressEmitter<'_>,
    ) -> CoreResult<InstallResultView> {
        self.preflight_quick(game, game_mod, game_dir, mode, style_id)?;
        emitter.emit(
            ProgressPhase::Preparing,
            5,
            None,
            None,
            messages_el::progress_message(ProgressPhase::Preparing),
        );

        let spec = &game_mod.payload;
        let total = spec.size;
        let download_message = messages_el::progress_message(ProgressPhase::Downloading);
        emitter.emit(
            ProgressPhase::Downloading,
            5,
            Some(0),
            Some(total),
            download_message,
        );
        let zip_path = {
            let mut download_progress = |downloaded: u64, total_seen: u64| {
                let denom = if total_seen > 0 { total_seen } else { total };
                let percent = 45u64
                    .saturating_mul(downloaded.min(denom))
                    .checked_div(denom)
                    .map(|ratio| 5 + ratio as u8)
                    .unwrap_or(45);
                emitter.emit(
                    ProgressPhase::Downloading,
                    percent.min(50),
                    Some(downloaded),
                    Some(total),
                    download_message,
                );
            };
            payload::acquire_payload(
                spec,
                &self.paths.payloads_cache_dir(),
                &mut download_progress,
            )?
        };
        emitter.emit(
            ProgressPhase::Downloading,
            50,
            Some(total),
            Some(total),
            download_message,
        );

        emitter.emit(
            ProgressPhase::Verifying,
            55,
            None,
            None,
            messages_el::progress_message(ProgressPhase::Verifying),
        );
        let metadata = fs::metadata(&zip_path).map_err(|error| {
            CoreError::payload_hash_mismatch(format!(
                "cannot read payload archive {}: {error}",
                zip_path.display()
            ))
        })?;
        if metadata.len() != spec.size {
            return Err(CoreError::payload_hash_mismatch(format!(
                "payload size mismatch: expected {} bytes, found {}",
                spec.size,
                metadata.len()
            )));
        }

        emitter.emit(
            ProgressPhase::Extracting,
            60,
            None,
            None,
            messages_el::progress_message(ProgressPhase::Extracting),
        );
        let staging =
            payload::extract_payload(&zip_path, spec, &self.paths.cache_dir.join("staging"))?;
        emitter.emit(
            ProgressPhase::Extracting,
            65,
            None,
            None,
            messages_el::progress_message(ProgressPhase::Extracting),
        );

        emitter.emit(
            ProgressPhase::Installing,
            68,
            None,
            None,
            messages_el::progress_message(ProgressPhase::Installing),
        );
        let check = match mode {
            InstallMode::Overlay => {
                install::install_overlay_with_style(
                    game_dir,
                    game,
                    game_mod,
                    staging.path(),
                    Some(style_id),
                )?;
                install::check_overlay_with_style(game_dir, game, &game_mod.id, Some(style_id))
            }
            InstallMode::Archive => {
                archive::install_archive_with_style(
                    game_dir,
                    game,
                    game_mod,
                    staging.path(),
                    Some(style_id),
                )?;
                archive::check_archive_with_style(game_dir, game, game_mod, Some(style_id))
            }
        };
        emitter.emit(
            ProgressPhase::Installing,
            90,
            None,
            None,
            messages_el::progress_message(ProgressPhase::Installing),
        );
        emitter.emit(
            ProgressPhase::Finalizing,
            95,
            None,
            None,
            messages_el::progress_message(ProgressPhase::Finalizing),
        );
        let state = self.build_state(&loaded.catalog, loaded.status.clone());
        let check_view = check_report_to_view(&check);
        emitter.emit(
            ProgressPhase::Finalizing,
            98,
            None,
            None,
            messages_el::progress_message(ProgressPhase::Finalizing),
        );
        emitter.emit(
            ProgressPhase::Done,
            100,
            None,
            None,
            messages_el::progress_message(ProgressPhase::Done),
        );
        Ok(InstallResultView {
            game_id: game.id.clone(),
            mod_id: game_mod.id.clone(),
            version: game_mod.version.to_string(),
            installed_path: display_path(game_dir),
            check: check_view,
            state,
        })
    }

    fn preflight_quick(
        &self,
        game: &BuiltGame,
        game_mod: &BuiltMod,
        game_dir: &Path,
        mode: InstallMode,
        style_id: &str,
    ) -> CoreResult<()> {
        let metadata = fs::symlink_metadata(game_dir).map_err(|error| {
            CoreError::game_dir_invalid(format!("{}: {error}", game_dir.display()))
        })?;
        if !metadata.file_type().is_dir() {
            return Err(CoreError::game_dir_invalid(format!(
                "{} is not a directory",
                game_dir.display()
            )));
        }
        let app_backup_present = fs::symlink_metadata(paths::backup_dir(game_dir)).is_ok();
        match mode {
            InstallMode::Overlay => {
                if !app_backup_present && legacy::legacy_backup_present(game_dir) {
                    return Err(CoreError::legacy_install_present(format!(
                        "found legacy backup directory {}",
                        legacy::legacy_backup_dir(game_dir).display()
                    )));
                }
                let config_rel = &game_mod.recipe.config_line.path;
                let archcfg_path = safe_game_file_path(game_dir, config_rel)?;
                let config_meta = match fs::symlink_metadata(&archcfg_path) {
                    Ok(meta) => meta,
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                        return Err(CoreError::config_archcfg_missing(format!(
                            "{config_rel} is missing"
                        )));
                    }
                    Err(error) => return Err(CoreError::io(archcfg_path.display(), error)),
                };
                if !config_meta.file_type().is_file() {
                    return Err(CoreError::config_archcfg_missing(format!(
                        "{config_rel} is not a regular file"
                    )));
                }
                let config_bytes = fs::read(&archcfg_path)
                    .map_err(|error| CoreError::io(archcfg_path.display(), error))?;
                let config_state =
                    archcfg::archcfg_state(&config_bytes, game_mod.recipe.config_line.strategy);
                if game_mod.recipe.config_line.require_crlf && !config_state.crlf_ok {
                    return Err(CoreError::config_invalid_crlf(format!(
                        "{config_rel} contains {} LF-only line(s)",
                        config_state.lf_only_lines
                    )));
                }
            }
            InstallMode::Archive => {
                if !app_backup_present && legacy::legacy_manifest_path(game_dir).is_file() {
                    return Err(CoreError::legacy_install_present(format!(
                        "found legacy backup directory {}",
                        legacy::legacy_backup_dir(game_dir).display()
                    )));
                }
            }
        }
        if !write_probe_writable(game_dir) {
            return Err(CoreError::game_dir_not_writable(format!(
                "game directory is not writable: {}",
                game_dir.display()
            )));
        }
        if mode == InstallMode::Overlay {
            let report =
                install::check_overlay_with_style(game_dir, game, &game_mod.id, Some(style_id));
            let foreign = report
                .items
                .iter()
                .any(|item| item.id == "overlay_foreign" && item.status == CheckItemStatus::Fail);
            if foreign {
                return Err(CoreError::overlay_foreign_files(
                    "el_overlay contains files that do not belong to this translation",
                ));
            }
        }
        Ok(())
    }

    pub fn restore_mod(&self, game_id: &str) -> Result<RestoreResultView, ApiError> {
        let loaded = self.load_for_work().map_err(ApiError::from_core)?;
        let game = find_game(&loaded.catalog, game_id).map_err(ApiError::from_core)?;
        ensure_platform_supported(game).map_err(ApiError::from_core)?;
        let settings = self.settings_snapshot();
        let game_dir = self
            .active_dir(game, &settings)
            .map_err(ApiError::from_core)?;

        let backup_dir = paths::backup_dir(&game_dir);
        let backup_exists = fs::symlink_metadata(&backup_dir).is_ok();

        let (kind, outcome, kept_backup, kept_files) = if backup_exists {
            if manifest_recipe_kind(&game_dir) == Some(RecipeKind::Archive) {
                let report =
                    archive::restore_archive(&game_dir, game).map_err(ApiError::from_core)?;
                let kind = if report.outcome == RestoreOutcome::NothingToRestore {
                    RestoreKind::None
                } else {
                    RestoreKind::App
                };
                (kind, report.outcome, report.kept_backup, Vec::new())
            } else {
                let report =
                    install::restore_overlay(&game_dir, game).map_err(ApiError::from_core)?;
                (
                    report.kind,
                    report.outcome,
                    report.kept_backup,
                    report.kept_files,
                )
            }
        } else if legacy::legacy_backup_present(&game_dir) {
            let report = install::restore_legacy(&game_dir).map_err(ApiError::from_core)?;
            (
                report.kind,
                report.outcome,
                report.kept_backup,
                report.kept_files,
            )
        } else {
            (
                RestoreKind::None,
                RestoreOutcome::NothingToRestore,
                false,
                Vec::new(),
            )
        };

        let message_el = messages_el::restore_message_with_kept(kind, outcome, &kept_files);
        let state = self.build_state(&loaded.catalog, loaded.status);
        Ok(RestoreResultView {
            game_id: game.id.clone(),
            kind,
            outcome,
            kept_backup,
            kept_files,
            message_el,
            state,
        })
    }

    pub fn check_mod(&self, game_id: &str) -> Result<AppStateView, ApiError> {
        let loaded = self.load_for_work().map_err(ApiError::from_core)?;
        let game = find_game(&loaded.catalog, game_id).map_err(ApiError::from_core)?;
        ensure_platform_supported(game).map_err(ApiError::from_core)?;
        let settings = self.settings_snapshot();
        self.active_dir(game, &settings)
            .map_err(ApiError::from_core)?;
        Ok(self.build_state_verified(&loaded.catalog, loaded.status, Some(game.id.as_str())))
    }

    pub fn open_known_path(
        &self,
        kind: KnownPathKind,
        game_id: Option<&str>,
    ) -> Result<PathBuf, ApiError> {
        match kind {
            KnownPathKind::ConfigDir | KnownPathKind::LogsDir | KnownPathKind::CacheDir => {
                let dir = match kind {
                    KnownPathKind::ConfigDir => self.paths.config_dir.clone(),
                    KnownPathKind::LogsDir => self.paths.log_dir.clone(),
                    KnownPathKind::CacheDir => self.paths.cache_dir.clone(),
                    _ => unreachable!(),
                };
                fs::create_dir_all(&dir).map_err(|error| {
                    ApiError::from_core(CoreError::open_path_failed(format!(
                        "could not create {}: {error}",
                        dir.display()
                    )))
                })?;
                Ok(dir)
            }
            KnownPathKind::GameDir | KnownPathKind::BackupDir => {
                let Some(game_id) = game_id.filter(|value| !value.trim().is_empty()) else {
                    return Err(ApiError::from_core(CoreError::open_path_failed(format!(
                        "gameId is required for {kind:?}"
                    ))));
                };
                let loaded = self.load_for_work().map_err(|error| {
                    ApiError::from_core(CoreError::open_path_failed(format!(
                        "could not load catalog: {}",
                        error.detail()
                    )))
                })?;
                let game = find_game(&loaded.catalog, game_id).map_err(|error| {
                    ApiError::from_core(CoreError::open_path_failed(format!(
                        "could not resolve game: {}",
                        error.detail()
                    )))
                })?;
                let settings = self.settings_snapshot();
                let game_dir = self.active_dir(game, &settings).map_err(|error| {
                    ApiError::from_core(CoreError::open_path_failed(format!(
                        "game folder is unavailable: {}",
                        error.detail()
                    )))
                })?;
                if kind == KnownPathKind::GameDir {
                    return Ok(game_dir);
                }
                let backup_dir = paths::backup_dir(&game_dir);
                if !backup_dir.is_dir() {
                    return Err(ApiError::from_core(CoreError::open_path_failed(format!(
                        "backup folder does not exist: {}",
                        backup_dir.display()
                    ))));
                }
                Ok(backup_dir)
            }
        }
    }

    fn build_state(&self, catalog: &Catalog, status: CatalogStatus) -> AppStateView {
        self.build_state_verified(catalog, status, None)
    }

    /// Builds the full app state. `verify_game_id` selects one game whose archive installation is
    /// fully verified (SHA-256 through the persistent hash cache); every other game uses fast
    /// metadata-only detection so loading the library never blocks on multi-GB hashing.
    fn build_state_verified(
        &self,
        catalog: &Catalog,
        status: CatalogStatus,
        verify_game_id: Option<&str>,
    ) -> AppStateView {
        let settings = self.settings_snapshot();
        let current_platform = Platform::current();
        let mut cache_guard = verify_game_id.map(|_| self.lock_hash_cache());
        let games = catalog
            .games
            .iter()
            .map(|game| {
                let verify = verify_game_id == Some(game.id.as_str());
                let cache = if verify {
                    cache_guard.as_deref_mut()
                } else {
                    None
                };
                self.build_game_view(game, &settings, current_platform, verify, cache)
            })
            .collect();
        if let Some(cache) = cache_guard.as_mut() {
            cache.save_if_dirty();
        }
        AppStateView {
            app: self.app_info(),
            catalog: status,
            games,
        }
    }

    fn build_game_view(
        &self,
        game: &BuiltGame,
        settings: &Settings,
        current_platform: Option<Platform>,
        verify_archive: bool,
        mut hash_cache: Option<&mut HashCache>,
    ) -> GameView {
        let install = self.build_install_view(game, settings);
        let active_dir = match &install.active {
            Some(candidate) if candidate.valid => Some(PathBuf::from(&candidate.path)),
            _ => None,
        };
        let platform_supported = current_platform
            .map(|platform| game.platforms.contains(&platform))
            .unwrap_or(false);
        let mods = game
            .mods
            .iter()
            .map(|game_mod| {
                let install_state = if !platform_supported {
                    InstallStateView {
                        status: InstallStatus::Unsupported,
                        installed_mod_id: None,
                        installed_version: None,
                        installed_at: None,
                        mode: None,
                        installed_style: None,
                        check: None,
                        message_el: Some(
                            messages_el::install_status_message(InstallStatus::Unsupported)
                                .to_string(),
                        ),
                    }
                } else if let Some(dir) = &active_dir {
                    self.detect_mod_state(
                        dir,
                        game,
                        game_mod,
                        verify_archive,
                        hash_cache.as_deref_mut(),
                    )
                } else {
                    InstallStateView::not_installed()
                };
                ModView {
                    summary: build_mod_summary(game_mod),
                    install_state,
                }
            })
            .collect();
        GameView {
            id: game.id.clone(),
            title: game.title.clone(),
            title_el: game.title_el.clone(),
            summary_el: game.summary_el.clone(),
            platforms: game.platforms.clone(),
            stores: game
                .stores
                .iter()
                .map(|store| GameStore {
                    store: store.store,
                    app_id: store.app_id.clone(),
                })
                .collect(),
            install,
            mods,
        }
    }

    fn build_install_view(&self, game: &BuiltGame, settings: &Settings) -> GameInstallView {
        let detections: Vec<DetectedCandidate> = detect::detect_steam(game, &self.detect_env)
            .into_iter()
            .map(candidate_from_detected)
            .collect();
        let manual_path = settings.manual_game_dir(&game.id).map(str::to_string);
        if let Some(raw_path) = &manual_path {
            let manual = candidate_from_detected(detect::detect_manual(game, Path::new(raw_path)));
            let status = if manual.valid {
                InstallLocationStatus::Ok
            } else {
                InstallLocationStatus::Invalid
            };
            return GameInstallView {
                detections,
                manual_path,
                active: Some(manual),
                status,
            };
        }
        let active = detections.iter().find(|candidate| candidate.valid).cloned();
        let status = if active.is_some() {
            InstallLocationStatus::Ok
        } else if detections.is_empty() {
            InstallLocationStatus::NotFound
        } else {
            InstallLocationStatus::Invalid
        };
        GameInstallView {
            detections,
            manual_path: None,
            active,
            status,
        }
    }

    fn active_dir(&self, game: &BuiltGame, settings: &Settings) -> CoreResult<PathBuf> {
        let view = self.build_install_view(game, settings);
        match view.active {
            Some(candidate) if candidate.valid => Ok(PathBuf::from(candidate.path)),
            Some(candidate) => Err(CoreError::game_dir_invalid(format!(
                "{}: {}",
                candidate.path,
                candidate.problems.join("; ")
            ))),
            None => Err(CoreError::game_dir_invalid(
                "no valid game folder was detected or selected",
            )),
        }
    }

    fn detect_mod_state(
        &self,
        game_dir: &Path,
        game: &BuiltGame,
        game_mod: &BuiltMod,
        verify_archive: bool,
        hash_cache: Option<&mut HashCache>,
    ) -> InstallStateView {
        if manifest_recipe_kind(game_dir) == Some(RecipeKind::Archive) {
            let detected = match (verify_archive, hash_cache) {
                (true, Some(cache)) => {
                    archive::detect_archive_state_cached(game_dir, game, game_mod, cache)
                }
                (true, None) => archive::detect_archive_state(game_dir, game, game_mod),
                (false, _) => archive::detect_archive_state_fast(game_dir, game, game_mod),
            };
            return match detected {
                Ok(report) => archive_state_to_view(report),
                Err(error) => InstallStateView {
                    status: InstallStatus::BackupDamaged,
                    installed_mod_id: None,
                    installed_version: None,
                    installed_at: None,
                    mode: Some(InstallMode::Archive),
                    installed_style: None,
                    check: None,
                    message_el: Some(ApiError::from_core(error).message),
                },
            };
        }
        install_state_to_view(install::detect_install_state(game_dir, game, &game_mod.id))
    }
}

struct ProgressEmitter<'a> {
    game_id: String,
    last_percent: u8,
    callback: &'a mut dyn FnMut(InstallProgressEvent),
}

impl<'a> ProgressEmitter<'a> {
    fn new(game_id: &str, callback: &'a mut dyn FnMut(InstallProgressEvent)) -> Self {
        Self {
            game_id: game_id.to_string(),
            last_percent: 0,
            callback,
        }
    }

    fn last_percent(&self) -> u8 {
        self.last_percent
    }

    fn emit(
        &mut self,
        phase: ProgressPhase,
        percent: u8,
        downloaded_bytes: Option<u64>,
        total_bytes: Option<u64>,
        message_el: &str,
    ) {
        let percent = percent.max(self.last_percent).min(100);
        self.last_percent = percent;
        (self.callback)(InstallProgressEvent {
            game_id: self.game_id.clone(),
            phase,
            percent,
            downloaded_bytes,
            total_bytes,
            message_el: message_el.to_string(),
        });
    }
}

/// Reads `recipe_kind` straight from the manifest JSON so archive manifests with backslash entry
/// paths are still routed to archive-mode detection/restore.
fn manifest_recipe_kind(game_dir: &Path) -> Option<RecipeKind> {
    let backup_dir = paths::backup_dir(game_dir);
    let backup_meta = fs::symlink_metadata(&backup_dir).ok()?;
    if !backup_meta.file_type().is_dir() {
        return None;
    }
    let path = backup::manifest_path(&backup_dir);
    let manifest_meta = fs::symlink_metadata(&path).ok()?;
    if !manifest_meta.file_type().is_file() {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    let value: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    match value.get("recipe_kind").and_then(|kind| kind.as_str()) {
        Some("archive") => Some(RecipeKind::Archive),
        Some("overlay") => Some(RecipeKind::Overlay),
        _ => None,
    }
}

fn find_game<'a>(catalog: &'a Catalog, game_id: &str) -> CoreResult<&'a BuiltGame> {
    catalog
        .games
        .iter()
        .find(|game| game.id == game_id)
        .ok_or_else(|| CoreError::game_unknown(format!("unknown game id: {game_id}")))
}

fn find_mod(game: &BuiltGame) -> CoreResult<&BuiltMod> {
    game.mods
        .iter()
        .find(|item| item.id == "greek-el")
        .or_else(|| game.mods.first())
        .ok_or_else(|| CoreError::game_unknown(format!("game {} has no mods", game.id)))
}

fn ensure_platform_supported(game: &BuiltGame) -> CoreResult<()> {
    let platform = Platform::current()
        .ok_or_else(|| CoreError::unsupported_platform("current operating system"))?;
    if !game.platforms.contains(&platform) {
        return Err(CoreError::unsupported_platform(format!(
            "game {} does not support {}",
            game.id, platform
        )));
    }
    Ok(())
}

fn validate_archive_mode(
    game_mod: &BuiltMod,
    mode: InstallMode,
    style_id: Option<&str>,
) -> CoreResult<()> {
    if mode != InstallMode::Archive {
        return Ok(());
    }
    let style = resolve_recipe_style(&game_mod.recipe, style_id)?;
    let Some(compat) = &style.compat_archive_mode else {
        return Err(CoreError::archive_mode_unavailable(
            "mod style has no compat_archive_mode",
        ));
    };
    if compat.kind != CompatArchiveKind::SomArchive {
        return Err(CoreError::archive_mode_unavailable(
            "unsupported archive mode kind",
        ));
    }
    for required in &compat.required_payload_files {
        if !game_mod
            .payload
            .files
            .iter()
            .any(|file| file.name == *required)
        {
            return Err(CoreError::archive_mode_unavailable(format!(
                "required payload file {required} is missing"
            )));
        }
    }
    Ok(())
}

fn candidate_from_detected(detected: detect::DetectedPath) -> DetectedCandidate {
    DetectedCandidate {
        path: display_path(&detected.path),
        source: match detected.source {
            detect::DetectSource::Steam => crate::dto::DetectionSource::Steam,
            detect::DetectSource::Manual => crate::dto::DetectionSource::Manual,
        },
        valid: detected.valid,
        problems: detected.problems,
    }
}

fn build_mod_summary(game_mod: &BuiltMod) -> ModSummaryView {
    ModSummaryView {
        id: game_mod.id.clone(),
        name_el: game_mod.name_el.clone(),
        version: game_mod.version.to_string(),
        size_bytes: game_mod.payload.size,
        released_at: game_mod.released_at.to_string(),
        summary_el: game_mod.summary_el.clone(),
        notes_el: game_mod.notes_el.clone(),
        changelog_el: game_mod
            .changelog_el
            .iter()
            .map(|entry| ChangelogEntryView {
                version: entry.version.to_string(),
                date: entry.date.to_string(),
                items_el: entry.items_el.clone(),
            })
            .collect(),
        supports_archive_mode: game_mod
            .recipe
            .styles
            .iter()
            .any(|style| style.compat_archive_mode.is_some()),
        styles: game_mod
            .recipe
            .styles
            .iter()
            .map(|style| ModStyleView {
                id: style.id.clone(),
                name_el: style.name_el.clone(),
                description_el: style.description_el.clone(),
            })
            .collect(),
    }
}

pub(crate) fn check_report_to_view(report: &CheckReport) -> CheckReportView {
    CheckReportView {
        ok: report.ok,
        items: report
            .items
            .iter()
            .map(|item| CheckItemView {
                id: item.id.clone(),
                label_el: messages_el::check_label_el(&item.id),
                status: item.status,
                detail_el: item.detail.clone(),
            })
            .collect(),
    }
}

fn install_state_to_view(state: InstallState) -> InstallStateView {
    let message_el = state
        .message_el
        .or_else(|| Some(messages_el::install_status_message(state.status).to_string()));
    InstallStateView {
        status: state.status,
        installed_mod_id: state.installed_mod_id,
        installed_version: state.installed_version,
        installed_at: state.installed_at,
        mode: state.mode,
        installed_style: state.installed_style,
        check: state.check.as_ref().map(check_report_to_view),
        message_el,
    }
}

fn archive_state_to_view(report: archive::ArchiveStateReport) -> InstallStateView {
    InstallStateView {
        status: report.status,
        installed_mod_id: report.installed_mod_id,
        installed_version: report.installed_version,
        installed_at: report.installed_at,
        mode: report.mode,
        installed_style: report.installed_style,
        check: report.check.as_ref().map(check_report_to_view),
        message_el: Some(messages_el::install_status_message(report.status).to_string()),
    }
}

fn fetch_remote_catalog(url: &str) -> CoreResult<FetchedCatalog> {
    let parsed = validate_catalog_url(url)?;
    let client = Client::builder()
        .redirect(Policy::limited(CATALOG_REDIRECT_LIMIT))
        .connect_timeout(CATALOG_CONNECT_TIMEOUT)
        .timeout(CATALOG_REQUEST_TIMEOUT)
        .no_proxy()
        .build()
        .map_err(|error| {
            CoreError::catalog_fetch_failed(format!("failed to create HTTP client: {error}"))
        })?;
    let response = client.get(parsed.clone()).send().map_err(|error| {
        CoreError::catalog_fetch_failed(format!("catalog request to {parsed} failed: {error}"))
    })?;
    let status = response.status();
    if !status.is_success() {
        return Err(CoreError::catalog_fetch_failed(format!(
            "catalog server returned HTTP {} {} for {parsed}",
            status.as_u16(),
            status.canonical_reason().unwrap_or("")
        )));
    }
    let mut bytes = Vec::new();
    response
        .take(CATALOG_MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| {
            CoreError::catalog_fetch_failed(format!(
                "failed reading catalog response from {parsed}: {error}"
            ))
        })?;
    if bytes.len() as u64 > CATALOG_MAX_BYTES {
        return Err(CoreError::catalog_fetch_failed(format!(
            "catalog response from {parsed} exceeds {CATALOG_MAX_BYTES} bytes"
        )));
    }
    let json = String::from_utf8(bytes).map_err(|error| {
        CoreError::catalog_invalid(format!("catalog response is not valid UTF-8: {error}"))
    })?;
    let catalog = Catalog::from_json_str_remote(&json)?;
    let meta = CatalogCacheMeta {
        fetched_at: utc_now_rfc3339(),
        url: url.to_string(),
    };
    Ok(FetchedCatalog {
        json,
        meta,
        catalog,
    })
}

fn validate_catalog_url(value: &str) -> CoreResult<reqwest::Url> {
    let parsed = reqwest::Url::parse(value).map_err(|error| {
        CoreError::catalog_fetch_failed(format!("invalid catalog URL {value:?}: {error}"))
    })?;
    if parsed.host_str().is_none() {
        return Err(CoreError::catalog_fetch_failed(format!(
            "catalog URL has no host: {value}"
        )));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(CoreError::catalog_fetch_failed(
            "catalog URL must not contain credentials",
        ));
    }
    match parsed.scheme() {
        "https" => Ok(parsed),
        "http" => {
            let host = parsed.host_str().unwrap_or("");
            let loopback = matches!(host, "localhost" | "127.0.0.1" | "::1" | "[::1]");
            if loopback {
                Ok(parsed)
            } else {
                Err(CoreError::catalog_fetch_failed(format!(
                    "catalog URL must use https: {value}"
                )))
            }
        }
        other => Err(CoreError::catalog_fetch_failed(format!(
            "catalog URL scheme {other:?} is not allowed"
        ))),
    }
}

fn utc_now_rfc3339() -> String {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0);
    let days = (seconds / 86_400) as i64;
    let rem = seconds % 86_400;
    let (year, month, day) = civil_from_days(days);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",
        rem / 3600,
        (rem % 3600) / 60,
        rem % 60
    )
}

fn civil_from_days(days_since_epoch: i64) -> (i64, u32, u32) {
    let z = days_since_epoch + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let year = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let month = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let year = if month <= 2 { year + 1 } else { year };
    (year, month, day)
}
