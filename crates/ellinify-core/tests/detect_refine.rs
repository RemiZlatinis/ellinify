use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use ellinify_core::catalog::{parse_source_mod, Catalog, CatalogOrigin};
use ellinify_core::detect::{
    detect_manual, detect_steam, discover_steam_roots, parse_appmanifest_installdir,
    parse_library_folders_vdf, parse_vdf, validate_game_dir, DetectEnv, DetectSource, RegistryHive,
    RegistryReader, VdfValue, STEAM_REG_KEY_CURRENT_USER, STEAM_REG_KEY_LOCAL_MACHINE,
    STEAM_REG_VALUE_INSTALLPATH, STEAM_REG_VALUE_STEAMPATH,
};
use ellinify_core::fsutil::sha256_bytes;
use ellinify_core::hashcache::HashCache;
use ellinify_core::paths::AppPaths;
use ellinify_core::settings::{
    load_settings, read_catalog_cache, read_catalog_cache_for_url, save_settings,
    write_catalog_cache, CatalogCacheMeta,
};
use ellinify_core::testkit::{
    built_catalog, built_game_from_source, built_mod_from_source, fixture_payload_files_som,
    make_som_game, make_sow_game, payload_files_from, som_source_game, som_source_mod,
    sow_source_game,
};
use ellinify_core::types::{GameStore, PayloadSpec, Platform, Settings, StoreKind};
use serde_json::{json, Value};

fn write_text(path: &Path, text: &str) {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).unwrap();
    }
    fs::write(path, text).unwrap();
}

fn temp_paths(temp: &tempfile::TempDir) -> AppPaths {
    AppPaths {
        config_dir: temp.path().join("config"),
        cache_dir: temp.path().join("cache"),
        log_dir: temp.path().join("logs"),
    }
}

fn linux_env(roots: Vec<PathBuf>) -> DetectEnv {
    DetectEnv {
        home: None,
        xdg_data_home: None,
        steam_roots: roots,
        platform: Platform::Linux,
        registry: None,
    }
}

fn valid_catalog_value(payload_url: &str) -> Value {
    let files = fixture_payload_files_som();
    let spec = PayloadSpec {
        url: payload_url.to_string(),
        sha256: "1".repeat(64),
        size: 1234,
        files: payload_files_from(&files),
    };
    let built_mod = built_mod_from_source(&som_source_mod(), spec);
    let game = built_game_from_source(&som_source_game(), vec![built_mod]);
    serde_json::to_value(built_catalog("https://ellinify.example", vec![game])).unwrap()
}

fn catalog_error_code(value: &Value, origin: CatalogOrigin) -> String {
    match Catalog::from_json_str(&value.to_string(), origin) {
        Ok(_) => panic!("expected catalog error for {value}"),
        Err(error) => error.code().to_string(),
    }
}

fn meta(url: &str) -> CatalogCacheMeta {
    CatalogCacheMeta {
        fetched_at: "2026-12-29T00:00:00Z".to_string(),
        url: url.to_string(),
    }
}

fn modified_ns(path: &Path) -> i64 {
    use std::time::UNIX_EPOCH;
    let modified = fs::metadata(path).unwrap().modified().unwrap();
    modified
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos()
        .try_into()
        .unwrap()
}

struct FakeRegistry {
    entries: HashMap<(RegistryHive, String, String), String>,
}

impl FakeRegistry {
    fn new() -> Self {
        Self {
            entries: HashMap::new(),
        }
    }

    fn insert(&mut self, hive: RegistryHive, key: &str, value: &str, raw: String) {
        self.entries
            .insert((hive, key.to_string(), value.to_string()), raw);
    }
}

impl RegistryReader for FakeRegistry {
    fn read_string(&self, hive: RegistryHive, key: &str, value: &str) -> Option<String> {
        self.entries
            .get(&(hive, key.to_string(), value.to_string()))
            .cloned()
    }
}

// --- VDF / manifest parsing ------------------------------------------------

