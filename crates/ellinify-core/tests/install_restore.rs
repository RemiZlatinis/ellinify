use std::fs;

use ellinify_core::backup;
use ellinify_core::config::{ARCHCFG_REL, BACKUP_DIR, LEGACY_BACKUP_DIR, OVERLAY_DIR};
use ellinify_core::install::{
    detect_install_state, install_overlay, restore_mod, restore_overlay, ConfigRestoreAction,
};
use ellinify_core::testkit;
use ellinify_core::types::{
    BuiltGame, InstallMode, InstallStatus, ManifestStatus, RestoreKind, RestoreOutcome,
};

struct Fresh {
    tmp: tempfile::TempDir,
    game_dir: std::path::PathBuf,
    game: BuiltGame,
    payload_dir: std::path::PathBuf,
}

fn fresh(game_id: &str) -> Fresh {
    let tmp = tempfile::tempdir().unwrap();
    let game_dir = if game_id == testkit::SOW_GAME_ID {
        testkit::make_sow_game(tmp.path().join("game"))
    } else {
        testkit::make_som_game(tmp.path().join("game"))
    };
    let files = testkit::fixture_payload_files_for(game_id);
    let zip_path = testkit::write_payload_zip(tmp.path().join("payload.zip"), &files);
    let game = if game_id == testkit::SOW_GAME_ID {
        testkit::sow_built_game_with_zip("file:///ignored.zip", &zip_path)
    } else {
        testkit::som_built_game_with_zip("file:///ignored.zip", &zip_path)
    };
    let payload_dir = testkit::write_fixture_payload_dir(tmp.path().join("staging"), &files);
    Fresh {
        tmp,
        game_dir,
        game,
        payload_dir,
    }
}

fn installed_layout(game_id: &str) -> &'static [(&'static str, &'static str)] {
    if game_id == testkit::SOW_GAME_ID {
        testkit::SOW_OVERLAY_FILES
    } else {
        testkit::SOM_OVERLAY_FILES
    }
}

fn stock_config(game_id: &str) -> Vec<u8> {
    if game_id == testkit::SOW_GAME_ID {
        testkit::sow_stock_archcfg()
    } else {
        testkit::som_stock_archcfg()
    }
}

fn installed_config(game_id: &str) -> Vec<u8> {
    if game_id == testkit::SOW_GAME_ID {
        testkit::sow_installed_archcfg()
    } else {
        testkit::som_installed_archcfg()
    }
}

#[test]
fn restore_returns_byte_identical_original_for_both_games() {
    for game_id in [testkit::SOM_GAME_ID, testkit::SOW_GAME_ID] {
        let fx = fresh(game_id);
        let mod_ = fx.game.mods[0].clone();
        let install = install_overlay(&fx.game_dir, &fx.game, &mod_, &fx.payload_dir).unwrap();
        assert!(install.check.ok);
        let report = restore_mod(&fx.game_dir, &fx.game).unwrap();
        assert_eq!(report.kind, RestoreKind::App);
        assert_eq!(report.outcome, RestoreOutcome::Restored);
        assert!(!report.kept_backup);
        assert!(report.removed_backup);
        assert_eq!(report.config_action, ConfigRestoreAction::RestoredOriginal);
        assert_eq!(report.removed_files.len(), installed_layout(game_id).len());
        assert!(report.kept_files.is_empty());
        assert_eq!(
            fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(),
            stock_config(game_id)
        );
        assert!(!fx.game_dir.join(OVERLAY_DIR).exists());
        assert!(!fx.game_dir.join(BACKUP_DIR).exists());
        for (_, dest) in installed_layout(game_id) {
            assert!(!fx.game_dir.join(dest).exists(), "left {:?}", dest);
        }
        let again = restore_mod(&fx.game_dir, &fx.game).unwrap();
        assert_eq!(again.kind, RestoreKind::None);
        assert_eq!(again.outcome, RestoreOutcome::NothingToRestore);
        let overlay_again = restore_overlay(&fx.game_dir, &fx.game).unwrap();
        assert_eq!(overlay_again.outcome, RestoreOutcome::NothingToRestore);
        let _ = fx.tmp;
    }
}

