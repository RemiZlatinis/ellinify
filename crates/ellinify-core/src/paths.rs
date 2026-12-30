use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use crate::config::{
    BACKUP_DIR, ENV_CACHE_DIR, ENV_CONFIG_DIR, ENV_LOG_DIR, LEGACY_BACKUP_DIR, OVERLAY_DIR,
};
use crate::error::{CoreError, CoreResult};
use crate::types::Platform;

pub const SETTINGS_FILE: &str = "settings.json";
pub const CATALOG_CACHE_FILE: &str = "catalog.json";
pub const HASH_CACHE_FILE: &str = "hash-cache.json";
pub const PAYLOAD_CACHE_DIR: &str = "payloads";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppEnv {
    pub platform: Platform,
    pub home_dir: Option<PathBuf>,
    pub vars: BTreeMap<String, String>,
}

impl AppEnv {
    pub fn new(
        platform: Platform,
        home_dir: Option<PathBuf>,
        vars: BTreeMap<String, String>,
    ) -> Self {
        Self {
            platform,
            home_dir,
            vars,
        }
    }

    pub fn from_process() -> CoreResult<Self> {
        let platform = Platform::current()
            .ok_or_else(|| CoreError::unsupported_platform("current operating system"))?;
        let vars: BTreeMap<String, String> = std::env::vars_os()
            .map(|(key, value)| {
                (
                    key.to_string_lossy().into_owned(),
                    value.to_string_lossy().into_owned(),
                )
            })
            .collect();
        let home_key = match platform {
            Platform::Windows => "USERPROFILE",
            Platform::Linux => "HOME",
        };
        let home_dir = vars
            .get(home_key)
            .filter(|value| !value.is_empty())
            .map(PathBuf::from);
        Ok(Self {
            platform,
            home_dir,
            vars,
        })
    }

    fn var(&self, key: &str) -> Option<&str> {
        self.vars
            .get(key)
            .map(String::as_str)
            .filter(|value| !value.is_empty())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppPaths {
    pub config_dir: PathBuf,
    pub cache_dir: PathBuf,
    pub log_dir: PathBuf,
}

impl AppPaths {
    pub fn resolve() -> CoreResult<Self> {
        let env = AppEnv::from_process()?;
        Self::from_env(&env)
    }

    pub fn from_env(env: &AppEnv) -> CoreResult<Self> {
        let (config_default, cache_default, log_default): (DirResolver, DirResolver, DirResolver) =
            match env.platform {
                Platform::Linux => (linux_config_dir, linux_cache_dir, linux_log_dir),
                Platform::Windows => (windows_config_dir, windows_cache_dir, windows_log_dir),
            };
        Ok(Self {
            config_dir: resolve_dir(env, ENV_CONFIG_DIR, config_default, "config")?,
            cache_dir: resolve_dir(env, ENV_CACHE_DIR, cache_default, "cache")?,
            log_dir: resolve_dir(env, ENV_LOG_DIR, log_default, "log")?,
        })
    }

    pub fn ensure_dirs(&self) -> CoreResult<()> {
        for (label, dir) in [
            ("config", &self.config_dir),
            ("cache", &self.cache_dir),
            ("log", &self.log_dir),
        ] {
            std::fs::create_dir_all(dir).map_err(|err| {
                CoreError::io(format!("create {label} directory {}", dir.display()), err)
            })?;
        }
        Ok(())
    }

    pub fn settings_file(&self) -> PathBuf {
        self.config_dir.join(SETTINGS_FILE)
    }

    pub fn catalog_cache_file(&self) -> PathBuf {
        self.cache_dir.join(CATALOG_CACHE_FILE)
    }

    pub fn catalog_file(&self) -> PathBuf {
        self.catalog_cache_file()
    }

    pub fn hash_cache_file(&self) -> PathBuf {
        self.cache_dir.join(HASH_CACHE_FILE)
    }

    pub fn payloads_cache_dir(&self) -> PathBuf {
        self.cache_dir.join(PAYLOAD_CACHE_DIR)
    }
}

pub fn backup_dir(game_dir: &Path) -> PathBuf {
    game_dir.join(BACKUP_DIR)
}

pub fn legacy_backup_dir(game_dir: &Path) -> PathBuf {
    game_dir.join(LEGACY_BACKUP_DIR)
}

pub fn overlay_dir(game_dir: &Path) -> PathBuf {
    game_dir.join(OVERLAY_DIR)
}

type DirResolver = fn(&AppEnv) -> Option<PathBuf>;

fn is_windows_absolute_path(value: &str) -> bool {
    if value.contains('\0') {
        return false;
    }
    let bytes = value.as_bytes();
    if bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/')
    {
        return true;
    }
    if let Some(rest) = value.strip_prefix(r"\\?\") {
        if let Some(unc) = rest.strip_prefix(r"UNC\") {
            return unc_has_server_and_share(unc);
        }
        return is_windows_absolute_path(rest);
    }
    if let Some(rest) = value.strip_prefix(r"\\") {
        return unc_has_server_and_share(rest);
    }
    false
}

fn unc_has_server_and_share(rest: &str) -> bool {
    let mut parts = rest.split(['\\', '/']).filter(|part| !part.is_empty());
    parts.next().is_some() && parts.next().is_some()
}

fn is_absolute_value_for(platform: Platform, value: &str) -> bool {
    if value.contains('\0') {
        return false;
    }
    match platform {
        Platform::Linux => value.starts_with('/'),
        Platform::Windows => is_windows_absolute_path(value),
    }
}

fn is_absolute_path_for(platform: Platform, path: &Path) -> bool {
    let bytes = path.as_os_str().as_encoded_bytes();
    if bytes.contains(&0) {
        return false;
    }
    match platform {
        Platform::Linux => bytes.starts_with(b"/"),
        Platform::Windows => is_windows_absolute_path(&path.to_string_lossy()),
    }
}

fn resolve_dir(
    env: &AppEnv,
    override_key: &str,
    default: DirResolver,
    label: &str,
) -> CoreResult<PathBuf> {
    if let Some(value) = env.var(override_key) {
        if !is_absolute_value_for(env.platform, value) {
            return Err(CoreError::io_msg(format!(
                "{label} directory override {override_key} must be an absolute path without NUL bytes: {value:?}"
            )));
        }
        return Ok(PathBuf::from(value));
    }
    default(env).ok_or_else(|| {
        CoreError::io_msg(format!(
            "could not resolve {label} directory; set {override_key} or provide a home directory"
        ))
    })
}

fn linux_env_absolute<'a>(env: &'a AppEnv, key: &str) -> Option<&'a str> {
    env.var(key)
        .filter(|value| is_absolute_value_for(Platform::Linux, value))
}