#[test]
fn vdf_parser_handles_bom_crlf_comments_escapes_and_error_lines() {
    let input = concat!(
        "\u{feff}// header comment\r\n",
        "\"root\"\r\n",
        "{\r\n",
        "  \"//not-a-comment\" \"value\"\r\n",
        "  \"slash\" \"a\\\\b\"\r\n",
        "  \"quote\" \"say \\\"hi\\\"\"\r\n",
        "  \"newline\" \"a\\nb\"\r\n",
        "  \"tab\" \"a\\tb\"\r\n",
        "  \"other\" \"a\\qb\" // trailing comment without newline\r\n",
        "}"
    );
    let root = parse_vdf(input).unwrap();
    let obj = root.get_object("ROOT").unwrap();
    assert_eq!(obj.get_str("//not-a-comment"), Some("value"));
    assert_eq!(obj.get_str("slash"), Some(r"a\b"));
    assert_eq!(obj.get_str("quote"), Some(r#"say "hi""#));
    assert_eq!(obj.get_str("newline"), Some("a\nb"));
    assert_eq!(obj.get_str("tab"), Some("a\tb"));
    assert_eq!(obj.get_str("other"), Some(r"a\qb"));

    // Bare tokens, empty input and comments-only input are accepted.
    let bare = parse_vdf("root { child value }").unwrap();
    assert_eq!(
        bare.get_object("root").unwrap().get("child"),
        Some(&VdfValue::String("value".to_string()))
    );
    assert!(parse_vdf("").unwrap().entries.is_empty());
    assert!(parse_vdf("// only comment").unwrap().entries.is_empty());

    // Errors report the line where the broken token started.
    let unterminated = parse_vdf("\"a\" \"b\"\n\"broken").unwrap_err();
    assert_eq!(unterminated.line, 2);
    assert!(unterminated.message.contains("unterminated"));
    assert!(parse_vdf("\"a\" \"b\"\n\"key\"").is_err());
    assert!(parse_vdf("\"a\" { \"b\" }").is_err());
    assert!(parse_vdf("\"a\" { \"b\" \"c\"").is_err());
    assert!(parse_vdf("}").is_err());
    assert!(parse_vdf("\"a\" \"trailing\\").is_err());
}

#[test]
fn vdf_parser_rejects_deep_nesting_without_stack_overflow() {
    let mut input = String::new();
    for index in 0..200 {
        input.push_str(&format!("\"level{index}\" {{ "));
    }
    input.push_str("\"leaf\" \"1\"");
    for _ in 0..200 {
        input.push_str(" }");
    }
    let error = parse_vdf(&input).unwrap_err();
    assert!(
        error.message.contains("deep"),
        "unexpected error: {}",
        error.message
    );

    let mut shallow = String::new();
    for index in 0..10 {
        shallow.push_str(&format!("\"level{index}\" {{ "));
    }
    shallow.push_str("\"leaf\" \"1\"");
    for _ in 0..10 {
        shallow.push_str(" }");
    }
    assert!(parse_vdf(&shallow).is_ok());
}

#[test]
fn library_folders_parser_handles_modern_and_legacy_edge_cases() {
    let input = r#"
        "LibraryFolders"
        {
            "TimeNextStatsReport" "1700000000"
            "0"
            {
                "PATH" "  /games/one  "
                "label" ""
            }
            "1"
            {
                "path" "   "
            }
            "2" " /games/two "
            "3" ""
            "4"
            {
                "notpath" "/should/ignore"
            }
            "bad-key" " /should/ignore "
        }
    "#;
    let paths = parse_library_folders_vdf(input).unwrap();
    assert_eq!(
        paths,
        vec![PathBuf::from("/games/one"), PathBuf::from("/games/two"),]
    );
    assert!(parse_library_folders_vdf("").unwrap().is_empty());
    assert!(parse_library_folders_vdf("\"other\" { \"path\" \"/x\" }")
        .unwrap()
        .is_empty());
}

#[test]
fn appmanifest_parser_trims_and_ignores_empty_or_non_string_installdir() {
    let trimmed = r#"
        // comment
        "appstate"
        {
            "INSTALLDIR" "  Shadow of War  "
        }
    "#;
    assert_eq!(
        parse_appmanifest_installdir(trimmed).unwrap(),
        Some("Shadow of War".to_string())
    );

    assert_eq!(
        parse_appmanifest_installdir("\"AppState\" { \"installdir\" \"   \" }").unwrap(),
        None
    );
    assert_eq!(
        parse_appmanifest_installdir("\"AppState\" { \"installdir\" { } }").unwrap(),
        None
    );
    assert_eq!(
        parse_appmanifest_installdir("\"AppState\" { \"appid\" \"1\" }").unwrap(),
        None
    );
    assert_eq!(
        parse_appmanifest_installdir("\"Other\" { \"installdir\" \"Game\" }").unwrap(),
        None
    );
    assert!(parse_appmanifest_installdir("\"AppState\" { \"installdir\"").is_err());
}

// --- detection / manual path validation ----------------------------------

#[test]
fn manual_path_validation_covers_empty_files_missing_markers_and_wrong_game() {
    let temp = tempfile::tempdir().unwrap();
    let som_game = som_source_game();
    let sow_game = sow_source_game();

    let valid_som = make_som_game(temp.path().join("valid-som"));
    let candidate = detect_manual(&som_game, &valid_som);
    assert_eq!(candidate.source, DetectSource::Manual);
    assert!(candidate.valid, "{:?}", candidate.problems);
    assert!(candidate.problems.is_empty());

    // Trailing separator and dot segments still resolve to the same directory.
    let with_trailing = PathBuf::from(format!("{}/", valid_som.display()));
    assert!(detect_manual(&som_game, &with_trailing).valid);
    assert!(detect_manual(&som_game, &valid_som.join(".")).valid);

    let empty = detect_manual(&som_game, Path::new(""));
    assert!(!empty.valid);
    assert_eq!(empty.problems, vec!["Ο φάκελος δεν υπάρχει."]);

    let missing = detect_manual(&som_game, &temp.path().join("does-not-exist"));
    assert!(!missing.valid);
    assert_eq!(missing.problems, vec!["Ο φάκελος δεν υπάρχει."]);

    let file = temp.path().join("not-a-folder");
    fs::write(&file, b"file").unwrap();
    let file_candidate = detect_manual(&som_game, &file);
    assert!(!file_candidate.valid);
    assert_eq!(
        file_candidate.problems,
        vec!["Η διαδρομή δεν είναι φάκελος."]
    );

    let empty_dir = temp.path().join("empty-dir");
    fs::create_dir_all(&empty_dir).unwrap();
    let empty_dir_candidate = detect_manual(&som_game, &empty_dir);
    assert!(!empty_dir_candidate.valid);
    assert_eq!(
        empty_dir_candidate.problems,
        vec!["Δεν βρέθηκαν αρχεία του παιχνιδιού στον φάκελο."]
    );

    // A marker path that is a directory (not a file) does not validate.
    let directory_marker = temp.path().join("directory-marker");
    fs::create_dir_all(directory_marker.join("x64/default.archcfg")).unwrap();
    assert!(!validate_game_dir(&som_game, &directory_marker).ok);

    let valid_sow = make_sow_game(temp.path().join("valid-sow"));
    assert!(detect_manual(&sow_game, &valid_sow).valid);

    // Marker sets are game-specific: SoW-only markers do not validate SoM.
    let wrong_game = temp.path().join("wrong-game");
    fs::create_dir_all(wrong_game.join("x64")).unwrap();
    fs::write(wrong_game.join("x64/ShadowOfWar.exe"), b"exe").unwrap();
    fs::write(wrong_game.join("Game.arch06"), b"arch06").unwrap();
    assert!(!detect_manual(&som_game, &wrong_game).valid);
}

#[test]
fn validation_rejects_colon_segments_in_loose_globs() {
    let temp = tempfile::tempdir().unwrap();
    let game_dir = temp.path().join("game");
    let drive_dir = game_dir.join("C:");
    fs::create_dir_all(&drive_dir).unwrap();
    fs::write(drive_dir.join("global.arch05"), b"arch05").unwrap();

    let mut game = som_source_game();
    game.validation.strong_markers = vec!["missing.exe".to_string()];
    game.validation.loose_globs = vec!["C:/*.arch05".to_string()];
    let result = validate_game_dir(&game, &game_dir);
    assert!(!result.ok, "drive-prefixed glob segment must not match");

    game.validation.loose_globs = vec!["./*.arch05".to_string()];
    assert!(!validate_game_dir(&game, &game_dir).ok);

    game.validation.loose_globs = vec!["nested/*.arch05".to_string()];
    let nested = game_dir.join("nested");
    fs::create_dir_all(&nested).unwrap();
    fs::write(nested.join("global.arch05"), b"arch05").unwrap();
    let matched = validate_game_dir(&game, &game_dir);
    assert!(matched.ok, "{:?}", matched.problems);
}

#[test]
fn steam_manifest_traversal_falls_back_to_safe_hints() {
    let temp = tempfile::tempdir().unwrap();
    let steam_root = temp.path().join("steam");
    let common = steam_root.join("steamapps/common");
    let hint_dir = make_som_game(common.join("ShadowOfMordor"));
    // A valid-looking folder outside `common` must never be detected via traversal.
    let outside = make_som_game(steam_root.join("steamapps/outside"));

    write_text(
        &steam_root.join("steamapps/appmanifest_241930.acf"),
        r#""AppState" { "appid" "241930" "installdir" "../outside" }"#,
    );
    let env = linux_env(vec![steam_root.clone()]);
    let detections = detect_steam(&som_source_game(), &env);
    assert_eq!(detections.len(), 1, "{detections:?}");
    assert!(detections[0].valid);
    assert_eq!(
        fs::canonicalize(&detections[0].path).unwrap(),
        fs::canonicalize(&hint_dir).unwrap()
    );
    assert_ne!(
        fs::canonicalize(&detections[0].path).unwrap(),
        fs::canonicalize(&outside).unwrap()
    );

    // Absolute manifest paths are also ignored in favor of hints.
    write_text(
        &steam_root.join("steamapps/appmanifest_241930.acf"),
        &format!(
            "\"AppState\" {{ \"installdir\" \"{}\" }}",
            outside.display()
        ),
    );
    let absolute = detect_steam(&som_source_game(), &env);
    assert_eq!(absolute.len(), 1);
    assert_eq!(
        fs::canonicalize(&absolute[0].path).unwrap(),
        fs::canonicalize(&hint_dir).unwrap()
    );
}

#[test]
fn steam_detection_ignores_non_steam_stores_and_registry_paths_are_trimmed() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("registry-steam");
    let game_dir = make_sow_game(root.join("steamapps/common/ShadowOfWar"));

    let mut registry = FakeRegistry::new();
    registry.insert(
        RegistryHive::CurrentUser,
        STEAM_REG_KEY_CURRENT_USER,
        STEAM_REG_VALUE_STEAMPATH,
        format!("  \"{}\"  ", root.display()),
    );
    registry.insert(
        RegistryHive::LocalMachine,
        STEAM_REG_KEY_LOCAL_MACHINE,
        STEAM_REG_VALUE_INSTALLPATH,
        "   ".to_string(),
    );
    let env = DetectEnv {
        home: None,
        xdg_data_home: None,
        steam_roots: Vec::new(),
        platform: Platform::Windows,
        registry: Some(Arc::new(registry)),
    };
    let roots = discover_steam_roots(&env);
    assert!(
        roots
            .iter()
            .any(|path| path == &fs::canonicalize(&root).unwrap()),
        "quoted registry path should resolve: {roots:?}"
    );

    let mut gog_only = sow_source_game();
    gog_only.stores = vec![GameStore {
        store: StoreKind::Gog,
        app_id: None,
        steam_dir_hints: vec!["ShadowOfWar".to_string()],
    }];
    assert!(detect_steam(&gog_only, &env).is_empty());

    let detections = detect_steam(&sow_source_game(), &env);
    assert_eq!(detections.len(), 1);
    assert_eq!(
        fs::canonicalize(&detections[0].path).unwrap(),
        fs::canonicalize(&game_dir).unwrap()
    );
}

// --- settings load/save, quarantine, catalog cache -----------------------

#[test]
fn settings_reject_blank_and_nul_paths_on_save_and_load() {
    let invalid_paths = ["", "   ", "bad\0path"];
    for path in invalid_paths {
        let temp = tempfile::tempdir().unwrap();
        let paths = temp_paths(&temp);
        let mut settings = Settings::default();
        settings.set_manual_game_dir("shadow-of-mordor-goty", path);
        let error = save_settings(&paths, &settings).unwrap_err();
        assert_eq!(error.code(), "IO_ERROR", "path={path:?}");
        assert!(!paths.settings_file().exists());

        fs::create_dir_all(&paths.config_dir).unwrap();
        let quoted = serde_json::to_string(path).unwrap();
        fs::write(
            paths.settings_file(),
            format!(
                r#"{{"schema_version":1,"manual_game_dirs":{{"shadow-of-mordor-goty":{quoted}}}}}"#
            ),
        )
        .unwrap();
        let loaded = load_settings(&paths);
        assert_eq!(loaded.settings, Settings::default(), "path={path:?}");
        assert!(loaded.warning.is_some(), "path={path:?}");
        assert!(!paths.settings_file().exists());
    }

    for url in ["", "   "] {
        let temp = tempfile::tempdir().unwrap();
        let paths = temp_paths(&temp);
        let settings = Settings {
            catalog_url_override: Some(url.to_string()),
            ..Settings::default()
        };
        let error = save_settings(&paths, &settings).unwrap_err();
        assert_eq!(error.code(), "IO_ERROR", "url={url:?}");
        assert!(!paths.settings_file().exists());
    }
}

#[test]
fn settings_recover_after_quarantine_and_accept_null_override() {
    let temp = tempfile::tempdir().unwrap();
    let paths = temp_paths(&temp);
    let mut settings = Settings::default();
    settings.set_manual_game_dir("shadow-of-mordor-goty", "/games/som");
    settings.catalog_url_override = None;
    save_settings(&paths, &settings).unwrap();

    let raw: Value =
        serde_json::from_str(&fs::read_to_string(paths.settings_file()).unwrap()).unwrap();
    assert!(raw.get("catalog_url_override").is_none());

    let loaded = load_settings(&paths);
    assert!(loaded.warning.is_none());
    assert_eq!(loaded.settings, settings);

    // Corrupt the file after valid state, then recover with a new save.
    fs::write(paths.settings_file(), b"{broken").unwrap();
    let recovered = load_settings(&paths);
    assert_eq!(recovered.settings, Settings::default());
    assert!(recovered
        .warning
        .as_deref()
        .is_some_and(|w| w.contains("invalid")));
    assert!(!paths.settings_file().exists());
    let quarantined: Vec<PathBuf> = fs::read_dir(&paths.config_dir)
        .unwrap()
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| {
            path.file_name()
                .is_some_and(|name| name.to_string_lossy().starts_with("settings.json.corrupt-"))
        })
        .collect();
    assert_eq!(quarantined.len(), 1);
    assert_eq!(fs::read(&quarantined[0]).unwrap(), b"{broken");

    let replacement = Settings {
        catalog_url_override: Some("https://ellinify.example/catalog.json".to_string()),
        ..Settings::default()
    };
    save_settings(&paths, &replacement).unwrap();
    let loaded = load_settings(&paths);
    assert!(loaded.warning.is_none());
    assert_eq!(loaded.settings, replacement);
    assert!(quarantined[0].is_file());
}

