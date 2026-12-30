mod common;

use std::fs;
use std::io::{Read, Seek, SeekFrom, Write};
use std::time::{Duration, SystemTime};

use common::{
    game, som_ltar_archives, temp_paths, test_service, write_catalog_file, PayloadUrlMode,
};
use ellinify_api::dto::{CheckItemStatus, GetAppStateOptions, InstallMode, InstallStatus};
use ellinify_core::testkit;

const SOM: &str = testkit::SOM_GAME_ID;

fn flip_first_byte(path: &std::path::Path, restore_mtime: Option<SystemTime>) -> SystemTime {
    let mut file = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(path)
        .unwrap();
    let old_mtime = fs::metadata(path).unwrap().modified().unwrap();
    let mut first = [0_u8; 1];
    file.read_exact(&mut first).unwrap();
    first[0] ^= 0xFF;
    file.seek(SeekFrom::Start(0)).unwrap();
    file.write_all(&first).unwrap();
    file.sync_all().unwrap();
    file.set_modified(restore_mtime.unwrap_or(old_mtime))
        .unwrap();
    old_mtime
}

#[test]
fn app_state_is_fast_metadata_check_and_check_mod_verifies_with_hash_cache() {
    let temp = common::TempDir::new();
    let catalog_file = write_catalog_file(&temp.path().join("catalog"), PayloadUrlMode::LocalFile);
    let paths = temp_paths(temp.path());
    let cache_path = paths.hash_cache_file();
    let service = test_service(paths, temp.path(), &catalog_file);

    let game_dir = testkit::make_som_game(temp.path().join("games/som-archive"));
    let _originals = som_ltar_archives(&game_dir);
    service
        .set_manual_game_dir(SOM, &game_dir.to_string_lossy())
        .unwrap();
    service
        .install_mod(SOM, Some(InstallMode::Archive), &mut |_event| {})
        .unwrap();

    // Initial state load uses metadata-only detection (no hashing, no cache writes).
    let state = service.get_app_state(GetAppStateOptions::default());
    let mod_state = &game(&state, SOM).mods[0].install_state;
    assert_eq!(mod_state.status, InstallStatus::Installed);
    assert!(mod_state.check.as_ref().is_some_and(|check| check.ok));
    assert!(!cache_path.exists());

    // Explicit check performs full verification and populates the hash cache.
    let checked = service.check_mod(SOM).unwrap();
    let mod_state = &game(&checked, SOM).mods[0].install_state;
    assert_eq!(mod_state.status, InstallStatus::Installed);
    assert!(mod_state.check.as_ref().is_some_and(|check| check.ok));
    assert!(cache_path.is_file());

    // Same-size tamper of a backup file with restored mtime hits the cached digest.
    let backup_archive = game_dir.join("_ellinify_backup/files/ui_assets.arch05");
    let old_mtime = flip_first_byte(&backup_archive, None);
    let cached = service.check_mod(SOM).unwrap();
    assert_eq!(
        game(&cached, SOM).mods[0].install_state.status,
        InstallStatus::Installed
    );

    // Any mtime change invalidates the cache entry and forces re-hashing: tamper is caught.
    fs::OpenOptions::new()
        .write(true)
        .open(&backup_archive)
        .unwrap()
        .set_modified(old_mtime + Duration::from_secs(2))
        .unwrap();
    let rehashed = service.check_mod(SOM).unwrap();
    let mod_state = &game(&rehashed, SOM).mods[0].install_state;
    assert_eq!(mod_state.status, InstallStatus::BackupDamaged);
    let check = mod_state.check.as_ref().unwrap();
    assert!(!check.ok);
    assert!(check
        .items
        .iter()
        .any(|item| item.id == "backup" && item.status == CheckItemStatus::Fail));

    // Fast state load relies on metadata: same-size backup tamper is not visible.
    let state = service.get_app_state(GetAppStateOptions::default());
    assert_eq!(
        game(&state, SOM).mods[0].install_state.status,
        InstallStatus::Installed
    );

    // A size mismatch in a live archive is caught by the fast state load.
    let live_archive = game_dir.join("ui_assets.arch05");
    let mut bytes = fs::read(&live_archive).unwrap();
    bytes.push(b'X');
    fs::write(&live_archive, bytes).unwrap();
    let state = service.get_app_state(GetAppStateOptions::default());
    assert_eq!(
        game(&state, SOM).mods[0].install_state.status,
        InstallStatus::NeedsRepair
    );
}

#[test]
fn update_without_explicit_mode_preserves_archive_install_mode() {
    let temp = common::TempDir::new();
    let catalog_file = write_catalog_file(&temp.path().join("catalog"), PayloadUrlMode::LocalFile);
    let paths = temp_paths(temp.path());
    let service = test_service(paths, temp.path(), &catalog_file);
    let game_dir = testkit::make_som_game(temp.path().join("games/som-archive-update"));
    let _originals = som_ltar_archives(&game_dir);
    service
        .set_manual_game_dir(SOM, &game_dir.to_string_lossy())
        .unwrap();
    service
        .install_mod(SOM, Some(InstallMode::Archive), &mut |_event| {})
        .unwrap();

    // Simulate an older installed archive version waiting for an update.
    let manifest_path = game_dir.join("_ellinify_backup/manifest.json");
    let mut manifest: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(&manifest_path).unwrap()).unwrap();
    manifest["mod_version"] = serde_json::json!("0.1.0");
    fs::write(
        &manifest_path,
        serde_json::to_string_pretty(&manifest).unwrap(),
    )
    .unwrap();
    let before = service.get_app_state(GetAppStateOptions::default());
    assert_eq!(
        game(&before, SOM).mods[0].install_state.status,
        InstallStatus::UpdateAvailable
    );

    // No explicit mode (as sent by library/game-page update buttons): keep archive mode.
    let expected_version = common::repo_mod_version(SOM);
    let result = service.install_mod(SOM, None, &mut |_event| {}).unwrap();
    assert_eq!(result.version, expected_version);
    let mod_state = &game(&result.state, SOM).mods[0].install_state;
    assert_eq!(mod_state.status, InstallStatus::Installed);
    assert_eq!(mod_state.mode, Some(InstallMode::Archive));
    assert_eq!(
        mod_state.installed_version.as_deref(),
        Some(expected_version.as_str())
    );
    assert!(result.check.ok, "check items: {:?}", result.check.items);
    let after_manifest: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(&manifest_path).unwrap()).unwrap();
    assert_eq!(after_manifest["mod_version"], expected_version);
}
