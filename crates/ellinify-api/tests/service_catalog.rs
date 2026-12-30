mod common;

use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::thread;

use common::{game, temp_paths, write_catalog_file, PayloadUrlMode};
use ellinify_api::dto::{CatalogSource, GetAppStateOptions};
use ellinify_api::service::AppService;
use ellinify_core::settings::{write_catalog_cache, CatalogCacheMeta};
use ellinify_core::testkit;

const SOM: &str = testkit::SOM_GAME_ID;

fn closed_port_url() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    drop(listener);
    format!("http://127.0.0.1:{port}/catalog.json")
}

fn serve_once(body: String) -> (String, thread::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let handle = thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let mut buffer = [0u8; 4096];
            let _ = stream.read(&mut buffer);
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            let _ = stream.write_all(response.as_bytes());
        }
    });
    (format!("http://127.0.0.1:{port}/catalog.json"), handle)
}

#[test]
fn cached_catalog_is_used_and_refresh_failure_keeps_cache() {
    let temp = common::TempDir::new();
    let paths = temp_paths(temp.path());
    let remote_json = common::build_catalog_json(PayloadUrlMode::Https);
    let dead_url = closed_port_url();
    let meta = CatalogCacheMeta {
        fetched_at: "2026-12-29T10:00:00Z".to_string(),
        url: dead_url.clone(),
    };
    write_catalog_cache(&paths, &meta, &remote_json).unwrap();

    let service = AppService::new(paths.clone())
        .with_detect_env(common::empty_detect_env(temp.path()))
        .with_catalog_url(dead_url.clone());

    let cached_state = service.get_app_state(GetAppStateOptions::default());
    assert_eq!(cached_state.catalog.source, CatalogSource::Cache);
    assert!(!cached_state.catalog.stale);
    assert_eq!(cached_state.catalog.error, None);
    assert_eq!(
        cached_state.catalog.fetched_at.as_deref(),
        Some("2026-12-29T10:00:00Z")
    );
    assert_eq!(cached_state.games.len(), 2);

    let fallback = service.get_app_state(GetAppStateOptions {
        refresh_catalog: true,
        refresh_detection: false,
    });
    assert_eq!(fallback.catalog.source, CatalogSource::Cache);
    assert!(fallback.catalog.stale);
    assert_eq!(fallback.games.len(), 2);
    let error = fallback.catalog.error.as_ref().expect("catalog error");
    assert_eq!(error.code, "CATALOG_FETCH_FAILED");
    assert!(!error.message.is_empty());
    assert!(error.retryable);
    assert_eq!(
        fallback.catalog.fetched_at.as_deref(),
        Some("2026-12-29T10:00:00Z")
    );

    let refresh_error = service.refresh_catalog().unwrap_err();
    assert_eq!(refresh_error.code, "CATALOG_FETCH_FAILED");
    assert!(refresh_error.retryable);
    // Old cache remains usable.
    let (meta_after, json_after) = ellinify_core::settings::read_catalog_cache(&paths).unwrap();
    assert_eq!(meta_after.fetched_at, "2026-12-29T10:00:00Z");
    assert!(json_after.contains("shadow-of-mordor-goty"));
}

#[test]
fn missing_cache_and_failed_fetch_reports_none_with_error() {
    let temp = common::TempDir::new();
    let paths = temp_paths(temp.path());
    let service = AppService::new(paths)
        .with_detect_env(common::empty_detect_env(temp.path()))
        .with_catalog_url(closed_port_url());

    let state = service.get_app_state(GetAppStateOptions::default());
    assert_eq!(state.catalog.source, CatalogSource::None);
    assert_eq!(state.catalog.fetched_at, None);
    assert!(!state.catalog.stale);
    assert!(state.games.is_empty());
    let error = state.catalog.error.as_ref().expect("catalog error");
    assert_eq!(error.code, "CATALOG_FETCH_FAILED");
    assert!(error.retryable);

    let err = service.refresh_catalog().unwrap_err();
    assert_eq!(err.code, "CATALOG_FETCH_FAILED");
}