#[test]
fn settings_unreadable_path_returns_defaults_without_deleting_it() {
    let temp = tempfile::tempdir().unwrap();
    let paths = temp_paths(&temp);
    fs::create_dir_all(paths.settings_file()).unwrap();
    let loaded = load_settings(&paths);
    assert_eq!(loaded.settings, Settings::default());
    assert!(loaded
        .warning
        .as_deref()
        .is_some_and(|w| w.contains("could not read")));
    assert!(paths.settings_file().is_dir());
}

#[test]
fn catalog_cache_meta_validates_urls_on_write_and_read() {
    let catalog_json = r#"{"schema_version":1,"games":[]}"#;
    let invalid_urls = [
        "",
        "   ",
        " https://ellinify.example/catalog.json",
        "https://ellinify.example/catalog.json ",
        "not-a-url",
        "ftp://ellinify.example/catalog.json",
        "file:///tmp/catalog.json",
        "https://",
        "http://ellinify.example/catalog.json",
        "https://user:pass@ellinify.example/catalog.json",
    ];
    for url in invalid_urls {
        let temp = tempfile::tempdir().unwrap();
        let paths = temp_paths(&temp);
        let error = write_catalog_cache(&paths, &meta(url), catalog_json).unwrap_err();
        assert_eq!(error.code(), "IO_ERROR", "url={url:?}");
        assert!(
            !paths.catalog_cache_file().exists(),
            "invalid cache must not be written: {url:?}"
        );
    }

    for url in [
        "https://ellinify.example/catalog.json",
        "http://127.0.0.1:8787/catalog.json",
        "http://localhost:8787/catalog.json",
    ] {
        let temp = tempfile::tempdir().unwrap();
        let paths = temp_paths(&temp);
        write_catalog_cache(&paths, &meta(url), catalog_json).unwrap();
        assert_eq!(read_catalog_cache_for_url(&paths, url).unwrap().0.url, url);
    }

    // A hand-written cache with an invalid URL is ignored but left on disk.
    let temp = tempfile::tempdir().unwrap();
    let paths = temp_paths(&temp);
    fs::create_dir_all(&paths.cache_dir).unwrap();
    let crafted = json!({
        "fetched_at": "2026-12-29T00:00:00Z",
        "url": "ftp://ellinify.example/catalog.json",
        "catalog": { "schema_version": 1 }
    });
    fs::write(paths.catalog_cache_file(), crafted.to_string()).unwrap();
    assert!(read_catalog_cache(&paths).is_none());
    assert!(paths.catalog_cache_file().exists());

    // Corrupt cache does not block valid settings from loading.
    let mut settings = Settings::default();
    settings.set_manual_game_dir("shadow-of-war", "/games/sow");
    save_settings(&paths, &settings).unwrap();
    let loaded = load_settings(&paths);
    assert!(loaded.warning.is_none());
    assert_eq!(loaded.settings, settings);
}