#[test]
fn restore_partial_keeps_other_config_edits_and_backup() {
    let fx = fresh(testkit::SOM_GAME_ID);
    let mod_ = fx.game.mods[0].clone();
    install_overlay(&fx.game_dir, &fx.game, &mod_, &fx.payload_dir).unwrap();
    let mut edited = installed_config(testkit::SOM_GAME_ID);
    edited.extend_from_slice(b"..\\other_mod\r\n");
    fs::write(fx.game_dir.join(ARCHCFG_REL), &edited).unwrap();

    let report = restore_mod(&fx.game_dir, &fx.game).unwrap();
    assert_eq!(report.kind, RestoreKind::App);
    assert_eq!(report.outcome, RestoreOutcome::Partial);
    assert!(report.kept_backup);
    assert!(!report.removed_backup);
    assert!(matches!(
        report.config_action,
        ConfigRestoreAction::StrippedMarker { removed: 1 }
    ));
    assert!(fx.game_dir.join(BACKUP_DIR).exists());
    let mut expected = stock_config(testkit::SOM_GAME_ID);
    expected.extend_from_slice(b"..\\other_mod\r\n");
    assert_eq!(fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(), expected);
    for (_, dest) in testkit::SOM_OVERLAY_FILES {
        assert!(!fx.game_dir.join(dest).exists());
    }
    let _ = fx.tmp;
}

#[test]
fn restore_leaves_modified_overlay_file_in_place() {
    let fx = fresh(testkit::SOM_GAME_ID);
    let mod_ = fx.game.mods[0].clone();
    install_overlay(&fx.game_dir, &fx.game, &mod_, &fx.payload_dir).unwrap();
    let modified_rel = "el_overlay/globalbundles/globalresources_en.embb";
    fs::write(fx.game_dir.join(modified_rel), b"user modified overlay").unwrap();

    let report = restore_mod(&fx.game_dir, &fx.game).unwrap();
    assert_eq!(report.outcome, RestoreOutcome::Restored);
    assert!(!report.kept_backup);
    assert!(report.removed_backup);
    assert_eq!(report.kept_files, vec![modified_rel.to_string()]);
    assert_eq!(
        fs::read(fx.game_dir.join(modified_rel)).unwrap(),
        b"user modified overlay"
    );
    assert!(!fx
        .game_dir
        .join("el_overlay/interface/bundles/gfx/font_latin.embb")
        .exists());
    assert_eq!(
        fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(),
        stock_config(testkit::SOM_GAME_ID)
    );
    // Non-empty overlay directory is kept, backup removed.
    assert!(fx.game_dir.join(OVERLAY_DIR).exists());
    assert!(!fx.game_dir.join(BACKUP_DIR).exists());
    let _ = fx.tmp;
}

#[test]
fn restore_handles_config_already_original_and_interrupted_manifest() {
    let fx = fresh(testkit::SOM_GAME_ID);
    let mod_ = fx.game.mods[0].clone();
    install_overlay(&fx.game_dir, &fx.game, &mod_, &fx.payload_dir).unwrap();
    fs::write(
        fx.game_dir.join(ARCHCFG_REL),
        stock_config(testkit::SOM_GAME_ID),
    )
    .unwrap();
    let report = restore_mod(&fx.game_dir, &fx.game).unwrap();
    assert_eq!(report.outcome, RestoreOutcome::Restored);
    assert_eq!(report.config_action, ConfigRestoreAction::LeftOriginal);
    assert!(!fx.game_dir.join(BACKUP_DIR).exists());
    assert!(!fx.game_dir.join(OVERLAY_DIR).exists());
    let _ = fx.tmp;

    // Interrupted manifest status is recoverable.
    let fx = fresh(testkit::SOM_GAME_ID);
    let mod_ = fx.game.mods[0].clone();
    install_overlay(&fx.game_dir, &fx.game, &mod_, &fx.payload_dir).unwrap();
    let mut manifest = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR)).unwrap();
    manifest.status = ManifestStatus::Installing;
    backup::save_manifest(&fx.game_dir.join(BACKUP_DIR), &mut manifest).unwrap();
    assert_eq!(
        detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID).status,
        InstallStatus::Interrupted
    );
    fs::remove_file(
        fx.game_dir
            .join("el_overlay/globalbundles/globalresources_en.embb"),
    )
    .unwrap();
    let report = restore_mod(&fx.game_dir, &fx.game).unwrap();
    assert_eq!(report.outcome, RestoreOutcome::Restored);
    assert!(!fx.game_dir.join(BACKUP_DIR).exists());
    assert!(!fx.game_dir.join(OVERLAY_DIR).exists());
    assert_eq!(
        fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(),
        stock_config(testkit::SOM_GAME_ID)
    );
    let _ = fx.tmp;
}

