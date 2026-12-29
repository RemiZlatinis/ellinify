use std::fs;
use std::path::PathBuf;

use ellinify_core::paths::AppPaths;
use ellinify_core::settings::{load_settings, save_settings, SettingsLoad};
use ellinify_core::types::Settings;
use serde_json::Value;

fn temp_paths(temp: &tempfile::TempDir) -> AppPaths {
    AppPaths {
        config_dir: temp.path().join("config"),
        cache_dir: temp.path().join("cache"),
        log_dir: temp.path().join("logs"),
    }
}

fn settings_entries(config_dir: &std::path::Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(config_dir)
        .map(|entries| {
            entries
                .filter_map(Result::ok)
                .map(|entry| entry.file_name().to_string_lossy().into_owned())
                .collect()
        })
        .unwrap_or_default();
    names.sort();
    names
}

fn corrupt_files(config_dir: &std::path::Path) -> Vec<PathBuf> {
    settings_entries(config_dir)
        .into_iter()
        .filter(|name| name.starts_with("settings.json.corrupt-"))
        .map(|name| config_dir.join(name))
        .collect()
}

#[test]
fn missing_settings_file_returns_defaults_without_warning() {
    let temp = tempfile::tempdir().unwrap();
    let paths = temp_paths(&temp);
    let loaded = load_settings(&paths);
    assert_eq!(loaded.settings, Settings::default());
    assert_eq!(loaded.settings.schema_version, 1);
    assert!(loaded.settings.manual_game_dirs.is_empty());
    assert!(loaded.settings.catalog_url_override.is_none());
    assert!(loaded.warning.is_none());
}

#[test]
fn settings_round_trip_uses_schema_field_names_and_leaves_no_temp_files() {
    let temp = tempfile::tempdir().unwrap();
    let paths = temp_paths(&temp);
    let mut settings = Settings::default();
    settings.set_manual_game_dir("shadow-of-mordor-goty", r"D:\Games\SoM GOTY");
    settings.set_manual_game_dir("shadow-of-war", "/games/SoW");
    settings.catalog_url_override = Some("https://example.invalid/catalog.json".to_string());

    save_settings(&paths, &settings).unwrap();

    let raw = fs::read_to_string(paths.settings_file()).unwrap();
    let json: Value = serde_json::from_str(&raw).unwrap();
    assert_eq!(json["schema_version"], 1);
    assert_eq!(
        json["manual_game_dirs"]["shadow-of-war"],
        Value::String("/games/SoW".to_string())
    );
    assert_eq!(
        json["catalog_url_override"],
        Value::String("https://example.invalid/catalog.json".to_string())
    );
    assert_eq!(settings_entries(&paths.config_dir), vec!["settings.json"]);

    let loaded = load_settings(&paths);
    assert!(loaded.warning.is_none());
    assert_eq!(loaded.settings, settings);
}

#[test]
fn save_creates_config_dir_and_replaces_existing_file() {
    let temp = tempfile::tempdir().unwrap();
    let paths = temp_paths(&temp);
    assert!(!paths.config_dir.exists());

    let first = Settings::default();
    save_settings(&paths, &first).unwrap();
    let second = Settings {
        catalog_url_override: Some("http://127.0.0.1:8787/catalog.json".to_string()),
        ..Settings::default()
    };
    save_settings(&paths, &second).unwrap();

    let loaded = load_settings(&paths);
    assert_eq!(loaded.settings, second);
    assert_eq!(settings_entries(&paths.config_dir), vec!["settings.json"]);
}

#[test]
fn invalid_json_is_renamed_to_corrupt_and_returns_defaults_with_warning() {
    let temp = tempfile::tempdir().unwrap();
    let paths = temp_paths(&temp);
    fs::create_dir_all(&paths.config_dir).unwrap();
    let original = "{ this is not json";
    fs::write(paths.settings_file(), original).unwrap();

    let loaded = load_settings(&paths);
    assert_eq!(loaded.settings, Settings::default());
    let warning = loaded.warning.expect("warning present");
    assert!(warning.contains("invalid"));

    assert!(!paths.settings_file().exists());
    let corrupt = corrupt_files(&paths.config_dir);
    assert_eq!(corrupt.len(), 1);
    let name = corrupt[0]
        .file_name()
        .unwrap()
        .to_string_lossy()
        .into_owned();
    assert!(name.starts_with("settings.json.corrupt-"));
    assert!(name.len() > "settings.json.corrupt-".len());
    assert_eq!(fs::read_to_string(&corrupt[0]).unwrap(), original);
    assert_eq!(settings_entries(&paths.config_dir).len(), 1);
}

