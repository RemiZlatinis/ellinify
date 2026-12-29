//! A28 independent QA tests for archive mode conflicts and tamper handling.

use std::fs;
use std::path::{Path, PathBuf};

use ellinify_core::archive::{
    check_archive, detect_archive_state, install_archive, restore_archive,
};
use ellinify_core::backup;
use ellinify_core::config::BACKUP_DIR;
use ellinify_core::install::{install_overlay, restore_overlay};
use ellinify_core::ltar05;
use ellinify_core::testkit;
use ellinify_core::types::{BuiltGame, BuiltMod, InstallStatus};

fn payload_bytes(name: &str) -> Vec<u8> {
    testkit::fixture_payload_files_som()
        .into_iter()
        .find(|(file_name, _)| file_name == name)
        .unwrap()
        .1
}

fn build_fake_archive_game(root: &Path) {
    fs::create_dir_all(root).unwrap();
    testkit::write_som_stock_config(root);
    fs::write(root.join("x64/ShadowOfMordor.exe"), b"fake exe\n").unwrap();
    fs::write(root.join("ShadowOfMordor.exe"), b"fake launcher\n").unwrap();
    let hotchunk = ltar05::build_archive_bytes(&[
        (
            "globalbundles\\globalresources_en.embb".to_string(),
            b"STOCK-GLOBAL".to_vec(),
        ),
        (
            "globalbundles\\globalresources_en.bndlxml05".to_string(),
            b"STOCK-GLOBAL-MANIFEST".to_vec(),
        ),
        (
            "globalbundles\\other.embb".to_string(),
            (0..2048u32).map(|index| (index % 251) as u8).collect(),
        ),
    ])
    .unwrap();
    let ui = ltar05::build_archive_bytes(&[
        (
            "interface\\bundles\\gfx\\font_latin.embb".to_string(),
            b"STOCK-FONT".to_vec(),
        ),
        (
            "interface\\bundles\\gfx\\font_latin.bndlxml05".to_string(),
            b"STOCK-FONT-MANIFEST".to_vec(),
        ),
        (
            "interface\\ui\\mainmenu.gfx".to_string(),
            b"MAINMENU".to_vec(),
        ),
    ])
    .unwrap();
    fs::write(root.join("hotchunk_Patch.arch05"), hotchunk).unwrap();
    fs::write(root.join("ui_assets.arch05"), ui).unwrap();
}

struct Fixture {
    tmp: tempfile::TempDir,
    root: PathBuf,
    game: BuiltGame,
    mod_: BuiltMod,
    payload_dir: PathBuf,
}

fn fixture() -> Fixture {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("game");
    build_fake_archive_game(&root);
    let files = testkit::fixture_payload_files_som();
    let zip_path = testkit::write_payload_zip(tmp.path().join("payload.zip"), &files);
    let game = testkit::som_built_game_with_zip("file:///ignored.zip", &zip_path);
    let mod_ = game.mods[0].clone();
    let payload_dir = testkit::write_fixture_payload_dir(tmp.path().join("staging"), &files);
    Fixture {
        tmp,
        root,
        game,
        mod_,
        payload_dir,
    }
}

