mod common;

use std::fs;

use common::{
    game, som_ltar_archives, temp_paths, test_service, write_catalog_file, PayloadUrlMode,
};
use ellinify_api::dto::{
    CheckItemStatus, GetAppStateOptions, InstallMode, InstallStatus, RestoreKind, RestoreOutcome,
};
use ellinify_core::config::{BACKUP_DIR, LEGACY_BACKUP_DIR, OVERLAY_DIR};
use ellinify_core::testkit;
use ellinify_core::types::InstallMode as CoreInstallMode;

const SOM: &str = testkit::SOM_GAME_ID;
const SOW: &str = testkit::SOW_GAME_ID;

fn has_greek(text: &str) -> bool {
    text.chars()
        .any(|ch| ('\u{0370}'..='\u{03FF}').contains(&ch))
}

#[test]
fn archive_mode_install_check_restore_som() {
    let temp = common::TempDir::new();
    let catalog_file = write_catalog_file(&temp.path().join("catalog"), PayloadUrlMode::LocalFile);
    let paths = temp_paths(temp.path());
    let service = test_service(paths, temp.path(), &catalog_file);

    let game_dir = testkit::make_som_game(temp.path().join("games/som-archive"));
    let originals = som_ltar_archives(&game_dir);
    let stock_config = fs::read(game_dir.join("x64/default.archcfg")).unwrap();
    service
        .set_manual_game_dir(SOM, &game_dir.to_string_lossy())
        .unwrap();

    let mut events = Vec::new();
    let result = service
        .install_mod(SOM, Some(InstallMode::Archive), &mut |event| {
            events.push(event)
        })
        .unwrap();
    assert!(events
        .windows(2)
        .all(|pair| pair[0].percent <= pair[1].percent));
    assert_eq!(
        events.last().unwrap().phase,
        ellinify_api::dto::ProgressPhase::Done
    );
    assert_eq!(events.last().unwrap().percent, 100);
    assert_eq!(result.game_id, SOM);
    assert_eq!(result.version, common::repo_mod_version(SOM));
    assert!(
        result.check.ok,
        "archive check failed: {:?}",
        result.check.items
    );
    assert!(result
        .check
        .items
        .iter()
        .any(|item| item.id == "status" && item.status == CheckItemStatus::Ok));
    assert!(result
        .check
        .items
        .iter()
        .any(|item| item.id.starts_with("archive_entry:")));
    for item in &result.check.items {
        assert!(!item.label_el.is_empty());
        assert!(has_greek(&item.label_el));
    }
    let mod_state = &game(&result.state, SOM).mods[0].install_state;
    assert_eq!(mod_state.status, InstallStatus::Installed);
    assert_eq!(mod_state.mode, Some(InstallMode::Archive));
    assert_eq!(
        mod_state.installed_version.as_deref(),
        Some(common::repo_mod_version(SOM).as_str())
    );
    assert!(mod_state.check.as_ref().is_some_and(|check| check.ok));
    assert_eq!(
        fs::read(game_dir.join("x64/default.archcfg")).unwrap(),
        stock_config
    );
    assert!(!game_dir.join(OVERLAY_DIR).exists());
    for (name, original) in &originals {
        let patched = fs::read(game_dir.join(name)).unwrap();
        assert_ne!(&patched, original, "{name} was not patched");
        ellinify_core::ltar05::read_tables_bytes(&patched).expect("patched archive readable");
    }

    let checked = service.check_mod(SOM).unwrap();
    let mod_state = &game(&checked, SOM).mods[0].install_state;
    assert_eq!(mod_state.status, InstallStatus::Installed);
    assert_eq!(mod_state.mode, Some(InstallMode::Archive));
    assert!(mod_state.check.as_ref().is_some_and(|check| check.ok));

    let restored = service.restore_mod(SOM).unwrap();
    assert_eq!(restored.kind, RestoreKind::App);
    assert_eq!(restored.outcome, RestoreOutcome::Restored);
    assert!(!restored.kept_backup);
    assert!(has_greek(&restored.message_el));
    for (name, original) in &originals {
        assert_eq!(
            &fs::read(game_dir.join(name)).unwrap(),
            original,
            "{name} not byte-identical"
        );
    }
    assert_eq!(
        fs::read(game_dir.join("x64/default.archcfg")).unwrap(),
        stock_config
    );
    assert!(!game_dir.join(BACKUP_DIR).exists());
    assert_eq!(
        game(&restored.state, SOM).mods[0].install_state.status,
        InstallStatus::NotInstalled
    );
}

