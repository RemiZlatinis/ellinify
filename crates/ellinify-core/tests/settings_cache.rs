use std::fs;

use ellinify_core::paths::AppPaths;
use ellinify_core::settings::{
    read_catalog_cache, read_catalog_cache_for_url, write_catalog_cache, CatalogCacheMeta,
};
use serde_json::Value;

fn temp_paths(temp: &tempfile::TempDir) -> AppPaths {
    AppPaths {
        config_dir: temp.path().join("config"),
        cache_dir: temp.path().join("cache"),
        log_dir: temp.path().join("logs"),
    }
}

fn meta() -> CatalogCacheMeta {
    CatalogCacheMeta {
        fetched_at: "2026-12-29T00:00:00Z".to_string(),
        url: "https://ellinify.example/catalog/v1/catalog.json".to_string(),
    }
}

fn cache_entries(cache_dir: &std::path::Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(cache_dir)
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

#[test]
fn missing_cache_returns_none() {
    let temp = tempfile::tempdir().unwrap();
    let paths = temp_paths(&temp);
    assert_eq!(read_catalog_cache(&paths), None);
}

#[test]
fn cache_round_trip_preserves_meta_and_catalog() {
    let temp = tempfile::tempdir().unwrap();
    let paths = temp_paths(&temp);
    let catalog_json = r#"{"schema_version":1,"generated_at":"2026-12-29T00:00:00Z","games":[{"id":"shadow-of-war"}]}"#;

    write_catalog_cache(&paths, &meta(), catalog_json).unwrap();

    let raw = fs::read_to_string(paths.catalog_cache_file()).unwrap();
    let raw_json: Value = serde_json::from_str(&raw).unwrap();
    assert_eq!(raw_json["fetched_at"], "2026-12-29T00:00:00Z");
    assert_eq!(
        raw_json["url"],
        "https://ellinify.example/catalog/v1/catalog.json"
    );
    assert_eq!(raw_json["catalog"]["schema_version"], 1);
    assert_eq!(cache_entries(&paths.cache_dir), vec!["catalog.json"]);

    let (stored_meta, stored_catalog) = read_catalog_cache(&paths).unwrap();
    assert_eq!(stored_meta, meta());
    let stored_value: Value = serde_json::from_str(&stored_catalog).unwrap();
    let expected_value: Value = serde_json::from_str(catalog_json).unwrap();
    assert_eq!(stored_value, expected_value);
}

#[test]
fn cache_lookup_can_require_matching_url() {
    let temp = tempfile::tempdir().unwrap();
    let paths = temp_paths(&temp);
    let catalog_json = r#"{"schema_version":1,"generated_at":"2026-12-29T00:00:00Z","games":[]}"#;
    write_catalog_cache(&paths, &meta(), catalog_json).unwrap();

    assert!(
        read_catalog_cache_for_url(&paths, "https://ellinify.example/catalog/v1/catalog.json")
            .is_some()
    );
    assert!(read_catalog_cache_for_url(&paths, "https://old.example/catalog.json").is_none());
    // URL normalization treats host casing and default ports consistently.
    assert!(read_catalog_cache_for_url(
        &paths,
        "https://ELLINIFY.example:443/catalog/v1/catalog.json"
    )
    .is_some());
}

#[test]
fn cache_write_overwrites_existing_cache() {
    let temp = tempfile::tempdir().unwrap();
    let paths = temp_paths(&temp);
    write_catalog_cache(&paths, &meta(), r#"{"schema_version":1,"games":[]}"#).unwrap();

    let updated_meta = CatalogCacheMeta {
        fetched_at: "2026-12-30T12:34:56Z".to_string(),
        url: "http://127.0.0.1:8787/catalog/v1/catalog.json".to_string(),
    };
    write_catalog_cache(
        &paths,
        &updated_meta,
        r#"{"schema_version":1,"generated_at":"2026-12-30T12:00:00Z","games":[]}"#,
    )
    .unwrap();

    let (stored_meta, stored_catalog) = read_catalog_cache(&paths).unwrap();
    assert_eq!(stored_meta, updated_meta);
    let value: Value = serde_json::from_str(&stored_catalog).unwrap();
    assert_eq!(value["generated_at"], "2026-12-30T12:00:00Z");
    assert_eq!(cache_entries(&paths.cache_dir), vec!["catalog.json"]);
}

#[test]
fn corrupt_cache_is_ignored_safely() {
    let cases = [
        "not json at all",
        r#"[]"#,
        r#"{"fetched_at":"2026-12-29T00:00:00Z","url":"https://ellinify.example/catalog.json"}"#,
        r#"{"fetched_at":"yesterday","url":"https://ellinify.example/catalog.json","catalog":{}}"#,
        r#"{"fetched_at":"2026-12-29T00:00:00Z","url":"","catalog":{}}"#,
        r#"{"fetched_at":"2026-12-29T00:00:00Z","url":"https://ellinify.example/catalog.json","catalog":[]}"#,
        r#"{"fetched_at":"2026-12-29T00:00:00Z","url":"https://ellinify.example/catalog.json","catalog":{},"extra":1}"#,
    ];
    for case in cases {
        let temp = tempfile::tempdir().unwrap();
        let paths = temp_paths(&temp);
        fs::create_dir_all(&paths.cache_dir).unwrap();
        fs::write(paths.catalog_cache_file(), case).unwrap();

        assert_eq!(read_catalog_cache(&paths), None, "case: {case}");
        assert!(paths.catalog_cache_file().exists(), "case: {case}");
        assert_eq!(
            cache_entries(&paths.cache_dir),
            vec!["catalog.json"],
            "case: {case}"
        );
    }
}

#[test]
fn write_rejects_invalid_catalog_and_metadata() {
    let temp = tempfile::tempdir().unwrap();
    let paths = temp_paths(&temp);

    let err = write_catalog_cache(&paths, &meta(), "{broken").unwrap_err();
    assert_eq!(err.code(), "CATALOG_INVALID");

    let err = write_catalog_cache(&paths, &meta(), "[]").unwrap_err();
    assert_eq!(err.code(), "CATALOG_INVALID");

    let bad_time = CatalogCacheMeta {
        fetched_at: "not-a-timestamp".to_string(),
        url: "https://ellinify.example/catalog.json".to_string(),
    };
    let err = write_catalog_cache(&paths, &bad_time, "{}").unwrap_err();
    assert_eq!(err.code(), "IO_ERROR");

    let empty_url = CatalogCacheMeta {
        fetched_at: "2026-12-29T00:00:00Z".to_string(),
        url: "   ".to_string(),
    };
    let err = write_catalog_cache(&paths, &empty_url, "{}").unwrap_err();
    assert_eq!(err.code(), "IO_ERROR");

    assert!(!paths.catalog_cache_file().exists());
}

#[test]
fn write_creates_cache_dir_when_missing() {
    let temp = tempfile::tempdir().unwrap();
    let paths = temp_paths(&temp);
    assert!(!paths.cache_dir.exists());
    write_catalog_cache(&paths, &meta(), r#"{"schema_version":1,"games":[]}"#).unwrap();
    assert!(read_catalog_cache(&paths).is_some());
    assert_eq!(cache_entries(&paths.cache_dir), vec!["catalog.json"]);
}
