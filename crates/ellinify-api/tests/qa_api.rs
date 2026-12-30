//! A28 independent QA tests for the API service: DTOs, progress, catalog and settings edges.

mod common;

use std::collections::BTreeSet;
use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::thread;

use common::{game, temp_paths, test_service, write_catalog_file, PayloadUrlMode};
use ellinify_api::dto::{
    CatalogSource, GetAppStateOptions, InstallMode, InstallStatus, KnownPathKind, ProgressPhase,
    RestoreOutcome,
};
use ellinify_api::service::AppService;
use ellinify_core::settings::{write_catalog_cache, CatalogCacheMeta};
use ellinify_core::testkit;
use ellinify_core::types::Settings;
use serde_json::Value;

const SOM: &str = testkit::SOM_GAME_ID;
const SOW: &str = testkit::SOW_GAME_ID;

fn has_greek(text: &str) -> bool {
    text.chars()
        .any(|ch| ('\u{0370}'..='\u{03FF}').contains(&ch))
}

fn keys(value: &Value) -> BTreeSet<String> {
    value
        .as_object()
        .expect("JSON object")
        .keys()
        .cloned()
        .collect()
}

fn set_of(names: &[&str]) -> BTreeSet<String> {
    names.iter().map(|name| (*name).to_string()).collect()
}

#[test]
fn install_flow_progress_contracts_and_restore_via_api() {
    let temp = common::TempDir::new();
    let catalog_file = write_catalog_file(&temp.path().join("catalog"), PayloadUrlMode::LocalFile);
    let paths = temp_paths(temp.path());
    let service = test_service(paths, temp.path(), &catalog_file);

    let game_dir = testkit::make_som_game(temp.path().join("games/som"));
    service
        .set_manual_game_dir(SOM, &game_dir.to_string_lossy())
        .unwrap();

    let mut events = Vec::new();
    let result = service
        .install_mod(SOM, None, &mut |event| events.push(event))
        .unwrap();

    assert!(!events.is_empty());
    assert_eq!(events.first().unwrap().phase, ProgressPhase::Preparing);
    assert_eq!(events.last().unwrap().phase, ProgressPhase::Done);
    assert_eq!(events.last().unwrap().percent, 100);
    let mut last_percent = 0;
    let mut last_bytes = 0u64;
    let mut saw_downloading = false;
    for event in &events {
        assert_eq!(event.game_id, SOM);
        assert!(event.percent >= last_percent, "percent regressed");
        assert!(event.percent <= 100);
        last_percent = event.percent;
        assert!(has_greek(&event.message_el));
        if let (Some(downloaded), Some(total)) = (event.downloaded_bytes, event.total_bytes) {
            assert!(downloaded <= total);
            assert!(downloaded >= last_bytes, "downloadedBytes regressed");
            last_bytes = downloaded;
        }
        if event.phase == ProgressPhase::Downloading {
            saw_downloading = true;
        }
    }
    assert!(saw_downloading);
    let total = result
        .state
        .games
        .iter()
        .find(|game| game.id == SOM)
        .unwrap()
        .mods[0]
        .summary
        .size_bytes;
    assert_eq!(
        last_bytes, total,
        "final downloaded bytes equal payload size"
    );

    let result_json = serde_json::to_value(&result).unwrap();
    assert_eq!(
        keys(&result_json),
        set_of(&[
            "gameId",
            "modId",
            "version",
            "installedPath",
            "check",
            "state"
        ])
    );
    assert_eq!(result.game_id, SOM);
    assert_eq!(result.mod_id, "greek-el");
    assert_eq!(result.version, common::repo_mod_version(SOM));
    assert!(result.check.ok);
    assert_eq!(
        result
            .check
            .items
            .iter()
            .map(|item| item.id.as_str())
            .collect::<Vec<_>>(),
        vec![
            "manifest",
            "backup",
            "overlay_files",
            "overlay_foreign",
            "archcfg_line",
            "archcfg_crlf",
            "archcfg_original_match",
            "config_matches_manifest",
            "style",
        ]
    );
    for item in &result.check.items {
        assert!(
            has_greek(&item.label_el),
            "label not Greek: {}",
            item.label_el
        );
        assert!(item.detail_el.as_deref().is_some_and(has_greek));
    }
    let install_state = &game(&result.state, SOM).mods[0].install_state;
    assert_eq!(install_state.status, InstallStatus::Installed);
    assert_eq!(install_state.mode, Some(InstallMode::Overlay));
    assert_eq!(install_state.installed_style.as_deref(), Some("full"));

    // open_known_path backup dir resolves now
    let backup_dir = service
        .open_known_path(KnownPathKind::BackupDir, Some(SOM))
        .unwrap();
    assert!(backup_dir.is_dir());

    // restore via API
    let restore = service.restore_mod(SOM).unwrap();
    let restore_json = serde_json::to_value(&restore).unwrap();
    assert_eq!(
        keys(&restore_json),
        set_of(&[
            "gameId",
            "kind",
            "outcome",
            "keptBackup",
            "keptFiles",
            "messageEl",
            "state"
        ])
    );
    assert_eq!(restore.outcome, RestoreOutcome::Restored);
    assert!(!restore.kept_backup);
    assert!(restore.kept_files.is_empty());
    assert!(has_greek(&restore.message_el));
    assert_eq!(
        fs::read(game_dir.join("x64/default.archcfg")).unwrap(),
        testkit::som_stock_archcfg()
    );
    assert_eq!(
        game(&restore.state, SOM).mods[0].install_state.status,
        InstallStatus::NotInstalled
    );
    let err = service
        .open_known_path(KnownPathKind::BackupDir, Some(SOM))
        .unwrap_err();
    assert_eq!(err.code, "OPEN_PATH_FAILED");
}