// --- catalog URL and version validation ----------------------------------

#[test]
fn catalog_validates_site_and_payload_urls() {
    let base = valid_catalog_value("https://example.com/payload.zip");
    assert!(Catalog::from_json_str_remote(&base.to_string()).is_ok());

    let bad_site_urls = [
        " https://ellinify.example",
        "https://ellinify.example ",
        "not-a-url",
        "ftp://ellinify.example",
        "https://",
        "//ellinify.example",
    ];
    for site_url in bad_site_urls {
        let mut value = base.clone();
        value["site_url"] = json!(site_url);
        assert_eq!(
            catalog_error_code(&value, CatalogOrigin::Remote),
            "CATALOG_INVALID",
            "site_url={site_url:?}"
        );
    }
    let mut http_site = base.clone();
    http_site["site_url"] = json!("http://127.0.0.1:8787");
    assert!(Catalog::from_json_str_remote(&http_site.to_string()).is_ok());

    let bad_remote_payload_urls = [
        " https://example.com/payload.zip",
        "https://example.com/payload.zip ",
        "ftp://example.com/payload.zip",
        "file:///tmp/payload.zip",
        "https://",
        "javascript:alert(1)",
    ];
    for url in bad_remote_payload_urls {
        let mut value = base.clone();
        value["games"][0]["mods"][0]["payload"]["url"] = json!(url);
        assert_eq!(
            catalog_error_code(&value, CatalogOrigin::Remote),
            "CATALOG_INVALID",
            "remote url={url:?}"
        );
    }

    for url in [
        "file:///tmp/payload.zip",
        "file://localhost/tmp/payload.zip",
    ] {
        let mut value = base.clone();
        value["games"][0]["mods"][0]["payload"]["url"] = json!(url);
        assert!(
            Catalog::from_json_str(&value.to_string(), CatalogOrigin::LocalFile).is_ok(),
            "local url={url:?}"
        );
    }
    for url in [
        "file://remote-host/share/payload.zip",
        "file://localhost",
        "file:///",
        "file:///tmp/payload.zip ",
    ] {
        let mut value = base.clone();
        value["games"][0]["mods"][0]["payload"]["url"] = json!(url);
        assert_eq!(
            catalog_error_code(&value, CatalogOrigin::LocalFile),
            "CATALOG_INVALID",
            "local url={url:?}"
        );
    }

    let mut http_payload = base.clone();
    http_payload["games"][0]["mods"][0]["payload"]["url"] = json!("http://example.com/payload.zip");
    assert!(Catalog::from_json_str_remote(&http_payload.to_string()).is_ok());
}

