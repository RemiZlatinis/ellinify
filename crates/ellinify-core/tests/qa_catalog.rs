//! A28 independent QA tests for catalog validation and security rules.

use ellinify_core::catalog::{Catalog, CatalogOrigin};
use ellinify_core::testkit;
use ellinify_core::types::{PayloadSpec, RecipeFile};
use serde_json::{json, Value};

fn catalog_value(url: &str) -> Value {
    let files = testkit::fixture_payload_files_som();
    let spec = PayloadSpec {
        url: url.to_string(),
        sha256: "1".repeat(64),
        size: 1234,
        files: testkit::payload_files_from(&files),
    };
    let built_mod = testkit::built_mod_from_source(&testkit::som_source_mod(), spec);
    let game = testkit::built_game_from_source(&testkit::som_source_game(), vec![built_mod]);
    let catalog = testkit::built_catalog("https://ellinify.example", vec![game]);
    serde_json::to_value(catalog).unwrap()
}

fn expect_invalid(value: &Value, origin: CatalogOrigin, expected_code: &str, label: &str) {
    let text = serde_json::to_string(value).unwrap();
    let error = Catalog::from_json_str(&text, origin).expect_err(label);
    assert_eq!(error.code(), expected_code, "{label}: {}", error.detail());
}

#[test]
fn remote_catalog_rejects_local_and_non_http_payload_urls() {
    for url in [
        "file:///etc/passwd",
        "file:///tmp/payload.zip",
        "ftp://example.com/payload.zip",
        "javascript:alert(1)",
        "data:application/zip;base64,AAAA",
        "https://",
        "not a url",
    ] {
        let value = catalog_value(url);
        expect_invalid(
            &value,
            CatalogOrigin::Remote,
            "CATALOG_INVALID",
            &format!("remote {url}"),
        );
    }
    // Local files (CLI/dev) may use file:// payload URLs, including payload.zip paths.
    let value = catalog_value("file:///tmp/payload.zip");
    assert!(Catalog::from_json_str(
        &serde_json::to_string(&value).unwrap(),
        CatalogOrigin::LocalFile
    )
    .is_ok());
}

#[test]
fn remote_catalog_accepts_http_and_loopback_payload_urls_contract_residual_risk() {
    // PLAN §4.4 only requires http(s) for remote payload URLs. Accepting plain http and private
    // hosts is therefore contract-conforming, but recorded as a residual risk (downgrade + SSRF)
    // in docs/qa-report.md.
    for url in [
        "http://example.com/payload.zip",
        "https://example.com/payload.zip",
        "http://127.0.0.1:8080/payload.zip",
        "http://169.254.169.254/latest/meta-data/",
    ] {
        let value = catalog_value(url);
        assert!(
            Catalog::from_json_str(
                &serde_json::to_string(&value).unwrap(),
                CatalogOrigin::Remote
            )
            .is_ok(),
            "expected contract-conforming url to parse: {url}"
        );
    }
}

#[test]
fn catalog_rejects_invalid_payload_hashes_sizes_and_file_lists() {
    type Mutation = Box<dyn Fn(&mut Value)>;
    let origin = CatalogOrigin::Remote;
    let mut cases: Vec<(&str, Mutation)> = vec![
        (
            "uppercase sha",
            Box::new(|v| {
                v["games"][0]["mods"][0]["payload"]["sha256"] = json!("A".repeat(64));
            }),
        ),
        (
            "short sha",
            Box::new(|v| {
                v["games"][0]["mods"][0]["payload"]["sha256"] = json!("abc");
            }),
        ),
        (
            "zero size",
            Box::new(|v| {
                v["games"][0]["mods"][0]["payload"]["size"] = json!(0);
            }),
        ),
        (
            "empty files",
            Box::new(|v| {
                v["games"][0]["mods"][0]["payload"]["files"] = json!([]);
            }),
        ),
        (
            "duplicate payload file",
            Box::new(|v| {
                let first = v["games"][0]["mods"][0]["payload"]["files"][0].clone();
                v["games"][0]["mods"][0]["payload"]["files"]
                    .as_array_mut()
                    .unwrap()
                    .push(first);
            }),
        ),
        (
            "traversal payload file name",
            Box::new(|v| {
                v["games"][0]["mods"][0]["payload"]["files"][0]["name"] = json!("../evil.bin");
            }),
        ),
        (
            "file sha mismatch format",
            Box::new(|v| {
                v["games"][0]["mods"][0]["payload"]["files"][0]["sha256"] = json!("xyz");
            }),
        ),
        (
            "file size zero",
            Box::new(|v| {
                v["games"][0]["mods"][0]["payload"]["files"][0]["size"] = json!(0);
            }),
        ),
    ];
    for (label, mutate) in cases.drain(..) {
        let mut value = catalog_value("https://example.com/payload.zip");
        mutate(&mut value);
        expect_invalid(&value, origin, "CATALOG_INVALID", label);
    }
}