#[test]
fn unknown_game_and_api_error_serialization_and_manual_path_validation() {
    let temp = common::TempDir::new();
    let catalog_file = write_catalog_file(&temp.path().join("catalog"), PayloadUrlMode::LocalFile);
    let paths = temp_paths(temp.path());
    let service = test_service(paths.clone(), temp.path(), &catalog_file);

    let err = service.install_mod("nope", None, &mut |_| {}).unwrap_err();
    assert_eq!(err.code, "GAME_UNKNOWN");
    assert!(has_greek(&err.message));
    let value = serde_json::to_value(&err).unwrap();
    assert_eq!(
        keys(&value),
        set_of(&["code", "message", "detail", "retryable"])
    );
    assert!(value["detail"].is_string());
    assert_eq!(service.check_mod("nope").unwrap_err().code, "GAME_UNKNOWN");
    assert_eq!(
        service.restore_mod("nope").unwrap_err().code,
        "GAME_UNKNOWN"
    );

    // Evil manual paths are rejected and never persisted.
    let file_path = temp.path().join("plain-file");
    fs::write(&file_path, b"x").unwrap();
    for bad in [
        String::new(),
        "   ".to_string(),
        format!("{}\0suffix", temp.path().display()),
        file_path.to_string_lossy().into_owned(),
        temp.path()
            .join("missing-dir")
            .to_string_lossy()
            .into_owned(),
    ] {
        let err = service.set_manual_game_dir(SOM, &bad).unwrap_err();
        assert_eq!(err.code, "GAME_DIR_INVALID", "path={bad:?}");
    }
    assert!(service.settings_snapshot().manual_game_dir(SOM).is_none());
    assert!(!paths.settings_file().exists());

    // Archive mode unavailable for SoW
    let sow_dir = testkit::make_sow_game(temp.path().join("games/sow"));
    service
        .set_manual_game_dir(SOW, &sow_dir.to_string_lossy())
        .unwrap();
    let err = service
        .install_mod(SOW, Some(InstallMode::Archive), &mut |_| {})
        .unwrap_err();
    assert_eq!(err.code, "ARCHIVE_MODE_UNAVAILABLE");
    assert!(has_greek(&err.message));
}

