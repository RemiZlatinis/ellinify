mod common;

use std::fs;

use common::{game, temp_paths, test_service, write_catalog_file, PayloadUrlMode};
use ellinify_api::dto::{
    CatalogSource, CheckItemStatus, DetectionSource, GetAppStateOptions, InstallLocationStatus,
    InstallMode, InstallStatus, KnownPathKind, RestoreKind, RestoreOutcome,
};
use ellinify_core::config::{BACKUP_DIR, OVERLAY_DIR, SUBTITLE_EL};
use ellinify_core::testkit;

const SOM: &str = testkit::SOM_GAME_ID;
const SOW: &str = testkit::SOW_GAME_ID;

fn has_greek(text: &str) -> bool {
    text.chars()
        .any(|ch| ('\u{0370}'..='\u{03FF}').contains(&ch))
}

#[test]
fn local_catalog_state_manual_override_and_open_paths() {
    let temp = common::TempDir::new();
    let catalog_file = write_catalog_file(&temp.path().join("catalog"), PayloadUrlMode::LocalFile);
    let paths = temp_paths(temp.path());
    let service = test_service(paths.clone(), temp.path(), &catalog_file);

    let state = service.get_app_state(GetAppStateOptions::default());
    assert_eq!(state.catalog.source, CatalogSource::Remote);
    assert_eq!(state.catalog.error, None);
    assert!(!state.catalog.stale);
    assert!(state.catalog.fetched_at.is_some());
    let refreshed = service.refresh_catalog().unwrap();
    assert_eq!(refreshed.games.len(), 2);
    assert_eq!(refreshed.catalog.source, CatalogSource::Remote);
    assert_eq!(state.app.name, "Ellinify");
    assert_eq!(state.app.version, "0.1.8");
    assert_eq!(state.app.subtitle_el, SUBTITLE_EL);
    assert_eq!(
        state.app.platform,
        ellinify_core::types::Platform::current().unwrap()
    );
    assert_eq!(state.app.catalog_url, catalog_file.to_string_lossy());
    assert_eq!(state.games.len(), 2);
    assert_eq!(state.games[0].id, SOM);
    assert_eq!(state.games[1].id, SOW);

    let som_version = common::repo_mod_version(SOM);
    let som = game(&state, SOM);
    assert_eq!(som.install.status, InstallLocationStatus::NotFound);
    assert!(som.install.active.is_none());
    assert!(som.install.detections.is_empty());
    assert_eq!(som.mods.len(), 1);
    let som_mod = &som.mods[0];
    assert_eq!(som_mod.summary.id, "greek-el");
    assert_eq!(som_mod.summary.name_el, "Ελληνικά (Κείμενο)");
    assert_eq!(som_mod.summary.version, som_version);
    assert_eq!(som_mod.summary.size_bytes, common::repo_payload_size(SOM));
    assert_eq!(
        som_mod.summary.released_at,
        common::repo_mod_released_at(SOM)
    );
    assert!(som_mod.summary.supports_archive_mode);
    assert!(!som_mod.summary.notes_el.is_empty());
    assert_eq!(som_mod.summary.changelog_el[0].version, som_version);
    assert_eq!(
        som_mod.summary.changelog_el[0].date,
        common::repo_mod_released_at(SOM)
    );
    assert!(!som_mod.summary.changelog_el[0].items_el.is_empty());
    assert_eq!(som_mod.install_state.status, InstallStatus::NotInstalled);
    assert_eq!(som_mod.install_state.check, None);
    assert_eq!(som_mod.install_state.installed_mod_id, None);

    let sow = game(&state, SOW);
    assert!(!sow.mods[0].summary.supports_archive_mode);
    assert_eq!(
        sow.mods[0].summary.size_bytes,
        common::repo_payload_size(SOW)
    );

    let err = service
        .set_manual_game_dir("unknown-game", "/tmp/nope")
        .unwrap_err();
    assert_eq!(err.code, "GAME_UNKNOWN");
    assert!(has_greek(&err.message));

    let invalid_dir = temp.path().join("not-a-game");
    fs::create_dir_all(&invalid_dir).unwrap();
    let err = service
        .set_manual_game_dir(SOM, &invalid_dir.to_string_lossy())
        .unwrap_err();
    assert_eq!(err.code, "GAME_DIR_INVALID");
    assert!(has_greek(&err.message));
    assert!(!err.retryable);
    assert_eq!(service.settings_snapshot().manual_game_dir(SOM), None);

    let som_dir = testkit::make_som_game(temp.path().join("games/som"));
    let som_dir_expected = normalized_path_display(&som_dir);
    let state = service
        .set_manual_game_dir(SOM, &som_dir.to_string_lossy())
        .unwrap();
    let som = game(&state, SOM);
    assert_eq!(som.install.status, InstallLocationStatus::Ok);
    assert_eq!(
        som.install.manual_path.as_deref(),
        Some(som_dir_expected.as_str())
    );
    let active = som.install.active.as_ref().expect("manual active");
    assert_eq!(active.source, DetectionSource::Manual);
    assert!(active.valid);
    assert_eq!(active.path, som_dir_expected);

    let state = service.clear_manual_game_dir(SOM);
    assert_eq!(
        game(&state, SOM).install.status,
        InstallLocationStatus::NotFound
    );
    assert_eq!(game(&state, SOM).install.manual_path, None);

    let config_path = service
        .open_known_path(KnownPathKind::ConfigDir, None)
        .unwrap();
    assert_eq!(config_path, paths.config_dir);
    assert!(config_path.is_dir());
    let logs_path = service
        .open_known_path(KnownPathKind::LogsDir, None)
        .unwrap();
    assert_eq!(logs_path, paths.log_dir);
    assert!(logs_path.is_dir());
    let cache_path = service
        .open_known_path(KnownPathKind::CacheDir, None)
        .unwrap();
    assert_eq!(cache_path, paths.cache_dir);
    assert!(cache_path.is_dir());

    let err = service
        .open_known_path(KnownPathKind::GameDir, Some(SOM))
        .unwrap_err();
    assert_eq!(err.code, "OPEN_PATH_FAILED");

    service
        .set_manual_game_dir(SOM, &som_dir.to_string_lossy())
        .unwrap();
    let resolved_game = service
        .open_known_path(KnownPathKind::GameDir, Some(SOM))
        .unwrap();
    assert_eq!(
        resolved_game.to_string_lossy(),
        normalized_path_display(&som_dir)
    );
    let err = service
        .open_known_path(KnownPathKind::BackupDir, Some(SOM))
        .unwrap_err();
    assert_eq!(err.code, "OPEN_PATH_FAILED");
    let err = service
        .open_known_path(KnownPathKind::GameDir, None)
        .unwrap_err();
    assert_eq!(err.code, "OPEN_PATH_FAILED");

    // Fresh service reads persisted manual override from settings.
    let reloaded = test_service(paths, temp.path(), &catalog_file);
    let state = reloaded.get_app_state(GetAppStateOptions::default());
    assert_eq!(game(&state, SOM).install.status, InstallLocationStatus::Ok);
}