#[test]
fn restore_refuses_damaged_backup() {
    let fx = fresh(testkit::SOM_GAME_ID);
    let mod_ = fx.game.mods[0].clone();
    install_overlay(&fx.game_dir, &fx.game, &mod_, &fx.payload_dir).unwrap();
    fs::write(
        fx.game_dir.join(BACKUP_DIR).join("files").join(ARCHCFG_REL),
        b"damaged backup file",
    )
    .unwrap();
    let before = fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap();
    let error = restore_mod(&fx.game_dir, &fx.game).unwrap_err();
    assert_eq!(error.code(), "BACKUP_DAMAGED");
    assert_eq!(fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(), before);
    assert!(fx
        .game_dir
        .join("el_overlay/globalbundles/globalresources_en.embb")
        .exists());
    assert!(fx.game_dir.join(BACKUP_DIR).exists());
    let _ = fx.tmp;

    let fx = fresh(testkit::SOM_GAME_ID);
    install_overlay(&fx.game_dir, &fx.game, &mod_, &fx.payload_dir).unwrap();
    fs::write(
        fx.game_dir.join(BACKUP_DIR).join("manifest.json"),
        b"not json",
    )
    .unwrap();
    let before = fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap();
    let error = restore_mod(&fx.game_dir, &fx.game).unwrap_err();
    assert_eq!(error.code(), "BACKUP_DAMAGED");
    assert_eq!(fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(), before);
    assert!(fx.game_dir.join(BACKUP_DIR).exists());
    let _ = fx.tmp;
}

#[test]
fn restore_nothing_to_restore_is_noop() {
    let fx = fresh(testkit::SOM_GAME_ID);
    let before = fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap();
    let report = restore_mod(&fx.game_dir, &fx.game).unwrap();
    assert_eq!(report.kind, RestoreKind::None);
    assert_eq!(report.outcome, RestoreOutcome::NothingToRestore);
    assert!(!report.kept_backup);
    assert!(report.removed_files.is_empty());
    assert_eq!(fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(), before);
    let _ = fx.tmp;
}

fn legacy_game(game_id: &str) -> (tempfile::TempDir, std::path::PathBuf, BuiltGame) {
    let tmp = tempfile::tempdir().unwrap();
    let game_dir = if game_id == testkit::SOW_GAME_ID {
        testkit::make_sow_legacy_installed(tmp.path().join("game"))
    } else {
        testkit::make_som_legacy_installed(tmp.path().join("game"))
    };
    let files = testkit::fixture_payload_files_for(game_id);
    let zip_path = testkit::write_payload_zip(tmp.path().join("payload.zip"), &files);
    let game = if game_id == testkit::SOW_GAME_ID {
        testkit::sow_built_game_with_zip("file:///ignored.zip", &zip_path)
    } else {
        testkit::som_built_game_with_zip("file:///ignored.zip", &zip_path)
    };
    (tmp, game_dir, game)
}

#[test]
fn legacy_detection_and_restore_for_both_games() {
    for game_id in [testkit::SOM_GAME_ID, testkit::SOW_GAME_ID] {
        let (tmp, game_dir, game) = legacy_game(game_id);
        let state = detect_install_state(&game_dir, &game, testkit::MOD_ID);
        assert_eq!(state.status, InstallStatus::LegacyInstalled);
        assert_eq!(state.mode, Some(InstallMode::Overlay));
        assert!(state.message_el.is_some());
        assert!(game_dir.join(LEGACY_BACKUP_DIR).exists());
        let report = restore_mod(&game_dir, &game).unwrap();
        assert_eq!(report.kind, RestoreKind::Legacy);
        assert_eq!(report.outcome, RestoreOutcome::Restored);
        assert!(!report.kept_backup);
        assert!(report.removed_backup);
        assert_eq!(report.removed_files.len(), installed_layout(game_id).len());
        assert_eq!(
            fs::read(game_dir.join(ARCHCFG_REL)).unwrap(),
            stock_config(game_id)
        );
        for (_, dest) in installed_layout(game_id) {
            assert!(!game_dir.join(dest).exists(), "left {:?}", dest);
        }
        assert!(!game_dir.join(LEGACY_BACKUP_DIR).exists());
        assert!(!game_dir.join(OVERLAY_DIR).exists());
        let _ = tmp;
    }
}