#[test]
fn catalog_version_validation_distinguishes_unsupported_and_invalid() {
    let base = valid_catalog_value("https://example.com/payload.zip");
    for version in [json!(0), json!(-1), json!(2)] {
        let mut value = base.clone();
        value["schema_version"] = version;
        assert_eq!(
            catalog_error_code(&value, CatalogOrigin::Remote),
            "CATALOG_UNSUPPORTED_VERSION"
        );
    }
    for version in [json!("1"), json!(1.5), json!(null)] {
        let mut value = base.clone();
        value["schema_version"] = version;
        assert_eq!(
            catalog_error_code(&value, CatalogOrigin::Remote),
            "CATALOG_INVALID"
        );
    }
    let mut missing = base.clone();
    missing.as_object_mut().unwrap().remove("schema_version");
    assert_eq!(
        catalog_error_code(&missing, CatalogOrigin::Remote),
        "CATALOG_INVALID"
    );

    for version in [json!(0), json!(2), json!("1")] {
        let mut game = base.clone();
        game["games"][0]["schema_version"] = version.clone();
        assert_eq!(
            catalog_error_code(&game, CatalogOrigin::Remote),
            "CATALOG_INVALID"
        );
        let mut mod_version = base.clone();
        mod_version["games"][0]["mods"][0]["schema_version"] = version;
        assert_eq!(
            catalog_error_code(&mod_version, CatalogOrigin::Remote),
            "CATALOG_INVALID"
        );
    }

    for version in [
        "0.1.0",
        "0.1.3",
        "0.1.4",
        "0.1.6",
        "0.1.7",
        "0.1.7-alpha.1",
        "0.0.1",
    ] {
        let mut value = base.clone();
        value["app_min_version"] = json!(version);
        assert!(
            Catalog::from_json_str_remote(&value.to_string()).is_ok(),
            "accepted version={version}"
        );
    }
    for version in ["0.1.8", "0.2.0", "1.0.0-alpha.1", "2.0.0"] {
        let mut value = base.clone();
        value["app_min_version"] = json!(version);
        assert_eq!(
            catalog_error_code(&value, CatalogOrigin::Remote),
            "CATALOG_UNSUPPORTED_VERSION",
            "unsupported version={version}"
        );
    }
    for version in [
        "not-semver",
        "1.0",
        "",
        "999999999999999999999999999999.0.0",
    ] {
        let mut value = base.clone();
        value["app_min_version"] = json!(version);
        assert_eq!(
            catalog_error_code(&value, CatalogOrigin::Remote),
            "CATALOG_INVALID",
            "invalid version={version}"
        );
    }

    let mut bad_time = base.clone();
    bad_time["generated_at"] = json!("2026-12-29");
    assert_eq!(
        catalog_error_code(&bad_time, CatalogOrigin::Remote),
        "CATALOG_INVALID"
    );
    let mut offset_time = base.clone();
    offset_time["generated_at"] = json!("2026-12-29T03:00:00+03:00");
    assert!(Catalog::from_json_str_remote(&offset_time.to_string()).is_ok());
}