fn lf_only(bytes: &[u8]) -> Vec<u8> {
    bytes.windows(2).fold(Vec::new(), |mut acc, pair| {
        if pair == b"\r\n" {
            acc.push(b'\n');
        } else if pair[0] != b'\r' {
            acc.push(pair[0]);
        }
        acc
    })
}

#[test]
fn overlay_install_check_reinstall_restore_both_games() {
    let temp = common::TempDir::new();
    let catalog_file = write_catalog_file(&temp.path().join("catalog"), PayloadUrlMode::LocalFile);
    let paths = temp_paths(temp.path());
    let service = test_service(paths, temp.path(), &catalog_file);

    for game_id in [SOM, SOW] {
        let expected_size = common::repo_payload_size(game_id);
        let expected_version = common::repo_mod_version(game_id);
        let (game_dir, stock, installed_config, overlay_files) = if game_id == SOM {
            (
                testkit::make_som_game(temp.path().join("games/som")),
                testkit::som_stock_archcfg(),
                testkit::som_installed_archcfg(),
                testkit::SOM_OVERLAY_FILES,
            )
        } else {
            (
                testkit::make_sow_game(temp.path().join("games/sow")),
                testkit::sow_stock_archcfg(),
                testkit::sow_installed_archcfg(),
                testkit::SOW_OVERLAY_FILES,
            )
        };
        service
            .set_manual_game_dir(game_id, &game_dir.to_string_lossy())
            .unwrap();

        let mut events = Vec::new();
        let result = service
            .install_mod(game_id, None, &mut |event| events.push(event))
            .unwrap();
        assert!(!events.is_empty(), "{game_id}: no progress events");
        assert!(events
            .windows(2)
            .all(|pair| pair[0].percent <= pair[1].percent));
        assert!(events.iter().all(|event| event.percent <= 100));
        assert!(events.iter().all(|event| event.game_id == game_id));
        assert!(events.iter().all(|event| has_greek(&event.message_el)));
        let last = events.last().unwrap();
        assert_eq!(last.phase, ellinify_api::dto::ProgressPhase::Done);
        assert_eq!(last.percent, 100);
        let phases: Vec<_> = events.iter().map(|event| event.phase).collect();
        for expected_phase in [
            ellinify_api::dto::ProgressPhase::Preparing,
            ellinify_api::dto::ProgressPhase::Downloading,
            ellinify_api::dto::ProgressPhase::Verifying,
            ellinify_api::dto::ProgressPhase::Extracting,
            ellinify_api::dto::ProgressPhase::Installing,
            ellinify_api::dto::ProgressPhase::Finalizing,
            ellinify_api::dto::ProgressPhase::Done,
        ] {
            assert!(
                phases.contains(&expected_phase),
                "{game_id}: missing {expected_phase:?}"
            );
        }
        assert!(events.iter().any(|event| {
            event.phase == ellinify_api::dto::ProgressPhase::Downloading
                && event.downloaded_bytes.is_some()
                && event.total_bytes == Some(expected_size)
        }));

        assert_eq!(result.game_id, game_id);
        assert_eq!(result.mod_id, "greek-el");
        assert_eq!(result.version, expected_version);
        assert_eq!(result.installed_path, normalized_path_display(&game_dir));
        assert!(result.check.ok);
        assert_eq!(result.check.items.len(), 9);
        for item in &result.check.items {
            assert_eq!(
                item.status,
                CheckItemStatus::Ok,
                "{game_id}: item {}",
                item.id
            );
            assert!(!item.label_el.is_empty());
            assert!(has_greek(&item.label_el));
            assert!(item
                .detail_el
                .as_deref()
                .is_some_and(|detail| !detail.is_empty()));
        }
        let mod_state = &game(&result.state, game_id).mods[0].install_state;
        assert_eq!(mod_state.status, InstallStatus::Installed);
        assert_eq!(mod_state.installed_mod_id.as_deref(), Some("greek-el"));
        assert_eq!(
            mod_state.installed_version.as_deref(),
            Some(expected_version.as_str())
        );
        assert!(mod_state.installed_at.is_some());
        assert_eq!(mod_state.mode, Some(InstallMode::Overlay));
        assert_eq!(mod_state.installed_style.as_deref(), Some("full"));
        assert!(mod_state.check.as_ref().is_some_and(|check| check.ok));

        assert_eq!(
            fs::read(game_dir.join("x64/default.archcfg")).unwrap(),
            installed_config
        );
        for (_, dest) in overlay_files {
            assert!(game_dir.join(dest).is_file(), "{game_id}: missing {dest}");
        }
        assert!(game_dir.join(BACKUP_DIR).is_dir());
        let manifest_before: serde_json::Value = serde_json::from_str(
            &fs::read_to_string(game_dir.join(BACKUP_DIR).join("manifest.json")).unwrap(),
        )
        .unwrap();
        let created_at = manifest_before["created_at"].clone();
        assert!(created_at.is_string());

        let checked = service.check_mod(game_id).unwrap();
        let mod_state = &game(&checked, game_id).mods[0].install_state;
        assert_eq!(mod_state.status, InstallStatus::Installed);
        assert!(mod_state.check.as_ref().is_some_and(|check| check.ok));

        let backup_path = service
            .open_known_path(KnownPathKind::BackupDir, Some(game_id))
            .unwrap();
        assert_eq!(
            backup_path.to_string_lossy(),
            normalized_path_display(&game_dir.join(BACKUP_DIR))
        );
        assert!(backup_path.is_dir());

        // Reinstall is idempotent and emits done 100 again.
        let mut reinstall_events = Vec::new();
        let again = service
            .install_mod(game_id, None, &mut |event| reinstall_events.push(event))
            .unwrap();
        assert!(again.check.ok);
        assert_eq!(
            reinstall_events.last().unwrap().phase,
            ellinify_api::dto::ProgressPhase::Done
        );
        assert_eq!(reinstall_events.last().unwrap().percent, 100);
        assert!(reinstall_events
            .windows(2)
            .all(|pair| pair[0].percent <= pair[1].percent));
        assert_eq!(
            fs::read(game_dir.join("x64/default.archcfg")).unwrap(),
            installed_config
        );
        let manifest_after: serde_json::Value = serde_json::from_str(
            &fs::read_to_string(game_dir.join(BACKUP_DIR).join("manifest.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(manifest_after["created_at"], created_at);

        let restored = service.restore_mod(game_id).unwrap();
        assert_eq!(restored.game_id, game_id);
        assert_eq!(restored.kind, RestoreKind::App);
        assert_eq!(restored.outcome, RestoreOutcome::Restored);
        assert!(!restored.kept_backup);
        assert!(!restored.message_el.is_empty());
        assert!(has_greek(&restored.message_el));
        assert_eq!(
            fs::read(game_dir.join("x64/default.archcfg")).unwrap(),
            stock
        );
        assert!(!game_dir.join(OVERLAY_DIR).exists());
        assert!(!game_dir.join(BACKUP_DIR).exists());
        let mod_state = &game(&restored.state, game_id).mods[0].install_state;
        assert_eq!(mod_state.status, InstallStatus::NotInstalled);
        assert_eq!(mod_state.check, None);
        assert_eq!(mod_state.mode, None);

        let nothing = service.restore_mod(game_id).unwrap();
        assert_eq!(nothing.kind, RestoreKind::None);
        assert_eq!(nothing.outcome, RestoreOutcome::NothingToRestore);
        assert!(!nothing.kept_backup);
        assert!(has_greek(&nothing.message_el));
        assert_eq!(
            game(&nothing.state, game_id).mods[0].install_state.status,
            InstallStatus::NotInstalled
        );
    }
}

#[test]
fn install_errors_map_to_codes_and_emit_failed_progress() {
    let temp = common::TempDir::new();
    let catalog_file = write_catalog_file(&temp.path().join("catalog"), PayloadUrlMode::LocalFile);
    let paths = temp_paths(temp.path());
    let service = test_service(paths, temp.path(), &catalog_file);

    let err = service
        .install_mod("unknown-game", None, &mut |_| {})
        .unwrap_err();
    assert_eq!(err.code, "GAME_UNKNOWN");
    assert!(has_greek(&err.message));

    let err = service.install_mod(SOM, None, &mut |_| {}).unwrap_err();
    assert_eq!(err.code, "GAME_DIR_INVALID");

    let som_dir = testkit::make_som_game(temp.path().join("games/som-errors"));
    service
        .set_manual_game_dir(SOM, &som_dir.to_string_lossy())
        .unwrap();

    // LF-only config -> CONFIG_INVALID_CRLF, emits failed progress.
    fs::write(
        som_dir.join("x64/default.archcfg"),
        lf_only(&testkit::som_stock_archcfg()),
    )
    .unwrap();
    let mut events = Vec::new();
    let err = service
        .install_mod(SOM, None, &mut |event| events.push(event))
        .unwrap_err();
    assert_eq!(err.code, "CONFIG_INVALID_CRLF");
    assert!(has_greek(&err.message));
    assert!(!err.retryable);
    assert_eq!(
        events.first().unwrap().phase,
        ellinify_api::dto::ProgressPhase::Preparing
    );
    assert_eq!(
        events.last().unwrap().phase,
        ellinify_api::dto::ProgressPhase::Failed
    );
    assert!(events
        .windows(2)
        .all(|pair| pair[0].percent <= pair[1].percent));
    assert!(!som_dir.join(BACKUP_DIR).exists());
    assert!(!som_dir.join(OVERLAY_DIR).exists());

    // Restore stock config and add a foreign overlay file.
    fs::write(
        som_dir.join("x64/default.archcfg"),
        testkit::som_stock_archcfg(),
    )
    .unwrap();
    fs::create_dir_all(som_dir.join(OVERLAY_DIR)).unwrap();
    fs::write(som_dir.join(OVERLAY_DIR).join("foreign.bin"), b"foreign").unwrap();
    let mut events = Vec::new();
    let err = service
        .install_mod(SOM, None, &mut |event| events.push(event))
        .unwrap_err();
    assert_eq!(err.code, "OVERLAY_FOREIGN_FILES");
    assert!(has_greek(&err.message));
    assert_eq!(
        events.last().unwrap().phase,
        ellinify_api::dto::ProgressPhase::Failed
    );
    assert_eq!(
        fs::read(som_dir.join(OVERLAY_DIR).join("foreign.bin")).unwrap(),
        b"foreign"
    );
    fs::remove_dir_all(som_dir.join(OVERLAY_DIR)).unwrap();

    // Legacy backup directory blocks fresh install.
    fs::create_dir_all(som_dir.join("_greek_mod_backup")).unwrap();
    let err = service.install_mod(SOM, None, &mut |_| {}).unwrap_err();
    assert_eq!(err.code, "LEGACY_INSTALL_PRESENT");
    fs::remove_dir_all(som_dir.join("_greek_mod_backup")).unwrap();

    // Missing archcfg.
    let som_missing = testkit::make_som_game(temp.path().join("games/som-missing-cfg"));
    fs::remove_file(som_missing.join("x64/default.archcfg")).unwrap();
    service
        .set_manual_game_dir(SOM, &som_missing.to_string_lossy())
        .unwrap();
    let err = service.install_mod(SOM, None, &mut |_| {}).unwrap_err();
    assert_eq!(err.code, "CONFIG_ARCHCFG_MISSING");
    assert!(has_greek(&err.message));

    // Archive mode unavailable for SoW.
    let sow_dir = testkit::make_sow_game(temp.path().join("games/sow-errors"));
    service
        .set_manual_game_dir(SOW, &sow_dir.to_string_lossy())
        .unwrap();
    let mut events = Vec::new();
    let err = service
        .install_mod(SOW, Some(InstallMode::Archive), &mut |event| {
            events.push(event)
        })
        .unwrap_err();
    assert_eq!(err.code, "ARCHIVE_MODE_UNAVAILABLE");
    assert!(has_greek(&err.message));
    assert_eq!(
        game(&service.get_app_state(GetAppStateOptions::default()), SOW).mods[0]
            .install_state
            .status,
        InstallStatus::NotInstalled
    );
}

#[test]
fn partial_restore_maps_outcome_keeps_backup_and_preserves_other_edits() {
    let temp = common::TempDir::new();
    let catalog_file = write_catalog_file(&temp.path().join("catalog"), PayloadUrlMode::LocalFile);
    let paths = temp_paths(temp.path());
    let service = test_service(paths, temp.path(), &catalog_file);
    let game_dir = testkit::make_som_game(temp.path().join("games/som-partial"));
    service
        .set_manual_game_dir(SOM, &game_dir.to_string_lossy())
        .unwrap();
    service.install_mod(SOM, None, &mut |_| {}).unwrap();
    let installed = fs::read(game_dir.join("x64/default.archcfg")).unwrap();
    let mut edited = installed.clone();
    edited.extend_from_slice(b"..\\custom\r\n".as_slice());
    fs::write(game_dir.join("x64/default.archcfg"), &edited).unwrap();

    let restored = service.restore_mod(SOM).unwrap();
    assert_eq!(restored.kind, RestoreKind::App);
    assert_eq!(restored.outcome, RestoreOutcome::Partial);
    assert!(restored.kept_backup);
    assert!(has_greek(&restored.message_el));
    let mut expected = testkit::som_stock_archcfg();
    expected.extend_from_slice(b"..\\custom\r\n");
    assert_eq!(
        fs::read(game_dir.join("x64/default.archcfg")).unwrap(),
        expected
    );
    assert!(game_dir.join(BACKUP_DIR).is_dir());
    assert_eq!(
        game(&restored.state, SOM).mods[0].install_state.status,
        InstallStatus::NeedsRepair
    );
}

#[test]
fn app_service_is_send_and_sync() {
    fn assert_send_sync<T: Send + Sync>() {}
    assert_send_sync::<ellinify_api::service::AppService>();
    assert_send_sync::<ellinify_api::errors::ApiError>();
}

#[test]
fn install_style_selection_switch_and_unknown_style_error() {
    let temp = common::TempDir::new();
    let catalog_file = write_catalog_file(&temp.path().join("catalog"), PayloadUrlMode::LocalFile);
    let paths = temp_paths(temp.path());
    let service = test_service(paths, temp.path(), &catalog_file);
    let game_dir = testkit::make_som_game(temp.path().join("games/som-style"));
    service
        .set_manual_game_dir(SOM, &game_dir.to_string_lossy())
        .unwrap();

    let state = service.get_app_state(GetAppStateOptions::default());
    let styles = &game(&state, SOM).mods[0].summary.styles;
    assert_eq!(styles.len(), 2);
    assert_eq!(styles[0].id, "full");
    assert_eq!(styles[1].id, "subtitles");
    assert!(has_greek(&styles[0].name_el));
    assert!(has_greek(&styles[0].description_el));
    assert!(has_greek(&styles[1].name_el));
    assert!(has_greek(&styles[1].description_el));

    let result = service
        .install_mod_with_style(SOM, None, Some("subtitles"), &mut |_| {})
        .unwrap();
    assert!(result.check.ok);
    let mod_state = &game(&result.state, SOM).mods[0].install_state;
    assert_eq!(mod_state.status, InstallStatus::Installed);
    assert_eq!(mod_state.installed_style.as_deref(), Some("subtitles"));
    let manifest: serde_json::Value = serde_json::from_str(
        &fs::read_to_string(game_dir.join(BACKUP_DIR).join("manifest.json")).unwrap(),
    )
    .unwrap();
    assert_eq!(manifest["style"], "subtitles");

    let switched = service
        .install_mod_with_style(SOM, None, Some("full"), &mut |_| {})
        .unwrap();
    assert!(switched.check.ok);
    assert_eq!(
        game(&switched.state, SOM).mods[0]
            .install_state
            .installed_style
            .as_deref(),
        Some("full")
    );
    let manifest: serde_json::Value = serde_json::from_str(
        &fs::read_to_string(game_dir.join(BACKUP_DIR).join("manifest.json")).unwrap(),
    )
    .unwrap();
    assert_eq!(manifest["style"], "full");

    let mut events = Vec::new();
    let err = service
        .install_mod_with_style(SOM, None, Some("no-such-style"), &mut |event| {
            events.push(event)
        })
        .unwrap_err();
    assert_eq!(err.code, "MOD_STYLE_UNKNOWN");
    assert!(has_greek(&err.message));
    assert!(!err.retryable);
    assert!(events.is_empty());
}

fn normalized_path_display(path: &std::path::Path) -> String {
    let canonical = std::fs::canonicalize(path).unwrap();
    let text = canonical.to_string_lossy().into_owned();
    text.strip_prefix(r"\\?\").unwrap_or(&text).to_string()
}
