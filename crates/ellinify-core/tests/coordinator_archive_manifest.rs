use ellinify_core::backup::validate_manifest;
use ellinify_core::types::BackupManifest;

fn manifest_with_entry(entry_path: &str) -> BackupManifest {
    let json = serde_json::json!({
        "manifest_version": 1,
        "tool": "ellinify",
        "app_version": "0.1.0",
        "game_id": "shadow-of-mordor-goty",
        "mod_id": "greek-el",
        "mod_version": "0.1.0",
        "recipe_kind": "archive",
        "status": "installed",
        "created_at": "2026-12-29T00:00:00Z",
        "updated_at": "2026-12-29T00:00:00Z",
        "game_dir": "/tmp/game",
        "backed_up": [],
        "payloads": {},
        "created": [],
        "archives": [{
            "path": "hotchunk_Patch.arch05",
            "backup": "files/hotchunk_Patch.arch05",
            "original_sha256": "a".repeat(64),
            "original_size": 10,
            "installed_sha256": "b".repeat(64),
            "installed_size": 20,
            "entries": [{
                "path": entry_path,
                "payload": "globalresources_en.embb",
                "original_size": 5,
                "original_sha256": "c".repeat(64),
                "installed_sha256": "d".repeat(64),
                "installed_size": 6
            }]
        }],
        "loose": []
    });
    serde_json::from_value(json).expect("fixture manifest deserializes")
}

#[test]
fn archive_manifest_accepts_backslash_entry_paths() {
    let manifest = manifest_with_entry(r"globalbundles\globalresources_en.embb");
    validate_manifest(&manifest).expect("valid LTAR entry path with backslash");
}

#[test]
fn archive_manifest_rejects_traversal_entry_paths() {
    for bad in [
        r"..\globalresources_en.embb",
        "../globalresources_en.embb",
        r"globalbundles\..\..\evil",
        r"\absolute\path",
        "/absolute/path",
        r"C:\drive\path",
        "",
        r"double\\separator",
    ] {
        let manifest = manifest_with_entry(bad);
        assert!(
            validate_manifest(&manifest).is_err(),
            "expected rejection for {bad:?}"
        );
    }
}