#[test]
fn source_mod_validates_payload_url_whitespace_and_archive_names() {
    let base = serde_json::to_value(som_source_mod()).unwrap();
    assert!(parse_source_mod(&base.to_string()).is_ok());

    for url in [
        " https://example.com/payload.zip",
        "https://example.com/payload.zip ",
        "https://",
        "file:///tmp/payload.zip",
        "ftp://example.com/payload.zip",
    ] {
        let mut value = base.clone();
        value["payload"]["url"] = json!(url);
        let error = parse_source_mod(&value.to_string()).unwrap_err();
        assert_eq!(error.code(), "CATALOG_INVALID", "url={url:?}");
    }
    let mut valid_url = base.clone();
    valid_url["payload"]["url"] = json!("https://example.com/payload.zip");
    assert!(parse_source_mod(&valid_url.to_string()).is_ok());

    for archive in ["shadow-of-mordor-greek-0.2.0.zip", "a.zip", "Mod_1.0.zip"] {
        let mut value = base.clone();
        value["payload"]["archive"] = json!(archive);
        assert!(
            parse_source_mod(&value.to_string()).is_ok(),
            "archive={archive}"
        );
    }
    for archive in [
        "",
        ".zip",
        "..zip",
        "-bad.zip",
        "bad name.zip",
        "bad/path.zip",
        "bad.zip.tmp",
    ] {
        let mut value = base.clone();
        value["payload"]["archive"] = json!(archive);
        let error = parse_source_mod(&value.to_string()).unwrap_err();
        assert_eq!(error.code(), "CATALOG_INVALID", "archive={archive:?}");
    }
}

