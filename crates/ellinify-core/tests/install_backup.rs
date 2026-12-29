use std::fs;

use chrono::{TimeZone, Utc};
use ellinify_core::backup;
use ellinify_core::config::{ARCHCFG_REL, BACKUP_DIR};
use ellinify_core::install::{install_overlay, restore_mod};
use ellinify_core::testkit;
use ellinify_core::types::BuiltGame;

struct Fixture {
    tmp: tempfile::TempDir,
    game_dir: std::path::PathBuf,
    game: BuiltGame,
    payload_dir: std::path::PathBuf,
}

fn fixture() -> Fixture {
    let tmp = tempfile::tempdir().unwrap();
    let game_dir = testkit::make_som_game(tmp.path().join("game"));
    let files = testkit::fixture_payload_files_som();
    let zip_path = testkit::write_payload_zip(tmp.path().join("payload.zip"), &files);
    let game = testkit::som_built_game_with_zip("file:///ignored.zip", &zip_path);
    let payload_dir = testkit::write_fixture_payload_dir(tmp.path().join("staging"), &files);
    Fixture {
        tmp,
        game_dir,
        game,
        payload_dir,
    }
}

#[test]
fn manifest_roundtrip_refreshes_updated_at() {
    let fx = fixture();
    let mod_ = fx.game.mods[0].clone();
    install_overlay(&fx.game_dir, &fx.game, &mod_, &fx.payload_dir).unwrap();
    let backup_dir = fx.game_dir.join(BACKUP_DIR);
    let mut manifest = backup::load_manifest(&backup_dir).unwrap();
    let old = Utc.with_ymd_and_hms(2020, 1, 1, 0, 0, 0).unwrap();
    manifest.updated_at = old;
    backup::save_manifest(&backup_dir, &mut manifest).unwrap();
    assert!(manifest.updated_at > old);
    let reloaded = backup::load_manifest(&backup_dir).unwrap();
    assert_eq!(reloaded, manifest);
    assert_eq!(
        backup::backup_dir(&fx.game_dir),
        fx.game_dir.join(BACKUP_DIR)
    );
    assert_eq!(
        backup::manifest_path(&backup_dir),
        backup_dir.join("manifest.json")
    );
    assert_eq!(
        backup::backup_rel_for(ARCHCFG_REL),
        "files/x64/default.archcfg"
    );
    let _ = fx.tmp;
}

#[test]
fn missing_and_corrupt_manifest_map_to_contract_codes() {
    let tmp = tempfile::tempdir().unwrap();
    let backup_dir = tmp.path().join(BACKUP_DIR);
    assert!(backup::try_load_manifest(&backup_dir).unwrap().is_none());
    assert_eq!(
        backup::load_manifest(&backup_dir).unwrap_err().code(),
        "BACKUP_MISSING"
    );
    fs::create_dir_all(&backup_dir).unwrap();
    fs::write(backup_dir.join("manifest.json"), b"not json").unwrap();
    assert_eq!(
        backup::try_load_manifest(&backup_dir).unwrap_err().code(),
        "BACKUP_DAMAGED"
    );
    assert_eq!(
        backup::load_manifest(&backup_dir).unwrap_err().code(),
        "BACKUP_DAMAGED"
    );
}

#[test]
fn unsafe_manifest_paths_are_rejected_on_load_and_restore() {
    let fx = fixture();
    let mod_ = fx.game.mods[0].clone();
    install_overlay(&fx.game_dir, &fx.game, &mod_, &fx.payload_dir).unwrap();
    let backup_dir = fx.game_dir.join(BACKUP_DIR);
    let manifest_path = backup_dir.join("manifest.json");
    let original = fs::read(&manifest_path).unwrap();

    let mut value: serde_json::Value = serde_json::from_slice(&original).unwrap();
    value["created"][0]["path"] = serde_json::json!("../escape.bin");
    fs::write(&manifest_path, serde_json::to_vec_pretty(&value).unwrap()).unwrap();
    assert_eq!(
        backup::load_manifest(&backup_dir).unwrap_err().code(),
        "BACKUP_DAMAGED"
    );
    let error = restore_mod(&fx.game_dir, &fx.game).unwrap_err();
    assert_eq!(error.code(), "BACKUP_DAMAGED");

    let mut value: serde_json::Value = serde_json::from_slice(&original).unwrap();
    value["backed_up"][0]["backup"] = serde_json::json!("../../outside");
    fs::write(&manifest_path, serde_json::to_vec_pretty(&value).unwrap()).unwrap();
    assert_eq!(
        backup::load_manifest(&backup_dir).unwrap_err().code(),
        "BACKUP_DAMAGED"
    );

    let mut value: serde_json::Value = serde_json::from_slice(&original).unwrap();
    value["created"][0]["sha256"] = serde_json::json!("not-a-sha");
    fs::write(&manifest_path, serde_json::to_vec_pretty(&value).unwrap()).unwrap();
    assert_eq!(
        backup::load_manifest(&backup_dir).unwrap_err().code(),
        "BACKUP_DAMAGED"
    );
    let _ = fx.tmp;
}

#[test]
fn verify_backup_files_detects_missing_hash_and_size_problems() {
    let fx = fixture();
    let mod_ = fx.game.mods[0].clone();
    install_overlay(&fx.game_dir, &fx.game, &mod_, &fx.payload_dir).unwrap();
    let backup_dir = fx.game_dir.join(BACKUP_DIR);
    let manifest = backup::load_manifest(&backup_dir).unwrap();
    assert!(backup::verify_backup_files(&backup_dir, &manifest).is_empty());
    let backup_path = backup::backup_path_for(&backup_dir, &manifest.backed_up[0].backup).unwrap();
    let original = fs::read(&backup_path).unwrap();

    let mut wrong_size = manifest.clone();
    wrong_size.backed_up[0].size += 1;
    assert!(!backup::verify_backup_files(&backup_dir, &wrong_size).is_empty());

    fs::write(&backup_path, b"tampered").unwrap();
    assert!(!backup::verify_backup_files(&backup_dir, &manifest).is_empty());
    assert_eq!(
        backup::verify_backup(&backup_dir, &manifest)
            .unwrap_err()
            .code(),
        "BACKUP_DAMAGED"
    );

    fs::remove_file(&backup_path).unwrap();
    assert!(!backup::verify_backup_files(&backup_dir, &manifest).is_empty());
    fs::write(&backup_path, &original).unwrap();
    assert!(backup::verify_backup_files(&backup_dir, &manifest).is_empty());
    let _ = fx.tmp;
}
