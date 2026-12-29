use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use ellinify_core::paths::{
    backup_dir, legacy_backup_dir, overlay_dir, AppEnv, AppPaths, CATALOG_CACHE_FILE,
    PAYLOAD_CACHE_DIR, SETTINGS_FILE,
};
use ellinify_core::types::Platform;

fn vars(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
    pairs
        .iter()
        .map(|(key, value)| ((*key).to_string(), (*value).to_string()))
        .collect()
}

#[test]
fn linux_defaults_without_xdg() {
    let env = AppEnv::new(
        Platform::Linux,
        Some(PathBuf::from("/home/remi")),
        BTreeMap::new(),
    );
    let paths = AppPaths::from_env(&env).unwrap();
    assert_eq!(
        paths.config_dir,
        PathBuf::from("/home/remi/.config/ellinify")
    );
    assert_eq!(paths.cache_dir, PathBuf::from("/home/remi/.cache/ellinify"));
    assert_eq!(
        paths.log_dir,
        PathBuf::from("/home/remi/.local/state/ellinify/logs")
    );
}

#[test]
fn linux_respects_xdg_and_explicit_overrides() {
    let xdg = AppEnv::new(
        Platform::Linux,
        Some(PathBuf::from("/home/remi")),
        vars(&[
            ("XDG_CONFIG_HOME", "/xdg/config"),
            ("XDG_CACHE_HOME", "/xdg/cache"),
            ("XDG_STATE_HOME", "/xdg/state"),
        ]),
    );
    let paths = AppPaths::from_env(&xdg).unwrap();
    assert_eq!(paths.config_dir, PathBuf::from("/xdg/config/ellinify"));
    assert_eq!(paths.cache_dir, PathBuf::from("/xdg/cache/ellinify"));
    assert_eq!(paths.log_dir, PathBuf::from("/xdg/state/ellinify/logs"));

    let overridden = AppEnv::new(
        Platform::Linux,
        Some(PathBuf::from("/home/remi")),
        vars(&[
            ("XDG_CONFIG_HOME", "/xdg/config"),
            ("ELLINIFY_CONFIG_DIR", "/app/config"),
            ("ELLINIFY_CACHE_DIR", "/app/cache"),
            ("ELLINIFY_LOG_DIR", "/app/logs"),
        ]),
    );
    let paths = AppPaths::from_env(&overridden).unwrap();
    assert_eq!(paths.config_dir, PathBuf::from("/app/config"));
    assert_eq!(paths.cache_dir, PathBuf::from("/app/cache"));
    assert_eq!(paths.log_dir, PathBuf::from("/app/logs"));

    let empty_override = AppEnv::new(
        Platform::Linux,
        Some(PathBuf::from("/home/remi")),
        vars(&[
            ("ELLINIFY_CONFIG_DIR", ""),
            ("ELLINIFY_CACHE_DIR", ""),
            ("ELLINIFY_LOG_DIR", ""),
        ]),
    );
    let paths = AppPaths::from_env(&empty_override).unwrap();
    assert_eq!(
        paths.config_dir,
        PathBuf::from("/home/remi/.config/ellinify")
    );
    assert_eq!(paths.cache_dir, PathBuf::from("/home/remi/.cache/ellinify"));
    assert_eq!(
        paths.log_dir,
        PathBuf::from("/home/remi/.local/state/ellinify/logs")
    );
}

#[test]
fn windows_defaults_use_appdata_and_localappdata() {
    let env = AppEnv::new(
        Platform::Windows,
        Some(PathBuf::from(r"C:\Users\remi")),
        vars(&[
            ("APPDATA", r"C:\Users\remi\AppData\Roaming"),
            ("LOCALAPPDATA", r"C:\Users\remi\AppData\Local"),
        ]),
    );
    let paths = AppPaths::from_env(&env).unwrap();
    assert_eq!(
        paths.config_dir,
        PathBuf::from(r"C:\Users\remi\AppData\Roaming\Ellinify")
    );
    assert_eq!(
        paths.cache_dir,
        PathBuf::from(r"C:\Users\remi\AppData\Local\Ellinify\cache")
    );
    assert_eq!(
        paths.log_dir,
        PathBuf::from(r"C:\Users\remi\AppData\Local\Ellinify\logs")
    );
}