// --- hash cache ----------------------------------------------------------

#[test]
fn hashcache_invalidates_on_size_and_mtime_changes_and_survives_reload() {
    let temp = tempfile::tempdir().unwrap();
    let file = temp.path().join("archive.bin");
    fs::write(&file, b"first version").unwrap();
    let cache_path = temp.path().join("nested/hash-cache.json");

    let mut cache = HashCache::load(&cache_path);
    let first_hash = cache.hash_file(&file).unwrap();
    assert_eq!(first_hash, sha256_bytes(b"first version"));
    cache.save_if_dirty();
    assert!(cache_path.is_file());

    // Reload reuses the persisted digest.
    let mut cache = HashCache::load(&cache_path);
    assert_eq!(cache.hash_file(&file).unwrap(), first_hash);

    // Size change invalidates the entry and replaces the persisted digest.
    fs::write(&file, b"second version with a different size").unwrap();
    assert_eq!(
        cache.hash_file(&file).unwrap(),
        sha256_bytes(b"second version with a different size")
    );
    cache.save_if_dirty();
    let stored: Value = serde_json::from_slice(&fs::read(&cache_path).unwrap()).unwrap();
    assert_eq!(stored["schema_version"], 1);
    let entry = &stored["entries"][file.to_str().unwrap()];
    assert_eq!(
        entry["sha256"],
        sha256_bytes(b"second version with a different size")
    );
    let stored_size = entry["size"].as_u64().unwrap();

    // Same-size mtime change also invalidates even if bytes are unchanged.
    let old_content = b"third version!";
    fs::write(&file, old_content).unwrap();
    let mut cache = HashCache::load(&cache_path);
    assert_eq!(cache.hash_file(&file).unwrap(), sha256_bytes(old_content));
    cache.save_if_dirty();
    let stored_after: Value = serde_json::from_slice(&fs::read(&cache_path).unwrap()).unwrap();
    let entry_after = &stored_after["entries"][file.to_str().unwrap()];
    assert_eq!(entry_after["sha256"], sha256_bytes(old_content));
    assert_ne!(entry_after["modified_ns"], entry["modified_ns"]);
    assert_ne!(entry_after["size"].as_u64().unwrap(), stored_size);

    // Missing files and directories still return a clean IO error.
    assert_eq!(
        cache
            .hash_file(&temp.path().join("missing.bin"))
            .unwrap_err()
            .code(),
        "IO_ERROR"
    );
    assert_eq!(cache.hash_file(temp.path()).unwrap_err().code(), "IO_ERROR");
}