#[test]
fn legacy_partial_restore_keeps_backup_and_modified_files() {
    let (tmp, game_dir, game) = legacy_game(testkit::SOM_GAME_ID);
    let mut edited = installed_config(testkit::SOM_GAME_ID);
    edited.extend_from_slice(b"..\\other_mod\r\n");
    fs::write(game_dir.join(ARCHCFG_REL), &edited).unwrap();
    let modified_rel = "el_overlay/globalbundles/globalresources_en.embb";
    fs::write(game_dir.join(modified_rel), b"legacy modified").unwrap();
    let report = restore_mod(&game_dir, &game).unwrap();
    assert_eq!(report.kind, RestoreKind::Legacy);
    assert_eq!(report.outcome, RestoreOutcome::Partial);
    assert!(report.kept_backup);
    assert!(!report.removed_backup);
    assert!(game_dir.join(LEGACY_BACKUP_DIR).exists());
    let mut expected = stock_config(testkit::SOM_GAME_ID);
    expected.extend_from_slice(b"..\\other_mod\r\n");
    assert_eq!(fs::read(game_dir.join(ARCHCFG_REL)).unwrap(), expected);
    assert_eq!(
        fs::read(game_dir.join(modified_rel)).unwrap(),
        b"legacy modified"
    );
    assert!(!game_dir
        .join("el_overlay/interface/bundles/gfx/font_latin.embb")
        .exists());
    let _ = tmp;
}

#[test]
fn legacy_damaged_backup_is_refused() {
    let (tmp, game_dir, game) = legacy_game(testkit::SOM_GAME_ID);
    fs::write(
        game_dir
            .join(LEGACY_BACKUP_DIR)
            .join("files")
            .join(ARCHCFG_REL),
        b"legacy backup corrupted",
    )
    .unwrap();
    let config_before = fs::read(game_dir.join(ARCHCFG_REL)).unwrap();
    let error = restore_mod(&game_dir, &game).unwrap_err();
    assert_eq!(error.code(), "BACKUP_DAMAGED");
    assert_eq!(fs::read(game_dir.join(ARCHCFG_REL)).unwrap(), config_before);
    assert!(game_dir
        .join("el_overlay/globalbundles/globalresources_en.embb")
        .exists());
    assert!(game_dir.join(LEGACY_BACKUP_DIR).exists());
    let _ = tmp;
}

#[test]
fn legacy_archive_mode_detected_and_refused_by_overlay_restore() {
    let (tmp, game_dir, game) = legacy_game(testkit::SOM_GAME_ID);
    let manifest_path = game_dir.join(LEGACY_BACKUP_DIR).join("manifest.json");
    let mut value: serde_json::Value =
        serde_json::from_slice(&fs::read(&manifest_path).unwrap()).unwrap();
    value["mode"] = serde_json::json!("archive");
    fs::write(&manifest_path, serde_json::to_vec_pretty(&value).unwrap()).unwrap();
    let state = detect_install_state(&game_dir, &game, testkit::MOD_ID);
    assert_eq!(state.status, InstallStatus::LegacyInstalled);
    assert_eq!(state.mode, Some(InstallMode::Archive));
    let config_before = fs::read(game_dir.join(ARCHCFG_REL)).unwrap();
    let error = restore_mod(&game_dir, &game).unwrap_err();
    assert_eq!(error.code(), "RESTORE_REFUSED");
    assert_eq!(fs::read(game_dir.join(ARCHCFG_REL)).unwrap(), config_before);
    assert!(game_dir.join(LEGACY_BACKUP_DIR).exists());
    let _ = tmp;
}