#[test]
fn wrong_version_and_invalid_shape_are_quarantined() {
    let cases = [
        r#"{"schema_version": 2, "manual_game_dirs": {}}"#,
        r#"{"schema_version": 1, "manual_game_dirs": []}"#,
        r#"{"schema_version": 1, "manual_game_dirs": {}, "unknown_field": true}"#,
        r#"{"manual_game_dirs": {}}"#,
        r#"{"schema_version": 1, "manual_game_dirs": {"Bad Id": "/games/x"}}"#,
        r#"{"schema_version": 1, "manual_game_dirs": {"shadow-of-war": ""}}"#,
        r#"{"schema_version": 1, "manual_game_dirs": {}, "catalog_url_override": ""}"#,
    ];
    for case in cases {
        let temp = tempfile::tempdir().unwrap();
        let paths = temp_paths(&temp);
        fs::create_dir_all(&paths.config_dir).unwrap();
        fs::write(paths.settings_file(), case).unwrap();

        let SettingsLoad { settings, warning } = load_settings(&paths);
        assert_eq!(settings, Settings::default(), "case: {case}");
        assert!(warning.is_some(), "case: {case}");
        assert!(!paths.settings_file().exists(), "case: {case}");
        assert_eq!(corrupt_files(&paths.config_dir).len(), 1, "case: {case}");
    }
}

#[test]
fn repeated_corrupt_loads_do_not_overwrite_earlier_quarantine_files() {
    let temp = tempfile::tempdir().unwrap();
    let paths = temp_paths(&temp);
    fs::create_dir_all(&paths.config_dir).unwrap();

    fs::write(paths.settings_file(), "first corrupt").unwrap();
    assert_eq!(load_settings(&paths).settings, Settings::default());
    fs::write(paths.settings_file(), "second corrupt").unwrap();
    assert_eq!(load_settings(&paths).settings, Settings::default());

    let corrupt = corrupt_files(&paths.config_dir);
    assert_eq!(corrupt.len(), 2);
    let mut contents: Vec<String> = corrupt
        .iter()
        .map(|path| fs::read_to_string(path).unwrap())
        .collect();
    contents.sort();
    assert_eq!(contents, vec!["first corrupt", "second corrupt"]);
}

#[test]
fn manual_dir_methods_set_get_and_clear() {
    let mut settings = Settings::default();
    assert_eq!(settings.manual_game_dir("shadow-of-war"), None);

    settings.set_manual_game_dir("shadow-of-war", "/games/SoW");
    assert_eq!(
        settings.manual_game_dir("shadow-of-war"),
        Some("/games/SoW")
    );
    settings.set_manual_game_dir("shadow-of-mordor-goty", "/games/SoM");
    assert_eq!(settings.manual_game_dirs.len(), 2);

    assert!(settings.clear_manual_game_dir("shadow-of-war"));
    assert!(!settings.clear_manual_game_dir("shadow-of-war"));
    assert_eq!(settings.manual_game_dir("shadow-of-war"), None);
    assert_eq!(
        settings.manual_game_dir("shadow-of-mordor-goty"),
        Some("/games/SoM")
    );

    let temp = tempfile::tempdir().unwrap();
    let paths = temp_paths(&temp);
    save_settings(&paths, &settings).unwrap();
    let loaded = load_settings(&paths);
    assert_eq!(loaded.settings, settings);
}

#[test]
fn save_rejects_unsupported_schema_and_empty_values() {
    let temp = tempfile::tempdir().unwrap();
    let paths = temp_paths(&temp);

    let wrong_version = Settings {
        schema_version: 2,
        ..Settings::default()
    };
    let err = save_settings(&paths, &wrong_version).unwrap_err();
    assert_eq!(err.code(), "IO_ERROR");
    assert!(!paths.settings_file().exists());

    let mut empty_path = Settings::default();
    empty_path.set_manual_game_dir("shadow-of-war", "");
    let err = save_settings(&paths, &empty_path).unwrap_err();
    assert_eq!(err.code(), "IO_ERROR");
    assert!(!paths.settings_file().exists());

    let mut bad_id = Settings::default();
    bad_id.set_manual_game_dir("Not A Game Id", "/games/x");
    let err = save_settings(&paths, &bad_id).unwrap_err();
    assert_eq!(err.code(), "IO_ERROR");
    assert!(!paths.settings_file().exists());
}