#[test]
fn hashcache_ignores_corrupt_entries_and_recomputes_lowercase_digests() {
    let temp = tempfile::tempdir().unwrap();
    let file = temp.path().join("sample.bin");
    fs::write(&file, b"content").unwrap();
    let other = temp.path().join("other.bin");
    fs::write(&other, b"other").unwrap();
    let cache_path = temp.path().join("hash-cache.json");
    let actual = sha256_bytes(b"content");

    let crafted = json!({
        "schema_version": 1,
        "entries": {
            file.to_str().unwrap(): {
                "size": fs::metadata(&file).unwrap().len(),
                "modified_ns": modified_ns(&file),
                "sha256": actual.to_uppercase()
            },
            other.to_str().unwrap(): {
                "size": fs::metadata(&other).unwrap().len(),
                "modified_ns": modified_ns(&other),
                "sha256": "abc"
            }
        }
    });
    fs::write(&cache_path, crafted.to_string()).unwrap();

    let mut cache = HashCache::load(&cache_path);
    let computed = cache.hash_file(&file).unwrap();
    assert_eq!(computed, actual);
    assert!(!computed.chars().any(|ch| ch.is_ascii_uppercase()));
    cache.save_if_dirty();

    let stored: Value = serde_json::from_slice(&fs::read(&cache_path).unwrap()).unwrap();
    let entries = stored["entries"].as_object().unwrap();
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[file.to_str().unwrap()]["sha256"], actual);
    assert!(entries.get(other.to_str().unwrap()).is_none());

    // Corrupt/old cache files are ignored and rewritten cleanly after hashing.
    for garbage in [
        b"{not json".as_slice(),
        br#"{"schema_version":99,"entries":{}}"#.as_slice(),
        br#"{"schema_version":1,"entries":{},"extra":true}"#.as_slice(),
    ] {
        let corrupt_path = temp.path().join("corrupt-cache.json");
        fs::write(&corrupt_path, garbage).unwrap();
        let mut cache = HashCache::load(&corrupt_path);
        assert_eq!(cache.hash_file(&file).unwrap(), actual);
        cache.save_if_dirty();
        let stored: Value = serde_json::from_slice(&fs::read(&corrupt_path).unwrap()).unwrap();
        assert_eq!(stored["schema_version"], 1);
        assert_eq!(stored["entries"][file.to_str().unwrap()]["sha256"], actual);
    }
}

#[cfg(unix)]
#[test]
fn hashcache_does_not_alias_distinct_non_utf8_paths() {
    use std::ffi::OsString;
    use std::os::unix::ffi::OsStringExt;

    let temp = tempfile::tempdir().unwrap();
    let path_a = temp
        .path()
        .join(OsString::from_vec(b"file-\xff.bin".to_vec()));
    let path_b = temp
        .path()
        .join(OsString::from_vec(b"file-\xfe.bin".to_vec()));
    assert!(path_a.to_str().is_none());
    assert_eq!(
        path_a.to_string_lossy(),
        path_b.to_string_lossy(),
        "both paths share the same lossy string"
    );
    fs::write(&path_a, b"AAAA").unwrap();
    fs::write(&path_b, b"BBBB").unwrap();
    // Force identical fingerprints so a lossy cache key would alias them.
    let same_time =
        std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_700_000_000);
    fs::OpenOptions::new()
        .write(true)
        .open(&path_a)
        .unwrap()
        .set_modified(same_time)
        .unwrap();
    fs::OpenOptions::new()
        .write(true)
        .open(&path_b)
        .unwrap()
        .set_modified(same_time)
        .unwrap();

    let cache_path = temp.path().join("hash-cache.json");
    let mut cache = HashCache::load(&cache_path);
    assert_eq!(cache.hash_file(&path_a).unwrap(), sha256_bytes(b"AAAA"));
    assert_eq!(cache.hash_file(&path_b).unwrap(), sha256_bytes(b"BBBB"));
    cache.save_if_dirty();
    assert!(
        !cache_path.exists(),
        "non-UTF8 paths must not be persisted under lossy keys"
    );
}