#[test]
fn legacy_overlay_detect_and_restore_both_games() {
    let temp = common::TempDir::new();
    let catalog_file = write_catalog_file(&temp.path().join("catalog"), PayloadUrlMode::LocalFile);
    let paths = temp_paths(temp.path());
    let service = test_service(paths, temp.path(), &catalog_file);

    for game_id in [SOM, SOW] {
        let (root, stock) = if game_id == SOM {
            (
                testkit::make_som_legacy_installed(temp.path().join("games/som-legacy")),
                testkit::som_stock_archcfg(),
            )
        } else {
            (
                testkit::make_sow_legacy_installed(temp.path().join("games/sow-legacy")),
                testkit::sow_stock_archcfg(),
            )
        };
        service
            .set_manual_game_dir(game_id, &root.to_string_lossy())
            .unwrap();
        let state = service.get_app_state(GetAppStateOptions::default());
        let mod_state = &game(&state, game_id).mods[0].install_state;
        assert_eq!(mod_state.status, InstallStatus::LegacyInstalled);
        assert_eq!(mod_state.installed_version.as_deref(), Some("0.1.0"));
        assert_eq!(mod_state.mode, Some(InstallMode::Overlay));
        assert!(mod_state.check.is_none());
        assert!(mod_state
            .message_el
            .as_deref()
            .is_some_and(|message| has_greek(message) && message.contains("_greek_mod_backup")));

        let checked = service.check_mod(game_id).unwrap();
        assert_eq!(
            game(&checked, game_id).mods[0].install_state.status,
            InstallStatus::LegacyInstalled
        );

        let restored = service.restore_mod(game_id).unwrap();
        assert_eq!(restored.kind, RestoreKind::Legacy);
        assert_eq!(restored.outcome, RestoreOutcome::Restored);
        assert!(!restored.kept_backup);
        assert!(has_greek(&restored.message_el));
        assert_eq!(fs::read(root.join("x64/default.archcfg")).unwrap(), stock);
        assert!(!root.join(OVERLAY_DIR).exists());
        assert!(!root.join(LEGACY_BACKUP_DIR).exists());
        assert_eq!(
            game(&restored.state, game_id).mods[0].install_state.status,
            InstallStatus::NotInstalled
        );
    }
}

#[test]
fn legacy_archive_mode_restore_is_refused_with_code() {
    let temp = common::TempDir::new();
    let catalog_file = write_catalog_file(&temp.path().join("catalog"), PayloadUrlMode::LocalFile);
    let paths = temp_paths(temp.path());
    let service = test_service(paths, temp.path(), &catalog_file);

    let root = testkit::make_som_game(temp.path().join("games/som-legacy-archive"));
    let legacy_dir = root.join(LEGACY_BACKUP_DIR);
    fs::create_dir_all(&legacy_dir).unwrap();
    fs::write(
        legacy_dir.join("manifest.json"),
        r#"{"tool":"shadow-of-mordor-greek","mode":"archive"}"#,
    )
    .unwrap();
    service
        .set_manual_game_dir(SOM, &root.to_string_lossy())
        .unwrap();
    let state = service.get_app_state(GetAppStateOptions::default());
    assert_eq!(
        game(&state, SOM).mods[0].install_state.status,
        InstallStatus::LegacyInstalled
    );
    let err = service.restore_mod(SOM).unwrap_err();
    assert_eq!(err.code, "RESTORE_REFUSED");
    assert!(has_greek(&err.message));
    assert!(legacy_dir.is_dir());

    // Archive mode also refuses when a legacy manifest is present.
    let err = service
        .install_mod(SOM, Some(CoreInstallMode::Archive), &mut |_| {})
        .unwrap_err();
    assert_eq!(err.code, "LEGACY_INSTALL_PRESENT");
}