#[test]
fn windows_fallbacks_to_home_and_honors_overrides() {
    let fallback = AppEnv::new(
        Platform::Windows,
        Some(PathBuf::from(r"C:\Users\remi")),
        BTreeMap::new(),
    );
    let paths = AppPaths::from_env(&fallback).unwrap();
    assert_eq!(
        paths.config_dir,
        PathBuf::from(r"C:\Users\remi\AppData\Roaming\Ellinify")
    );
    assert_eq!(
        paths.cache_dir,
        PathBuf::from(r"C:\Users\remi\AppData\Local\Ellinify\cache")
    );
    assert_eq!(
        paths.log_dir,
        PathBuf::from(r"C:\Users\remi\AppData\Local\Ellinify\logs")
    );

    let overridden = AppEnv::new(
        Platform::Windows,
        Some(PathBuf::from(r"C:\Users\remi")),
        vars(&[
            ("ELLINIFY_CONFIG_DIR", r"D:\ellinify\config"),
            ("ELLINIFY_CACHE_DIR", r"D:\ellinify\cache"),
            ("ELLINIFY_LOG_DIR", r"D:\ellinify\logs"),
        ]),
    );
    let paths = AppPaths::from_env(&overridden).unwrap();
    assert_eq!(paths.config_dir, PathBuf::from(r"D:\ellinify\config"));
    assert_eq!(paths.cache_dir, PathBuf::from(r"D:\ellinify\cache"));
    assert_eq!(paths.log_dir, PathBuf::from(r"D:\ellinify\logs"));
}

#[test]
fn missing_home_errors_unless_overridden() {
    let linux = AppEnv::new(Platform::Linux, None, BTreeMap::new());
    let err = AppPaths::from_env(&linux).unwrap_err();
    assert_eq!(err.code(), "IO_ERROR");
    assert!(!err.detail().is_empty());

    let windows = AppEnv::new(Platform::Windows, None, BTreeMap::new());
    let err = AppPaths::from_env(&windows).unwrap_err();
    assert_eq!(err.code(), "IO_ERROR");

    let overridden = AppEnv::new(
        Platform::Linux,
        None,
        vars(&[
            ("ELLINIFY_CONFIG_DIR", "/tmp/cfg"),
            ("ELLINIFY_CACHE_DIR", "/tmp/cache"),
            ("ELLINIFY_LOG_DIR", "/tmp/logs"),
        ]),
    );
    let paths = AppPaths::from_env(&overridden).unwrap();
    assert_eq!(paths.config_dir, PathBuf::from("/tmp/cfg"));
}

#[test]
fn ensure_dirs_creates_all_dirs_and_helpers_resolve() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    let paths = AppPaths {
        config_dir: root.join("a").join("config"),
        cache_dir: root.join("a").join("cache"),
        log_dir: root.join("a").join("logs"),
    };
    assert!(!paths.config_dir.exists());
    paths.ensure_dirs().unwrap();
    assert!(paths.config_dir.is_dir());
    assert!(paths.cache_dir.is_dir());
    assert!(paths.log_dir.is_dir());
    paths.ensure_dirs().unwrap();

    assert_eq!(paths.settings_file(), paths.config_dir.join(SETTINGS_FILE));
    assert_eq!(
        paths.catalog_cache_file(),
        paths.cache_dir.join(CATALOG_CACHE_FILE)
    );
    assert_eq!(paths.catalog_file(), paths.catalog_cache_file());
    assert_eq!(
        paths.payloads_cache_dir(),
        paths.cache_dir.join(PAYLOAD_CACHE_DIR)
    );

    let game = root.join("game");
    fs::create_dir_all(&game).unwrap();
    assert_eq!(backup_dir(&game), game.join("_ellinify_backup"));
    assert_eq!(legacy_backup_dir(&game), game.join("_greek_mod_backup"));
    assert_eq!(overlay_dir(&game), game.join("el_overlay"));
    assert_eq!(
        backup_dir(Path::new("/games/som")),
        PathBuf::from("/games/som/_ellinify_backup")
    );
}
