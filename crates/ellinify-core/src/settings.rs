use std::fs;
use std::path::{Path, PathBuf};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use url::Url;

use crate::error::{CoreError, CoreResult};
use crate::fsutil::atomic_write_bytes;
use crate::paths::AppPaths;
use crate::types::{is_valid_id, Settings};

pub const SETTINGS_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SettingsLoad {
    pub settings: Settings,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CatalogCacheMeta {
    pub fetched_at: String,
    pub url: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct CatalogCacheFile {
    fetched_at: String,
    url: String,
    catalog: Value,
}

impl Settings {
    pub fn manual_game_dir(&self, game_id: &str) -> Option<&str> {
        self.manual_game_dirs.get(game_id).map(String::as_str)
    }

    pub fn set_manual_game_dir(&mut self, game_id: impl Into<String>, path: impl Into<String>) {
        self.manual_game_dirs.insert(game_id.into(), path.into());
    }

    pub fn clear_manual_game_dir(&mut self, game_id: &str) -> bool {
        self.manual_game_dirs.remove(game_id).is_some()
    }
}

pub fn load_settings(paths: &AppPaths) -> SettingsLoad {
    let path = paths.settings_file();
    let bytes = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return SettingsLoad {
                settings: Settings::default(),
                warning: None,
            };
        }
        Err(err) => {
            return SettingsLoad {
                settings: Settings::default(),
                warning: Some(format!(
                    "could not read settings file {}: {err}",
                    path.display()
                )),
            };
        }
    };
    let parsed = serde_json::from_slice::<Settings>(&bytes)
        .map_err(|err| format!("invalid settings JSON: {err}"))
        .and_then(|settings| validate_settings(&settings).map(|()| settings));
    match parsed {
        Ok(settings) => SettingsLoad {
            settings,
            warning: None,
        },
        Err(reason) => SettingsLoad {
            settings: Settings::default(),
            warning: Some(quarantine_corrupt_settings(&path, &reason)),
        },
    }
}

pub fn save_settings(paths: &AppPaths, settings: &Settings) -> CoreResult<()> {
    validate_settings(settings).map_err(CoreError::io_msg)?;
    let mut bytes = serde_json::to_vec_pretty(settings)
        .map_err(|err| CoreError::io("serialize settings", err))?;
    bytes.push(b'\n');
    atomic_write_bytes(paths.settings_file(), &bytes)
}

pub fn read_catalog_cache(paths: &AppPaths) -> Option<(CatalogCacheMeta, String)> {
    let bytes = fs::read(paths.catalog_cache_file()).ok()?;
    let file: CatalogCacheFile = serde_json::from_slice(&bytes).ok()?;
    let meta = CatalogCacheMeta {
        fetched_at: file.fetched_at,
        url: file.url,
    };
    validate_cache_meta(&meta).ok()?;
    if !file.catalog.is_object() {
        return None;
    }
    let catalog_json = serde_json::to_string(&file.catalog).ok()?;
    Some((meta, catalog_json))
}

fn normalize_cache_url(url: &str) -> String {
    let trimmed = url.trim();
    match url::Url::parse(trimmed) {
        Ok(parsed) => parsed.to_string(),
        Err(_) => trimmed.to_string(),
    }
}

/// Read the catalog cache only when it was written for `expected_url` (normalized comparison).
pub fn read_catalog_cache_for_url(
    paths: &AppPaths,
    expected_url: &str,
) -> Option<(CatalogCacheMeta, String)> {
    let (meta, catalog_json) = read_catalog_cache(paths)?;
    if normalize_cache_url(&meta.url) != normalize_cache_url(expected_url) {
        return None;
    }
    Some((meta, catalog_json))
}

pub fn write_catalog_cache(
    paths: &AppPaths,
    meta: &CatalogCacheMeta,
    catalog_json_str: &str,
) -> CoreResult<()> {
    validate_cache_meta(meta)
        .map_err(|reason| CoreError::io_msg(format!("invalid catalog cache metadata: {reason}")))?;
    let catalog: Value = serde_json::from_str(catalog_json_str).map_err(|err| {
        CoreError::catalog_invalid(format!("catalog cache JSON is invalid: {err}"))
    })?;
    if !catalog.is_object() {
        return Err(CoreError::catalog_invalid(
            "catalog cache JSON must be an object",
        ));
    }
    let file = CatalogCacheFile {
        fetched_at: meta.fetched_at.clone(),
        url: meta.url.clone(),
        catalog,
    };
    let bytes =
        serde_json::to_vec(&file).map_err(|err| CoreError::io("serialize catalog cache", err))?;
    atomic_write_bytes(paths.catalog_cache_file(), &bytes)
}

fn validate_settings(settings: &Settings) -> Result<(), String> {
    if settings.schema_version != SETTINGS_SCHEMA_VERSION {
        return Err(format!(
            "unsupported schema_version {} (expected {})",
            settings.schema_version, SETTINGS_SCHEMA_VERSION
        ));
    }
    for (game_id, path) in &settings.manual_game_dirs {
        if !is_valid_id(game_id) {
            return Err(format!("invalid game id {game_id:?} in manual_game_dirs"));
        }
        if path.trim().is_empty() {
            return Err(format!("empty manual_game_dirs path for {game_id:?}"));
        }
        if path.contains('\0') {
            return Err(format!(
                "manual_game_dirs path for {game_id:?} contains a NUL byte"
            ));
        }
    }
    if let Some(url) = &settings.catalog_url_override {
        if url.trim().is_empty() {
            return Err("catalog_url_override must not be empty".to_string());
        }
    }
    Ok(())
}

fn validate_cache_meta(meta: &CatalogCacheMeta) -> Result<(), String> {
    validate_cache_url(&meta.url)?;
    DateTime::parse_from_rfc3339(&meta.fetched_at)
        .map_err(|err| format!("fetched_at is not RFC3339: {err}"))?;
    Ok(())
}

fn validate_cache_url(raw: &str) -> Result<(), String> {
    if raw.trim().is_empty() {
        return Err("url must not be empty".to_string());
    }
    if raw.trim() != raw {
        return Err("url must not contain surrounding whitespace".to_string());
    }
    let parsed = Url::parse(raw).map_err(|err| format!("url is not a valid URL: {err}"))?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("url must not contain credentials".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "url must include a host".to_string())?;
    match parsed.scheme() {
        "https" => Ok(()),
        "http" => {
            if matches!(host, "localhost" | "127.0.0.1" | "::1" | "[::1]") {
                Ok(())
            } else {
                Err("url must use https (http is allowed only for loopback dev hosts)".to_string())
            }
        }
        scheme => Err(format!("url scheme {scheme:?} is not allowed")),
    }
}

fn quarantine_corrupt_settings(path: &Path, reason: &str) -> String {
    let timestamp = Utc::now().format("%Y%m%dT%H%M%SZ").to_string();
    let target = corrupt_settings_path(path, &timestamp);
    match fs::rename(path, &target) {
        Ok(()) => format!(
            "settings file {} was invalid ({reason}); moved to {}",
            path.display(),
            target.display()
        ),
        Err(err) => format!(
            "settings file {} was invalid ({reason}); could not move it to {}: {err}",
            path.display(),
            target.display()
        ),
    }
}

fn corrupt_settings_path(path: &Path, timestamp: &str) -> PathBuf {
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("settings.json");
    let mut candidate = path.with_file_name(format!("{file_name}.corrupt-{timestamp}"));
    let mut suffix = 0u32;
    while candidate.exists() {
        suffix += 1;
        candidate = path.with_file_name(format!("{file_name}.corrupt-{timestamp}-{suffix}"));
    }
    candidate
}