#[test]
fn catalog_rejects_unsafe_recipe_paths_and_bad_config_line() {
    let origin = CatalogOrigin::Remote;
    for bad_dest in [
        "../escape.bin",
        "/abs/path.bin",
        "el_overlay\\..\\evil.bin",
        "el_overlay/./x.bin",
        "C:/evil.bin",
        "",
    ] {
        let mut value = catalog_value("https://example.com/payload.zip");
        value["games"][0]["mods"][0]["recipe"]["styles"][0]["files"][0]["dest"] = json!(bad_dest);
        expect_invalid(
            &value,
            origin,
            "CATALOG_INVALID",
            &format!("dest={bad_dest:?}"),
        );
    }
    // config_line must be x64/default.archcfg + marker line + require_crlf true.
    let mut value = catalog_value("https://example.com/payload.zip");
    value["games"][0]["mods"][0]["recipe"]["config_line"]["path"] = json!("x64/other.cfg");
    expect_invalid(&value, origin, "CATALOG_INVALID", "config path");

    let mut value = catalog_value("https://example.com/payload.zip");
    value["games"][0]["mods"][0]["recipe"]["config_line"]["line"] = json!("..\\other_mod");
    expect_invalid(&value, origin, "CATALOG_INVALID", "config line");

    let mut value = catalog_value("https://example.com/payload.zip");
    value["games"][0]["mods"][0]["recipe"]["config_line"]["require_crlf"] = json!(false);
    expect_invalid(&value, origin, "CATALOG_INVALID", "require_crlf false");

    // ../el_overlay line spelling is accepted by validation.
    let mut value = catalog_value("https://example.com/payload.zip");
    value["games"][0]["mods"][0]["recipe"]["config_line"]["line"] = json!("../el_overlay");
    assert!(Catalog::from_json_str(&value.to_string(), origin).is_ok());

    // Recipe payload_file must exist in payload.files.
    let mut value = catalog_value("https://example.com/payload.zip");
    value["games"][0]["mods"][0]["recipe"]["styles"][0]["files"][0]["payload_file"] =
        json!("missing.bin");
    expect_invalid(&value, origin, "CATALOG_INVALID", "missing recipe payload");
}

#[test]
fn catalog_rejects_app_min_version_newer_than_app_and_malformed_semver() {
    let origin = CatalogOrigin::Remote;
    let mut value = catalog_value("https://example.com/payload.zip");
    value["app_min_version"] = json!("9.9.9");
    expect_invalid(
        &value,
        origin,
        "CATALOG_UNSUPPORTED_VERSION",
        "future app_min_version",
    );
    let mut value = catalog_value("https://example.com/payload.zip");
    value["app_min_version"] = json!("999999999999999999999999999999.0.0");
    expect_invalid(
        &value,
        origin,
        "CATALOG_INVALID",
        "oversized app_min_version",
    );
    let mut value = catalog_value("https://example.com/payload.zip");
    value["app_min_version"] = json!("not-semver");
    expect_invalid(
        &value,
        origin,
        "CATALOG_INVALID",
        "non-semver app_min_version",
    );
    // Pre-release / build metadata semver comparisons.
    let mut value = catalog_value("https://example.com/payload.zip");
    value["app_min_version"] = json!("0.1.0-alpha.1");
    assert!(Catalog::from_json_str(&value.to_string(), origin).is_ok());
}

#[test]
fn catalog_rejects_malformed_json_unknown_fields_and_bad_root_values() {
    let remote = CatalogOrigin::Remote;
    for text in ["", "{", "[]", "null", "\"catalog\""] {
        let error = Catalog::from_json_str(text, remote).unwrap_err();
        assert_eq!(error.code(), "CATALOG_INVALID", "text={text:?}");
    }
    let mut value = catalog_value("https://example.com/payload.zip");
    value["unexpected_root_field"] = json!(true);
    expect_invalid(&value, remote, "CATALOG_INVALID", "unknown root field");

    let mut value = catalog_value("https://example.com/payload.zip");
    value["schema_version"] = json!(2);
    expect_invalid(
        &value,
        remote,
        "CATALOG_UNSUPPORTED_VERSION",
        "schema_version 2",
    );

    let mut value = catalog_value("https://example.com/payload.zip");
    value["schema_version"] = json!("1");
    expect_invalid(&value, remote, "CATALOG_INVALID", "string schema_version");

    let mut value = catalog_value("https://example.com/payload.zip");
    value["site_url"] = json!("ftp://example.com");
    expect_invalid(&value, remote, "CATALOG_INVALID", "ftp site_url");

    let mut value = catalog_value("https://example.com/payload.zip");
    value["games"][0]["id"] = json!("Bad ID");
    expect_invalid(&value, remote, "CATALOG_INVALID", "invalid game id");

    let mut value = catalog_value("https://example.com/payload.zip");
    value["games"][0]["mods"][0]["game_id"] = json!("shadow-of-war");
    expect_invalid(&value, remote, "CATALOG_INVALID", "mod for wrong game");

    let mut value = catalog_value("https://example.com/payload.zip");
    let dup = value["games"][0].clone();
    value["games"].as_array_mut().unwrap().push(dup);
    expect_invalid(&value, remote, "CATALOG_INVALID", "duplicate game");

    let mut value = catalog_value("https://example.com/payload.zip");
    let duplicate_recipe = RecipeFile {
        payload_file: "globalresources_en.embb".to_string(),
        dest: "el_overlay/globalbundles/globalresources_en.embb".to_string(),
    };
    value["games"][0]["mods"][0]["recipe"]["styles"][0]["files"]
        .as_array_mut()
        .unwrap()
        .push(serde_json::to_value(duplicate_recipe).unwrap());
    expect_invalid(&value, remote, "CATALOG_INVALID", "duplicate dest");
}