#[test]
fn unsupported_platform_game_is_reported_and_refused() {
    let temp = common::TempDir::new();
    let root = temp.path();
    let mut catalog: Value =
        serde_json::from_str(&common::build_catalog_json(PayloadUrlMode::LocalFile)).unwrap();
    let unsupported_platform = if cfg!(target_os = "windows") {
        "linux"
    } else {
        "windows"
    };
    catalog["games"][0]["platforms"] = serde_json::json!([unsupported_platform]);
    let catalog_file = root.join("windows-only-catalog.json");
    fs::write(&catalog_file, serde_json::to_string(&catalog).unwrap()).unwrap();
    let paths = temp_paths(root);
    let service = test_service(paths, root, &catalog_file);

    let game_dir = testkit::make_som_game(root.join("games/som"));
    let state = service
        .set_manual_game_dir(SOM, &game_dir.to_string_lossy())
        .unwrap();
    let state_view = game(&state, SOM).mods[0].install_state.clone();
    assert_eq!(state_view.status, InstallStatus::Unsupported);
    assert!(state_view.message_el.as_deref().is_some_and(has_greek));

    let err = service.install_mod(SOM, None, &mut |_| {}).unwrap_err();
    assert_eq!(err.code, "UNSUPPORTED_PLATFORM");
    assert_eq!(
        service.restore_mod(SOM).unwrap_err().code,
        "UNSUPPORTED_PLATFORM"
    );
    assert_eq!(
        service.check_mod(SOM).unwrap_err().code,
        "UNSUPPORTED_PLATFORM"
    );
}

fn serve_once_bytes(body: Vec<u8>) -> (String, thread::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let handle = thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let mut buffer = [0u8; 4096];
            let _ = stream.read(&mut buffer);
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            let _ = stream.write_all(header.as_bytes());
            let _ = stream.write_all(&body);
        }
    });
    (format!("http://127.0.0.1:{port}/catalog.json"), handle)
}

#[test]
fn catalog_failure_modes_and_remote_file_payload_rejection_via_service() {
    let temp = common::TempDir::new();
    let root = temp.path();

    // app_min_version newer than app is reported as CATALOG_UNSUPPORTED_VERSION
    let mut catalog: Value =
        serde_json::from_str(&common::build_catalog_json(PayloadUrlMode::LocalFile)).unwrap();
    catalog["app_min_version"] = serde_json::json!("9.9.9");
    let bad_version = root.join("future-catalog.json");
    fs::write(&bad_version, serde_json::to_string(&catalog).unwrap()).unwrap();
    let paths = temp_paths(root);
    let service = test_service(paths.clone(), root, &bad_version);
    let state = service.get_app_state(GetAppStateOptions::default());
    assert_eq!(state.catalog.source, CatalogSource::None);
    assert!(state.games.is_empty());
    let error = state.catalog.error.as_ref().unwrap();
    assert_eq!(error.code, "CATALOG_UNSUPPORTED_VERSION");
    assert!(has_greek(&error.message));
    assert!(!error.retryable);
    assert_eq!(
        service.refresh_catalog().unwrap_err().code,
        "CATALOG_UNSUPPORTED_VERSION"
    );

    // malformed JSON
    let malformed = root.join("malformed.json");
    fs::write(&malformed, b"{not json").unwrap();
    let service = test_service(paths.clone(), root, &malformed);
    let state = service.get_app_state(GetAppStateOptions::default());
    assert_eq!(
        state
            .catalog
            .error
            .as_ref()
            .map(|error| error.code.as_str()),
        Some("CATALOG_INVALID")
    );

    // Remote catalog pointing payload URLs at file:// is rejected and not cached.
    let local_urls = common::build_catalog_json(PayloadUrlMode::LocalFile).into_bytes();
    let (url, handle) = serve_once_bytes(local_urls);
    let remote_paths = AppPathsForTest::new(root.join("remote"));
    let service = AppService::new(remote_paths.paths.clone())
        .with_detect_env(common::empty_detect_env(root))
        .with_catalog_url(url);
    let state = service.get_app_state(GetAppStateOptions::default());
    handle.join().unwrap();
    assert_eq!(state.catalog.source, CatalogSource::None);
    assert_eq!(
        state
            .catalog
            .error
            .as_ref()
            .map(|error| error.code.as_str()),
        Some("CATALOG_INVALID")
    );
    assert!(ellinify_core::settings::read_catalog_cache(&remote_paths.paths).is_none());

    // Non-UTF-8 catalog response
    let (url, handle) = serve_once_bytes(vec![0xff, 0xfe, 0x00]);
    let service = AppService::new(remote_paths.paths.clone())
        .with_detect_env(common::empty_detect_env(root))
        .with_catalog_url(url);
    let state = service.get_app_state(GetAppStateOptions::default());
    handle.join().unwrap();
    assert_eq!(
        state
            .catalog
            .error
            .as_ref()
            .map(|error| error.code.as_str()),
        Some("CATALOG_INVALID")
    );
}

struct AppPathsForTest {
    #[allow(dead_code)]
    root: std::path::PathBuf,
    paths: ellinify_core::paths::AppPaths,
}

