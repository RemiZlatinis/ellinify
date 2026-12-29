use std::fs;

use ellinify_core::backup;
use ellinify_core::config::{ARCHCFG_REL, BACKUP_DIR, OVERLAY_DIR};
use ellinify_core::install::{
    check_item_label_el, check_overlay, detect_install_state, install_overlay,
};
use ellinify_core::testkit;
use ellinify_core::types::{
    BuiltGame, CheckItemStatus, InstallMode, InstallStatus, ManifestStatus, RecipeKind,
};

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

fn item_status(report: &ellinify_core::types::CheckReport, id: &str) -> CheckItemStatus {
    report
        .items
        .iter()
        .find(|item| item.id == id)
        .map(|item| item.status)
        .unwrap_or_else(|| panic!("missing check item {id}"))
}

#[test]
fn check_items_ids_labels_and_failure_modes() {
    let fx = fixture();
    let report = check_overlay(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert!(!report.ok);
    let ids: Vec<&str> = report.items.iter().map(|item| item.id.as_str()).collect();
    assert_eq!(
        ids,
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
    for id in &ids {
        assert!(!check_item_label_el(id).is_empty(), "label for {id}");
        let item = report.items.iter().find(|item| item.id == *id).unwrap();
        assert!(item.detail.as_deref().is_some_and(|d| !d.is_empty()));
    }
    assert_eq!(item_status(&report, "manifest"), CheckItemStatus::Fail);
    assert_eq!(item_status(&report, "backup"), CheckItemStatus::Fail);
    assert_eq!(item_status(&report, "overlay_files"), CheckItemStatus::Fail);
    assert_eq!(item_status(&report, "overlay_foreign"), CheckItemStatus::Ok);
    assert_eq!(item_status(&report, "archcfg_line"), CheckItemStatus::Fail);
    assert_eq!(item_status(&report, "archcfg_crlf"), CheckItemStatus::Ok);
    assert_eq!(
        item_status(&report, "archcfg_original_match"),
        CheckItemStatus::Fail
    );
    assert_eq!(
        item_status(&report, "config_matches_manifest"),
        CheckItemStatus::Fail
    );
    assert_eq!(item_status(&report, "style"), CheckItemStatus::Fail);

    let mod_ = fx.game.mods[0].clone();
    install_overlay(&fx.game_dir, &fx.game, &mod_, &fx.payload_dir).unwrap();
    let ok_report = check_overlay(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert!(ok_report.ok);
    for item in &ok_report.items {
        assert_eq!(item.status, CheckItemStatus::Ok, "item {}", item.id);
    }

    // Foreign file in el_overlay
    fs::write(fx.game_dir.join(OVERLAY_DIR).join("extra.bin"), b"x").unwrap();
    let report = check_overlay(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert!(!report.ok);
    assert_eq!(
        item_status(&report, "overlay_foreign"),
        CheckItemStatus::Fail
    );
    fs::remove_file(fx.game_dir.join(OVERLAY_DIR).join("extra.bin")).unwrap();

    // Changed overlay file
    let overlay_file = fx
        .game_dir
        .join("el_overlay/globalbundles/globalresources_en.embb");
    let original = fs::read(&overlay_file).unwrap();
    fs::write(&overlay_file, b"changed").unwrap();
    let report = check_overlay(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert_eq!(item_status(&report, "overlay_files"), CheckItemStatus::Fail);
    assert!(!report.ok);
    fs::write(&overlay_file, &original).unwrap();

    // Duplicate marker line changes config
    let installed = fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap();
    let mut duplicate = installed.clone();
    duplicate.extend_from_slice(b"..\\el_overlay\r\n");
    fs::write(fx.game_dir.join(ARCHCFG_REL), &duplicate).unwrap();
    let report = check_overlay(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert_eq!(item_status(&report, "archcfg_line"), CheckItemStatus::Fail);
    assert_eq!(
        item_status(&report, "config_matches_manifest"),
        CheckItemStatus::Fail
    );

    // LF-only config
    let lf_only: Vec<u8> = installed.windows(2).fold(Vec::new(), |mut acc, pair| {
        if pair == b"\r\n" {
            acc.push(b'\n');
        } else if pair[0] != b'\r' {
            acc.push(pair[0]);
        }
        acc
    });
    fs::write(fx.game_dir.join(ARCHCFG_REL), lf_only).unwrap();
    let report = check_overlay(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert_eq!(item_status(&report, "archcfg_crlf"), CheckItemStatus::Fail);
    assert!(!report.ok);
    fs::write(fx.game_dir.join(ARCHCFG_REL), &installed).unwrap();

    // Tampered backup file
    fs::write(
        fx.game_dir.join(BACKUP_DIR).join("files").join(ARCHCFG_REL),
        b"tampered",
    )
    .unwrap();
    let report = check_overlay(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert_eq!(item_status(&report, "backup"), CheckItemStatus::Fail);
    assert_eq!(
        item_status(&report, "archcfg_original_match"),
        CheckItemStatus::Fail
    );
    let _ = fx.tmp;
}

#[test]
fn detect_state_classifies_all_overlay_statuses() {
    let fx = fixture();
    let fresh_state = detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert_eq!(fresh_state.status, InstallStatus::NotInstalled);
    assert!(fresh_state.check.is_none());
    assert!(fresh_state.message_el.is_some());

    let mod_ = fx.game.mods[0].clone();
    install_overlay(&fx.game_dir, &fx.game, &mod_, &fx.payload_dir).unwrap();

    let installed = detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert_eq!(installed.status, InstallStatus::Installed);
    assert_eq!(installed.installed_mod_id.as_deref(), Some(testkit::MOD_ID));
    assert_eq!(installed.installed_version.as_deref(), Some("0.1.0"));
    assert_eq!(installed.mode, Some(InstallMode::Overlay));
    assert!(installed.installed_at.is_some());
    assert!(installed.check.as_ref().is_some_and(|report| report.ok));

    // Update available
    let mut newer_game = fx.game.clone();
    newer_game.mods[0].version = "0.2.0".parse().unwrap();
    let state = detect_install_state(&fx.game_dir, &newer_game, testkit::MOD_ID);
    assert_eq!(state.status, InstallStatus::UpdateAvailable);
    assert!(state.message_el.is_some());
    assert!(state.check.as_ref().is_some_and(|report| report.ok));

    // Needs repair when config reverts to stock (Steam verify)
    let installed_config = fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap();
    fs::write(fx.game_dir.join(ARCHCFG_REL), testkit::som_stock_archcfg()).unwrap();
    let state = detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert_eq!(state.status, InstallStatus::NeedsRepair);
    assert!(state.check.as_ref().is_some_and(|report| !report.ok));
    fs::write(fx.game_dir.join(ARCHCFG_REL), &installed_config).unwrap();

    // Needs repair when overlay file changed
    let overlay_file = fx
        .game_dir
        .join("el_overlay/globalbundles/globalresources_en.embb");
    let original = fs::read(&overlay_file).unwrap();
    fs::write(&overlay_file, b"changed overlay").unwrap();
    let state = detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert_eq!(state.status, InstallStatus::NeedsRepair);
    fs::write(&overlay_file, &original).unwrap();

    // Interrupted manifest
    let manifest_path = fx.game_dir.join(BACKUP_DIR).join("manifest.json");
    let mut manifest = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR)).unwrap();
    manifest.status = ManifestStatus::Installing;
    backup::save_manifest(&fx.game_dir.join(BACKUP_DIR), &mut manifest).unwrap();
    let state = detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert_eq!(state.status, InstallStatus::Interrupted);
    assert!(state.message_el.is_some());
    manifest.status = ManifestStatus::Installed;
    backup::save_manifest(&fx.game_dir.join(BACKUP_DIR), &mut manifest).unwrap();

    // Backup damaged
    let backup_file = fx.game_dir.join(BACKUP_DIR).join("files").join(ARCHCFG_REL);
    let backup_original = fs::read(&backup_file).unwrap();
    fs::write(&backup_file, b"damaged").unwrap();
    let state = detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert_eq!(state.status, InstallStatus::BackupDamaged);
    assert!(state.check.is_some());
    fs::write(&backup_file, &backup_original).unwrap();

    // Corrupt manifest
    let raw_manifest = fs::read(&manifest_path).unwrap();
    fs::write(&manifest_path, b"{broken").unwrap();
    let state = detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert_eq!(state.status, InstallStatus::BackupDamaged);
    fs::write(&manifest_path, &raw_manifest).unwrap();

    // Unsupported recipe kind (archive manifest viewed by overlay state)
    let mut archive_manifest = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR)).unwrap();
    archive_manifest.recipe_kind = RecipeKind::Archive;
    backup::save_manifest(&fx.game_dir.join(BACKUP_DIR), &mut archive_manifest).unwrap();
    let state = detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert_eq!(state.status, InstallStatus::Unsupported);
    archive_manifest.recipe_kind = RecipeKind::Overlay;
    backup::save_manifest(&fx.game_dir.join(BACKUP_DIR), &mut archive_manifest).unwrap();

    // Unknown mod id
    let state = detect_install_state(&fx.game_dir, &fx.game, "missing-mod");
    assert_eq!(state.status, InstallStatus::Unsupported);
    let _ = fx.tmp;
}

#[test]
fn detect_state_foreign_overlay_and_legacy() {
    let fx = fixture();
    fs::create_dir_all(fx.game_dir.join(OVERLAY_DIR)).unwrap();
    fs::write(fx.game_dir.join(OVERLAY_DIR).join("stray.bin"), b"x").unwrap();
    let state = detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert_eq!(state.status, InstallStatus::ForeignOverlay);
    assert!(state.check.is_none());
    let _ = fx.tmp;

    let tmp = tempfile::tempdir().unwrap();
    let game_dir = testkit::make_som_legacy_installed(tmp.path().join("game"));
    let files = testkit::fixture_payload_files_som();
    let zip_path = testkit::write_payload_zip(tmp.path().join("payload.zip"), &files);
    let game = testkit::som_built_game_with_zip("file:///ignored.zip", &zip_path);
    let state = detect_install_state(&game_dir, &game, testkit::MOD_ID);
    assert_eq!(state.status, InstallStatus::LegacyInstalled);
    assert!(state.check.is_none());
    assert!(state.message_el.is_some());
}

#[test]
fn legacy_manifest_style_is_optional_and_exposed() {
    for style in [None, Some("subtitles")] {
        let tmp = tempfile::tempdir().unwrap();
        let game_dir = testkit::make_som_legacy_installed(tmp.path().join("game"));
        let manifest_path = game_dir.join("_greek_mod_backup/manifest.json");
        let mut manifest: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&manifest_path).unwrap()).unwrap();
        match style {
            Some(value) => manifest["style"] = serde_json::json!(value),
            None => {
                manifest.as_object_mut().unwrap().remove("style");
            }
        }
        fs::write(
            &manifest_path,
            format!("{}\n", serde_json::to_string_pretty(&manifest).unwrap()),
        )
        .unwrap();
        let files = testkit::fixture_payload_files_som();
        let zip_path = testkit::write_payload_zip(tmp.path().join("payload.zip"), &files);
        let game = testkit::som_built_game_with_zip("file:///ignored.zip", &zip_path);
        let state = detect_install_state(&game_dir, &game, testkit::MOD_ID);
        assert_eq!(state.status, InstallStatus::LegacyInstalled);
        assert_eq!(
            state.installed_style.as_deref(),
            Some(style.unwrap_or("full"))
        );
        let legacy = ellinify_core::legacy::detect_legacy(&game_dir)
            .unwrap()
            .expect("legacy install info");
        assert_eq!(legacy.style.as_deref(), Some(style.unwrap_or("full")));
    }
}