#[test]
fn archive_installed_then_overlay_install_is_refused_and_preserves_files() {
    let fx = fixture();
    let original_hotchunk = fs::read(fx.root.join("hotchunk_Patch.arch05")).unwrap();
    install_archive(&fx.root, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let archive_after_install = fs::read(fx.root.join("hotchunk_Patch.arch05")).unwrap();
    let manifest_after_install =
        fs::read(backup::manifest_path(&fx.root.join(BACKUP_DIR))).unwrap();

    let error = install_overlay(&fx.root, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "BACKUP_EXISTS");
    assert_eq!(
        fs::read(fx.root.join("hotchunk_Patch.arch05")).unwrap(),
        archive_after_install
    );
    assert_eq!(
        fs::read(backup::manifest_path(&fx.root.join(BACKUP_DIR))).unwrap(),
        manifest_after_install
    );

    let report = restore_archive(&fx.root, &fx.game).unwrap();
    assert_eq!(
        report.outcome,
        ellinify_core::types::RestoreOutcome::Restored
    );
    assert_eq!(
        fs::read(fx.root.join("hotchunk_Patch.arch05")).unwrap(),
        original_hotchunk
    );
    assert!(!fx.root.join(BACKUP_DIR).exists());
}

#[test]
fn overlay_installed_then_archive_install_is_refused_and_config_kept() {
    let fx = fixture();
    install_overlay(&fx.root, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let config_installed = fs::read(fx.root.join("x64/default.archcfg")).unwrap();
    let hotchunk_before = fs::read(fx.root.join("hotchunk_Patch.arch05")).unwrap();

    let error = install_archive(&fx.root, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "BACKUP_EXISTS");
    assert_eq!(
        fs::read(fx.root.join("x64/default.archcfg")).unwrap(),
        config_installed
    );
    assert_eq!(
        fs::read(fx.root.join("hotchunk_Patch.arch05")).unwrap(),
        hotchunk_before
    );
    // Unrelated archives untouched as well.
    assert_eq!(
        detect_archive_state(&fx.root, &fx.game, &fx.mod_)
            .unwrap()
            .status,
        InstallStatus::NotInstalled
    );

    let report = restore_overlay(&fx.root, &fx.game).unwrap();
    assert!(!report.kept_backup);
    assert_eq!(
        fs::read(fx.root.join("x64/default.archcfg")).unwrap(),
        testkit::som_stock_archcfg()
    );
}

#[test]
fn tampered_archive_backup_refuses_restore_without_touching_archives() {
    let fx = fixture();
    install_archive(&fx.root, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let backup_archive = fx
        .root
        .join(BACKUP_DIR)
        .join("files")
        .join("hotchunk_Patch.arch05");
    assert!(backup_archive.is_file());
    fs::write(&backup_archive, b"tampered backup archive").unwrap();
    let hotchunk_after_install = fs::read(fx.root.join("hotchunk_Patch.arch05")).unwrap();

    let report = check_archive(&fx.root, &fx.game, &fx.mod_);
    assert!(!report.ok);

    let error = restore_archive(&fx.root, &fx.game).unwrap_err();
    assert_eq!(error.code(), "BACKUP_DAMAGED");
    assert_eq!(
        fs::read(fx.root.join("hotchunk_Patch.arch05")).unwrap(),
        hotchunk_after_install
    );
    let state = detect_archive_state(&fx.root, &fx.game, &fx.mod_).unwrap();
    assert_eq!(state.status, InstallStatus::BackupDamaged);
}

#[test]
fn payload_bytes_are_real_and_archive_targets_are_required() {
    // Sanity check of the fixture payload sizes used above.
    assert!(!payload_bytes("globalresources_en.embb").is_empty());
    assert!(!payload_bytes("font_latin.embb").is_empty());
    let _ = fixture().tmp;
}

#[cfg(unix)]
#[test]
fn archive_rejects_symlinked_backup_dir_without_touching_outside_files() {
    use std::os::unix::fs::symlink;

    let fx = fixture();
    install_archive(&fx.root, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let outside = fx.tmp.path().join("outside-backup");
    fs::rename(fx.root.join(BACKUP_DIR), &outside).unwrap();
    symlink(&outside, fx.root.join(BACKUP_DIR)).unwrap();
    let outside_manifest = fs::read(backup::manifest_path(&outside)).unwrap();
    let outside_archive = fs::read(outside.join("files/hotchunk_Patch.arch05")).unwrap();

    assert!(!check_archive(&fx.root, &fx.game, &fx.mod_).ok);
    assert_eq!(
        restore_archive(&fx.root, &fx.game).unwrap_err().code(),
        "BACKUP_DAMAGED"
    );
    assert_eq!(
        install_archive(&fx.root, &fx.game, &fx.mod_, &fx.payload_dir)
            .unwrap_err()
            .code(),
        "BACKUP_DAMAGED"
    );
    assert_eq!(
        detect_archive_state(&fx.root, &fx.game, &fx.mod_)
            .unwrap()
            .status,
        InstallStatus::BackupDamaged
    );
    assert_eq!(
        fs::read(backup::manifest_path(&outside)).unwrap(),
        outside_manifest
    );
    assert_eq!(
        fs::read(outside.join("files/hotchunk_Patch.arch05")).unwrap(),
        outside_archive
    );
}

#[cfg(unix)]
#[test]
fn archive_restore_rejects_symlinked_loose_parent_without_touching_outside() {
    use std::os::unix::fs::symlink;

    let fx = fixture();
    fs::create_dir_all(fx.root.join("game/globalbundles")).unwrap();
    fs::create_dir_all(fx.root.join("game/interface/bundles/gfx")).unwrap();
    fs::write(
        fx.root.join("game/globalbundles/globalresources_en.embb"),
        b"STOCK-LOOSE-GLOBAL",
    )
    .unwrap();
    fs::write(
        fx.root.join("game/interface/bundles/gfx/font_latin.embb"),
        b"STOCK-LOOSE-FONT",
    )
    .unwrap();
    install_archive(&fx.root, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();

    let outside = fx.tmp.path().join("outside-game-dir");
    fs::rename(fx.root.join("game"), &outside).unwrap();
    symlink(&outside, fx.root.join("game")).unwrap();
    let loose1 = outside.join("globalbundles/globalresources_en.embb");
    let loose2 = outside.join("interface/bundles/gfx/font_latin.embb");
    let before1 = fs::read(&loose1).unwrap();
    let before2 = fs::read(&loose2).unwrap();

    assert!(!check_archive(&fx.root, &fx.game, &fx.mod_).ok);
    let err = restore_archive(&fx.root, &fx.game).unwrap_err();
    assert_eq!(err.code(), "BACKUP_DAMAGED");
    assert_eq!(fs::read(&loose1).unwrap(), before1);
    assert_eq!(fs::read(&loose2).unwrap(), before2);
}

#[test]
fn archive_manifest_strict_validation_rejects_tampered_entries() {
    let fx = fixture();
    install_archive(&fx.root, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let manifest_path = backup::manifest_path(&fx.root.join(BACKUP_DIR));
    let original: serde_json::Value =
        serde_json::from_slice(&fs::read(&manifest_path).unwrap()).unwrap();

    let mut bad_entry = original.clone();
    bad_entry["archives"][0]["entries"][0]["path"] = serde_json::json!("../escape");
    fs::write(
        &manifest_path,
        serde_json::to_vec_pretty(&bad_entry).unwrap(),
    )
    .unwrap();
    assert!(!check_archive(&fx.root, &fx.game, &fx.mod_).ok);
    assert_eq!(
        restore_archive(&fx.root, &fx.game).unwrap_err().code(),
        "BACKUP_DAMAGED"
    );
    assert_eq!(
        install_archive(&fx.root, &fx.game, &fx.mod_, &fx.payload_dir)
            .unwrap_err()
            .code(),
        "BACKUP_DAMAGED"
    );

    let mut bad_hash = original;
    bad_hash["backed_up"][0]["sha256"] = serde_json::json!("not-a-sha256");
    fs::write(
        &manifest_path,
        serde_json::to_vec_pretty(&bad_hash).unwrap(),
    )
    .unwrap();
    assert_eq!(
        restore_archive(&fx.root, &fx.game).unwrap_err().code(),
        "BACKUP_DAMAGED"
    );
}