fn linux_home(env: &AppEnv) -> Option<PathBuf> {
    env.home_dir
        .clone()
        .filter(|path| is_absolute_path_for(Platform::Linux, path))
        .or_else(|| linux_env_absolute(env, "HOME").map(PathBuf::from))
}

fn linux_config_dir(env: &AppEnv) -> Option<PathBuf> {
    if let Some(base) = linux_env_absolute(env, "XDG_CONFIG_HOME") {
        return Some(PathBuf::from(base).join("ellinify"));
    }
    Some(linux_home(env)?.join(".config").join("ellinify"))
}

fn linux_cache_dir(env: &AppEnv) -> Option<PathBuf> {
    if let Some(base) = linux_env_absolute(env, "XDG_CACHE_HOME") {
        return Some(PathBuf::from(base).join("ellinify"));
    }
    Some(linux_home(env)?.join(".cache").join("ellinify"))
}

fn linux_log_dir(env: &AppEnv) -> Option<PathBuf> {
    if let Some(base) = linux_env_absolute(env, "XDG_STATE_HOME") {
        return Some(PathBuf::from(base).join("ellinify").join("logs"));
    }
    Some(
        linux_home(env)?
            .join(".local")
            .join("state")
            .join("ellinify")
            .join("logs"),
    )
}

fn windows_env_absolute<'a>(env: &'a AppEnv, key: &str) -> Option<&'a str> {
    env.var(key)
        .filter(|value| is_absolute_value_for(Platform::Windows, value))
}

fn windows_home(env: &AppEnv) -> Option<PathBuf> {
    env.home_dir
        .clone()
        .filter(|path| is_absolute_path_for(Platform::Windows, path))
        .or_else(|| windows_env_absolute(env, "USERPROFILE").map(PathBuf::from))
}

fn windows_join(base: &Path, parts: &[&str]) -> PathBuf {
    let text = base.to_string_lossy();
    let mut joined = text.trim_end_matches(['\\', '/']).to_string();
    for part in parts {
        joined.push('\\');
        joined.push_str(part);
    }
    PathBuf::from(joined)
}

fn windows_config_dir(env: &AppEnv) -> Option<PathBuf> {
    if let Some(base) = windows_env_absolute(env, "APPDATA") {
        return Some(windows_join(Path::new(base), &["Ellinify"]));
    }
    let home = windows_home(env)?;
    Some(windows_join(&home, &["AppData", "Roaming", "Ellinify"]))
}

fn windows_local_dir(env: &AppEnv, leaf: &str) -> Option<PathBuf> {
    if let Some(base) = windows_env_absolute(env, "LOCALAPPDATA") {
        return Some(windows_join(Path::new(base), &["Ellinify", leaf]));
    }
    let home = windows_home(env)?;
    Some(windows_join(&home, &["AppData", "Local", "Ellinify", leaf]))
}

fn windows_cache_dir(env: &AppEnv) -> Option<PathBuf> {
    windows_local_dir(env, "cache")
}

fn windows_log_dir(env: &AppEnv) -> Option<PathBuf> {
    windows_local_dir(env, "logs")
}