impl AppPathsForTest {
    fn new(root: std::path::PathBuf) -> Self {
        fs::create_dir_all(&root).unwrap();
        Self {
            paths: temp_paths(&root),
            root,
        }
    }
}

#[test]
fn corrupt_settings_are_quarantined_and_corrupt_cache_is_ignored() {
    let temp = common::TempDir::new();
    let root = temp.path();
    let paths = temp_paths(root);
    fs::create_dir_all(&paths.config_dir).unwrap();
    fs::create_dir_all(&paths.cache_dir).unwrap();
    fs::write(paths.settings_file(), b"{corrupt settings").unwrap();
    fs::write(paths.catalog_cache_file(), b"{corrupt cache").unwrap();

    // Service loads defaults and quarantines corrupt settings.
    let service = AppService::new(paths.clone());
    assert_eq!(service.settings_snapshot(), Settings::default());
    let quarantined: Vec<_> = fs::read_dir(&paths.config_dir)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    let corrupt_name = quarantined
        .iter()
        .find(|name| name.starts_with("settings.json.corrupt-"))
        .unwrap_or_else(|| panic!("expected quarantined settings file, found {quarantined:?}"));
    assert_eq!(
        fs::read(paths.config_dir.join(corrupt_name)).unwrap(),
        b"{corrupt settings",
        "corrupt file bytes must be preserved in quarantine"
    );
    assert!(
        !paths.settings_file().exists(),
        "settings.json is moved aside, not silently overwritten"
    );
    assert_eq!(
        ellinify_core::settings::read_catalog_cache(&paths),
        None,
        "corrupt catalog cache must be ignored"
    );

    // load_settings directly also defaults + quarantines a fresh corrupt file.
    fs::write(paths.settings_file(), b"{corrupt again").unwrap();
    let loaded = ellinify_core::settings::load_settings(&paths);
    assert_eq!(loaded.settings, Settings::default());
    assert!(loaded.warning.is_some());
    let quarantine_count = fs::read_dir(&paths.config_dir)
        .unwrap()
        .filter(|entry| {
            entry
                .as_ref()
                .map(|entry| {
                    entry
                        .file_name()
                        .to_string_lossy()
                        .starts_with("settings.json.corrupt-")
                })
                .unwrap_or(false)
        })
        .count();
    assert_eq!(quarantine_count, 2);

    // With corrupt cache and a dead URL, state reports none + fetch error (no crash).
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    drop(listener);
    let service2 = AppService::new(paths)
        .with_detect_env(common::empty_detect_env(root))
        .with_catalog_url(format!("http://127.0.0.1:{port}/catalog.json"));
    let state = service2.get_app_state(GetAppStateOptions::default());
    assert_eq!(state.catalog.source, CatalogSource::None);
    assert_eq!(
        state
            .catalog
            .error
            .as_ref()
            .map(|error| error.code.as_str()),
        Some("CATALOG_FETCH_FAILED")
    );
    assert!(state.games.is_empty());
}

#[test]
fn cached_catalog_from_a_different_url_is_not_served() {
    let temp = common::TempDir::new();
    let root = temp.path();
    let paths = temp_paths(root);
    fs::create_dir_all(&paths.cache_dir).unwrap();
    let remote_json = common::build_catalog_json(PayloadUrlMode::Https);
    let meta = CatalogCacheMeta {
        fetched_at: "2026-12-29T10:00:00Z".to_string(),
        url: "https://old.example/catalog.json".to_string(),
    };
    write_catalog_cache(&paths, &meta, &remote_json).unwrap();

    // Configure a different catalog URL; the old cache must not be served silently.
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    drop(listener);
    let service = AppService::new(paths)
        .with_detect_env(common::empty_detect_env(root))
        .with_catalog_url(format!("http://127.0.0.1:{port}/new-catalog.json"));
    let state = service.get_app_state(GetAppStateOptions::default());
    assert_ne!(
        state.catalog.source,
        CatalogSource::Cache,
        "stale cache from another URL was served (games={})",
        state.games.len()
    );
}