#[test]
fn http_catalog_fetch_succeeds_and_writes_cache() {
    let temp = common::TempDir::new();
    let paths = temp_paths(temp.path());
    let remote_json = common::build_catalog_json(PayloadUrlMode::Https);
    let (url, handle) = serve_once(remote_json.clone());
    let service = AppService::new(paths.clone())
        .with_detect_env(common::empty_detect_env(temp.path()))
        .with_catalog_url(url.clone());

    let state = service.refresh_catalog().unwrap();
    handle.join().unwrap();
    assert_eq!(state.catalog.source, CatalogSource::Remote);
    assert!(!state.catalog.stale);
    assert_eq!(state.catalog.error, None);
    assert!(state.catalog.fetched_at.is_some());
    assert_eq!(state.games.len(), 2);
    assert_eq!(
        game(&state, SOM).mods[0].summary.version,
        common::repo_mod_version(SOM)
    );

    let (meta, cached_json) = ellinify_core::settings::read_catalog_cache(&paths).unwrap();
    assert_eq!(meta.url, url);
    assert!(cached_json.contains("shadow-of-war"));
    assert_eq!(
        state.catalog.fetched_at.as_deref(),
        Some(meta.fetched_at.as_str())
    );

    // New service instance targeting the same URL reads the freshly written cache without network.
    let offline = AppService::new(paths)
        .with_detect_env(common::empty_detect_env(temp.path()))
        .with_catalog_url(url);
    let state = offline.get_app_state(GetAppStateOptions::default());
    assert_eq!(state.catalog.source, CatalogSource::Cache);
    assert_eq!(state.catalog.error, None);
    assert_eq!(state.catalog.fetched_at, Some(meta.fetched_at));
    assert_eq!(state.games.len(), 2);
}

#[test]
fn remote_catalog_rejects_file_payload_urls() {
    let temp = common::TempDir::new();
    let paths = temp_paths(temp.path());
    let local_urls_json = common::build_catalog_json(PayloadUrlMode::LocalFile);

    let (url, handle) = serve_once(local_urls_json.clone());
    let service = AppService::new(paths.clone())
        .with_detect_env(common::empty_detect_env(temp.path()))
        .with_catalog_url(url);
    let state = service.get_app_state(GetAppStateOptions::default());
    handle.join().unwrap();
    assert_eq!(state.catalog.source, CatalogSource::None);
    let error = state.catalog.error.as_ref().expect("catalog error");
    assert_eq!(error.code, "CATALOG_INVALID");
    assert!(!error.retryable);
    assert!(ellinify_core::settings::read_catalog_cache(&paths).is_none());

    let (url2, handle2) = serve_once(local_urls_json);
    let service2 = AppService::new(paths)
        .with_detect_env(common::empty_detect_env(temp.path()))
        .with_catalog_url(url2);
    let err = service2.refresh_catalog().unwrap_err();
    handle2.join().unwrap();
    assert_eq!(err.code, "CATALOG_INVALID");
    assert!(!err.retryable);
}

#[test]
fn invalid_and_unsupported_local_catalogs_are_reported() {
    let temp = common::TempDir::new();
    let paths = temp_paths(temp.path());
    let bad_file = temp.path().join("bad.json");
    fs::write(&bad_file, "{}").unwrap();
    let service = AppService::new(paths.clone())
        .with_detect_env(common::empty_detect_env(temp.path()))
        .with_catalog_file(&bad_file);

    let state = service.get_app_state(GetAppStateOptions::default());
    assert_eq!(state.catalog.source, CatalogSource::None);
    assert!(state.games.is_empty());
    let error = state.catalog.error.as_ref().expect("catalog error");
    assert_eq!(error.code, "CATALOG_INVALID");
    assert!(error.message.starts_with("Τα δεδομένα"));

    let refresh_error = service.refresh_catalog().unwrap_err();
    assert_eq!(refresh_error.code, "CATALOG_INVALID");
    let with_url = service.with_catalog_url("https://ellinify.example/catalog.json");
    let err = with_url.refresh_catalog().unwrap_err();
    assert_eq!(err.code, "CATALOG_FETCH_FAILED");

    let unsupported_file = temp.path().join("v2.json");
    fs::write(&unsupported_file, r#"{"schema_version": 2}"#).unwrap();
    let unsupported = AppService::new(paths.clone())
        .with_detect_env(common::empty_detect_env(temp.path()))
        .with_catalog_file(&unsupported_file);
    let state = unsupported.get_app_state(GetAppStateOptions::default());
    assert_eq!(
        state
            .catalog
            .error
            .as_ref()
            .map(|error| error.code.as_str()),
        Some("CATALOG_UNSUPPORTED_VERSION")
    );
}

#[test]
fn settings_catalog_override_is_used() {
    let temp = common::TempDir::new();
    let paths = temp_paths(temp.path());
    let settings = ellinify_core::types::Settings {
        catalog_url_override: Some(closed_port_url()),
        ..Default::default()
    };
    let service = AppService::with_settings(paths, settings)
        .with_detect_env(common::empty_detect_env(temp.path()));
    let state = service.get_app_state(GetAppStateOptions::default());
    assert_eq!(state.catalog.source, CatalogSource::None);
    assert_eq!(
        state
            .catalog
            .error
            .as_ref()
            .map(|error| error.code.as_str()),
        Some("CATALOG_FETCH_FAILED")
    );

    // Local file override wins over settings URL.
    let catalog_file = write_catalog_file(&temp.path().join("catalog"), PayloadUrlMode::LocalFile);
    let service = service.with_catalog_file(&catalog_file);
    let state = service.get_app_state(GetAppStateOptions::default());
    assert_eq!(state.catalog.source, CatalogSource::Remote);
    assert_eq!(state.games.len(), 2);
}