#[test]
fn restore_reports_kept_modified_overlay_files_in_view_and_message() {
    let temp = common::TempDir::new();
    let catalog_file = write_catalog_file(&temp.path().join("catalog"), PayloadUrlMode::LocalFile);
    let paths = temp_paths(temp.path());
    let service = test_service(paths, temp.path(), &catalog_file);
    let game_dir = testkit::make_som_game(temp.path().join("games/som"));
    service
        .set_manual_game_dir(SOM, &game_dir.to_string_lossy())
        .unwrap();
    service.install_mod(SOM, None, &mut |_| {}).unwrap();
    let kept_rel = "el_overlay/globalbundles/globalresources_en.embb";
    fs::write(game_dir.join(kept_rel), b"user modified overlay").unwrap();

    let restore = service.restore_mod(SOM).unwrap();
    assert_eq!(restore.outcome, RestoreOutcome::Restored);
    assert!(!restore.kept_backup);
    assert_eq!(restore.kept_files, vec![kept_rel.to_string()]);
    assert!(restore.message_el.contains(kept_rel));
    assert!(!restore.message_el.contains("όπως πριν"));
    assert!(has_greek(&restore.message_el));
}

#[test]
fn both_legacy_and_app_backup_agree_in_service_state_install_and_restore() {
    let temp = common::TempDir::new();
    let catalog_file = write_catalog_file(&temp.path().join("catalog"), PayloadUrlMode::LocalFile);
    let paths = temp_paths(temp.path());
    let service = test_service(paths, temp.path(), &catalog_file);
    let game_dir = testkit::make_som_game(temp.path().join("games/som"));
    service
        .set_manual_game_dir(SOM, &game_dir.to_string_lossy())
        .unwrap();
    service.install_mod(SOM, None, &mut |_| {}).unwrap();

    let legacy_dir = game_dir.join("_greek_mod_backup");
    fs::create_dir_all(&legacy_dir).unwrap();
    let legacy_manifest = serde_json::json!({
        "manifest_version": 1,
        "tool": "shadow-of-mordor-greek",
        "mode": "overlay",
        "status": "installed",
        "backed_up": [],
        "created": []
    });
    fs::write(
        legacy_dir.join("manifest.json"),
        serde_json::to_vec_pretty(&legacy_manifest).unwrap(),
    )
    .unwrap();

    let state = service.get_app_state(GetAppStateOptions::default());
    let status = &game(&state, SOM).mods[0].install_state.status;
    assert_eq!(*status, InstallStatus::Installed);

    let reinstall = service.install_mod(SOM, None, &mut |_| {}).unwrap();
    assert!(reinstall.check.ok);
    assert!(legacy_dir.join("manifest.json").is_file());

    let restore = service.restore_mod(SOM).unwrap();
    assert_eq!(restore.kind, ellinify_core::types::RestoreKind::App);
    assert_eq!(restore.outcome, RestoreOutcome::Restored);
    assert!(legacy_dir.join("manifest.json").is_file());
    assert!(!game_dir.join("_ellinify_backup").exists());
}

#[test]
fn manual_game_dir_is_stored_as_normalized_absolute_path() {
    let temp = common::TempDir::new();
    let catalog_file = write_catalog_file(&temp.path().join("catalog"), PayloadUrlMode::LocalFile);
    let paths = temp_paths(temp.path());
    let service = test_service(paths, temp.path(), &catalog_file);
    let game_dir = testkit::make_som_game(temp.path().join("games/som"));
    let canonical = fs::canonicalize(&game_dir).unwrap();
    let canonical_display = canonical.to_string_lossy();
    let expected_str = canonical_display
        .strip_prefix(r"\\?\")
        .unwrap_or(canonical_display.as_ref());
    let non_normalized = game_dir.join("x64/..");
    let state = service
        .set_manual_game_dir(SOM, &non_normalized.to_string_lossy())
        .unwrap();
    let stored = service
        .settings_snapshot()
        .manual_game_dir(SOM)
        .expect("manual path stored")
        .to_string();
    assert_eq!(stored, expected_str);
    assert_eq!(
        state
            .games
            .iter()
            .find(|game| game.id == SOM)
            .unwrap()
            .install
            .manual_path
            .as_deref(),
        Some(expected_str)
    );

    let err = service
        .set_manual_game_dir(SOM, &temp.path().join("missing-dir").to_string_lossy())
        .unwrap_err();
    assert_eq!(err.code, "GAME_DIR_INVALID");
    assert_eq!(
        service
            .settings_snapshot()
            .manual_game_dir(SOM)
            .map(str::to_string),
        Some(expected_str.to_string())
    );
}
