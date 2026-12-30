use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use ellinify_core::backup;
use ellinify_core::config::{ARCHCFG_REL, BACKUP_DIR, OVERLAY_DIR};
use ellinify_core::install::{
    check_overlay, detect_install_state, install_overlay, install_overlay_with_options,
    InstallOptions, InstallOutcome, InstallStage,
};
use ellinify_core::testkit;
use ellinify_core::types::{
    BuiltGame, BuiltMod, CheckItemStatus, InstallMode, InstallStatus, ManifestStatus,
};
use tempfile::TempDir;

struct Fixture {
    tmp: TempDir,
    game_dir: PathBuf,
    game: BuiltGame,
    mod_: BuiltMod,
    payload_dir: PathBuf,
    files: Vec<(String, Vec<u8>)>,
}

fn fixture_for(game_id: &str) -> Fixture {
    let tmp = tempfile::tempdir().unwrap();
    let (game_dir, game, files) = if game_id == testkit::SOW_GAME_ID {
        let game_dir = testkit::make_sow_game(tmp.path().join("game"));
        let files = testkit::fixture_payload_files_sow();
        let zip_path = testkit::write_payload_zip(tmp.path().join("payload.zip"), &files);
        let game = testkit::sow_built_game_with_zip("file:///ignored.zip", &zip_path);
        (game_dir, game, files)
    } else {
        let game_dir = testkit::make_som_game(tmp.path().join("game"));
        let files = testkit::fixture_payload_files_som();
        let zip_path = testkit::write_payload_zip(tmp.path().join("payload.zip"), &files);
        let game = testkit::som_built_game_with_zip("file:///ignored.zip", &zip_path);
        (game_dir, game, files)
    };
    let mod_ = game.mods[0].clone();
    let payload_dir = testkit::write_fixture_payload_dir(tmp.path().join("staging"), &files);
    Fixture {
        tmp,
        game_dir,
        game,
        mod_,
        payload_dir,
        files,
    }
}

fn payload_bytes<'a>(files: &'a [(String, Vec<u8>)], name: &str) -> &'a [u8] {
    &files
        .iter()
        .find(|(file, _)| file == name)
        .expect("fixture payload exists")
        .1
}

#[derive(Debug, PartialEq, Eq)]
enum TreeEntry {
    Dir,
    File(Vec<u8>),
}

fn snapshot(root: &Path) -> BTreeMap<String, TreeEntry> {
    let mut entries = BTreeMap::new();
    fn visit(root: &Path, dir: &Path, entries: &mut BTreeMap<String, TreeEntry>) {
        for entry in fs::read_dir(dir).unwrap() {
            let entry = entry.unwrap();
            let path = entry.path();
            let rel = path
                .strip_prefix(root)
                .unwrap()
                .to_string_lossy()
                .replace('\\', "/");
            let metadata = fs::symlink_metadata(&path).unwrap();
            if metadata.file_type().is_dir() {
                entries.insert(rel, TreeEntry::Dir);
                visit(root, &path, entries);
            } else if metadata.file_type().is_file() {
                entries.insert(rel, TreeEntry::File(fs::read(&path).unwrap()));
            } else {
                entries.insert(rel, TreeEntry::Dir);
            }
        }
    }
    visit(root, root, &mut entries);
    entries
}

fn build_updated_mod(game_id: &str, version: &str, files: &[(String, Vec<u8>)]) -> BuiltMod {
    let base = if game_id == testkit::SOW_GAME_ID {
        testkit::sow_source_mod()
    } else {
        testkit::som_source_mod()
    };
    let zip_tmp = tempfile::NamedTempFile::new().unwrap();
    testkit::write_payload_zip(zip_tmp.path(), files);
    let spec = testkit::build_payload_spec("file:///updated.zip", zip_tmp.path(), files);
    let mut updated = testkit::built_mod_from_source(&base, spec);
    updated.version = version.parse().unwrap();
    updated
}

#[test]
fn fresh_install_som_writes_files_config_and_backup() {
    let fx = fixture_for(testkit::SOM_GAME_ID);
    let stock = testkit::som_stock_archcfg();
    let report = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    assert_eq!(report.outcome, InstallOutcome::Installed);
    assert!(report.changed);
    assert_eq!(report.game_id, testkit::SOM_GAME_ID);
    assert_eq!(report.mod_id, testkit::MOD_ID);
    assert_eq!(report.version, "0.1.0");
    assert_eq!(report.mode, InstallMode::Overlay);
    assert_eq!(report.installed_path, fx.game_dir);
    assert_eq!(report.files_written.len(), 2);
    assert!(report.check.ok);
    assert_eq!(report.check.items.len(), 9);
    for item in &report.check.items {
        assert_eq!(item.status, CheckItemStatus::Ok, "item {}", item.id);
    }

    for (payload, dest) in testkit::SOM_OVERLAY_FILES {
        let written = fs::read(fx.game_dir.join(dest)).unwrap();
        assert_eq!(written, payload_bytes(&fx.files, payload));
    }
    assert_eq!(
        fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(),
        testkit::som_installed_archcfg()
    );

    let backup_dir = fx.game_dir.join(BACKUP_DIR);
    let manifest = backup::load_manifest(&backup_dir).unwrap();
    assert_eq!(manifest.tool, "ellinify");
    assert_eq!(manifest.status, ManifestStatus::Installed);
    assert_eq!(manifest.mod_version, "0.1.0");
    assert_eq!(
        manifest.recipe_kind,
        ellinify_core::types::RecipeKind::Overlay
    );
    assert_eq!(manifest.backed_up.len(), 1);
    assert_eq!(manifest.created.len(), 2);
    assert_eq!(manifest.payloads.len(), 2);
    let backup_bytes = fs::read(backup_dir.join(&manifest.backed_up[0].backup)).unwrap();
    assert_eq!(backup_bytes, stock);
    let archcfg = manifest.archcfg.as_ref().unwrap();
    assert_eq!(archcfg.original_sha256, testkit::sha256_hex(&stock));
    assert_eq!(
        archcfg.installed_sha256,
        testkit::sha256_hex(&testkit::som_installed_archcfg())
    );
    for created in &manifest.created {
        let expected_payload = testkit::SOM_OVERLAY_FILES
            .iter()
            .find(|(_, dest)| *dest == created.path)
            .map(|(payload, _)| *payload)
            .unwrap();
        let bytes = payload_bytes(&fx.files, expected_payload);
        assert_eq!(created.payload, expected_payload);
        assert_eq!(created.sha256, testkit::sha256_hex(bytes));
        assert_eq!(created.size, bytes.len() as u64);
    }

    let check = check_overlay(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert!(check.ok);
    let ids: Vec<&str> = check.items.iter().map(|item| item.id.as_str()).collect();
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
    for item in &check.items {
        assert_eq!(item.status, CheckItemStatus::Ok, "item {}", item.id);
        assert!(item.detail.as_deref().is_some_and(|d| !d.is_empty()));
    }
    let _ = fx.tmp;
}

#[test]
fn fresh_install_sow_matches_installed_layout() {
    let fx = fixture_for(testkit::SOW_GAME_ID);
    let stock = testkit::sow_stock_archcfg();
    let report = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    assert_eq!(report.outcome, InstallOutcome::Installed);
    assert!(report.check.ok);
    assert_eq!(report.files_written.len(), 4);
    for (payload, dest) in testkit::SOW_OVERLAY_FILES {
        assert_eq!(
            fs::read(fx.game_dir.join(dest)).unwrap(),
            payload_bytes(&fx.files, payload)
        );
    }
    assert_eq!(
        fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(),
        testkit::sow_installed_archcfg()
    );
    let manifest = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR)).unwrap();
    assert_eq!(manifest.created.len(), 4);
    assert_eq!(
        fs::read(
            fx.game_dir
                .join(BACKUP_DIR)
                .join(&manifest.backed_up[0].backup)
        )
        .unwrap(),
        stock
    );
    assert_eq!(
        detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID).status,
        InstallStatus::Installed
    );
    let _ = fx.tmp;
}

#[test]
fn preflight_failures_leave_game_tree_untouched() {
    // Missing archcfg
    let fx = fixture_for(testkit::SOM_GAME_ID);
    fs::remove_file(fx.game_dir.join(ARCHCFG_REL)).unwrap();
    let before = snapshot(&fx.game_dir);
    let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "CONFIG_ARCHCFG_MISSING");
    assert_eq!(snapshot(&fx.game_dir), before);

    // LF-only config
    let fx = fixture_for(testkit::SOM_GAME_ID);
    fs::write(
        fx.game_dir.join(ARCHCFG_REL),
        b"..\\Game\n..\\HotChunk.Arch06\n",
    )
    .unwrap();
    let before = snapshot(&fx.game_dir);
    let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "CONFIG_INVALID_CRLF");
    assert_eq!(snapshot(&fx.game_dir), before);

    // Foreign file in el_overlay
    let fx = fixture_for(testkit::SOM_GAME_ID);
    fs::create_dir_all(fx.game_dir.join(OVERLAY_DIR)).unwrap();
    fs::write(fx.game_dir.join(OVERLAY_DIR).join("foreign.bin"), b"x").unwrap();
    let before = snapshot(&fx.game_dir);
    let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "OVERLAY_FOREIGN_FILES");
    assert_eq!(snapshot(&fx.game_dir), before);

    // Preexisting recipe destination with unknown content
    let fx = fixture_for(testkit::SOM_GAME_ID);
    let dest = fx
        .game_dir
        .join("el_overlay/globalbundles/globalresources_en.embb");
    fs::create_dir_all(dest.parent().unwrap()).unwrap();
    fs::write(&dest, b"not ours").unwrap();
    let before = snapshot(&fx.game_dir);
    let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "OVERLAY_FOREIGN_FILES");
    assert_eq!(snapshot(&fx.game_dir), before);

    // Existing legacy installation
    let tmp = tempfile::tempdir().unwrap();
    let game_dir = testkit::make_som_legacy_installed(tmp.path().join("game"));
    let files = testkit::fixture_payload_files_som();
    let zip_path = testkit::write_payload_zip(tmp.path().join("payload.zip"), &files);
    let game = testkit::som_built_game_with_zip("file:///ignored.zip", &zip_path);
    let payload_dir = testkit::write_fixture_payload_dir(tmp.path().join("staging"), &files);
    let before = snapshot(&game_dir);
    let error = install_overlay(&game_dir, &game, &game.mods[0], &payload_dir).unwrap_err();
    assert_eq!(error.code(), "LEGACY_INSTALL_PRESENT");
    assert_eq!(snapshot(&game_dir), before);

    // Corrupt manifest
    let fx = fixture_for(testkit::SOM_GAME_ID);
    fs::create_dir_all(fx.game_dir.join(BACKUP_DIR)).unwrap();
    fs::write(
        fx.game_dir.join(BACKUP_DIR).join("manifest.json"),
        b"{broken",
    )
    .unwrap();
    let before = snapshot(&fx.game_dir);
    let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "BACKUP_DAMAGED");
    assert_eq!(snapshot(&fx.game_dir), before);

    // Damaged backup file
    let fx = fixture_for(testkit::SOM_GAME_ID);
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    fs::write(
        fx.game_dir.join(BACKUP_DIR).join("files").join(ARCHCFG_REL),
        b"damaged",
    )
    .unwrap();
    let before = snapshot(&fx.game_dir);
    let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "BACKUP_DAMAGED");
    assert_eq!(snapshot(&fx.game_dir), before);

    // Payload file missing
    let fx = fixture_for(testkit::SOM_GAME_ID);
    fs::remove_file(fx.payload_dir.join("font_latin.embb")).unwrap();
    let before = snapshot(&fx.game_dir);
    let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_EXTRACT_FAILED");
    assert_eq!(snapshot(&fx.game_dir), before);

    // Payload file hash mismatch
    let fx = fixture_for(testkit::SOM_GAME_ID);
    let original = fs::read(fx.payload_dir.join("font_latin.embb")).unwrap();
    let mut corrupt = original.clone();
    corrupt[0] ^= 0x01;
    fs::write(fx.payload_dir.join("font_latin.embb"), &corrupt).unwrap();
    let before = snapshot(&fx.game_dir);
    let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_HASH_MISMATCH");
    assert_eq!(snapshot(&fx.game_dir), before);
}

#[cfg(unix)]
#[test]
fn preflight_read_only_game_dir_is_refused() {
    use std::os::unix::fs::PermissionsExt;
    let fx = fixture_for(testkit::SOM_GAME_ID);
    fs::set_permissions(&fx.game_dir, fs::Permissions::from_mode(0o555)).unwrap();
    let before = snapshot(&fx.game_dir);
    let result = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir);
    fs::set_permissions(&fx.game_dir, fs::Permissions::from_mode(0o755)).unwrap();
    let error = result.unwrap_err();
    assert_eq!(error.code(), "GAME_DIR_NOT_WRITABLE");
    assert_eq!(snapshot(&fx.game_dir), before);
}

#[test]
fn reinstall_is_idempotent() {
    let fx = fixture_for(testkit::SOM_GAME_ID);
    let first = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    assert_eq!(first.outcome, InstallOutcome::Installed);
    let before = snapshot(&fx.game_dir);
    let second = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    assert_eq!(second.outcome, InstallOutcome::Unchanged);
    assert!(!second.changed);
    assert!(second.files_written.is_empty());
    assert!(second.check.ok);
    assert_eq!(snapshot(&fx.game_dir), before);
}

#[test]
fn update_preserves_pristine_backup_and_updates_files() {
    let fx = fixture_for(testkit::SOM_GAME_ID);
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let stock = testkit::som_stock_archcfg();
    let backup_path = fx.game_dir.join(BACKUP_DIR).join("files").join(ARCHCFG_REL);

    let mut new_files = fx.files.clone();
    for (name, bytes) in &mut new_files {
        if name == "globalresources_en.embb" {
            *bytes = b"ELLINIFY-UPDATED-v0.2.0-globalresources\n".to_vec();
        }
    }
    let updated_mod = build_updated_mod(testkit::SOM_GAME_ID, "0.2.0", &new_files);
    let updated_payload_dir =
        testkit::write_fixture_payload_dir(fx.tmp.path().join("staging-v2"), &new_files);

    let report =
        install_overlay(&fx.game_dir, &fx.game, &updated_mod, &updated_payload_dir).unwrap();
    assert_eq!(report.outcome, InstallOutcome::Updated);
    assert_eq!(report.version, "0.2.0");
    assert!(report.check.ok);
    assert_eq!(
        fs::read(
            fx.game_dir
                .join("el_overlay/globalbundles/globalresources_en.embb")
        )
        .unwrap(),
        payload_bytes(&new_files, "globalresources_en.embb")
    );
    assert_eq!(fs::read(&backup_path).unwrap(), stock);
    let manifest = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR)).unwrap();
    assert_eq!(manifest.mod_version, "0.2.0");
    assert_eq!(
        manifest.archcfg.as_ref().unwrap().original_sha256,
        testkit::sha256_hex(&stock)
    );
    assert_eq!(
        manifest.created[0].sha256,
        testkit::sha256_hex(payload_bytes(&new_files, "globalresources_en.embb"))
    );

    let before = snapshot(&fx.game_dir);
    let again =
        install_overlay(&fx.game_dir, &fx.game, &updated_mod, &updated_payload_dir).unwrap();
    assert_eq!(again.outcome, InstallOutcome::Unchanged);
    assert_eq!(snapshot(&fx.game_dir), before);
}

#[test]
fn update_removes_unmodified_stale_files_and_reports_modified_ones() {
    let fx = fixture_for(testkit::SOM_GAME_ID);
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();

    // New version drops the font_latin.embb overlay file.
    let new_files = vec![(
        "globalresources_en.embb".to_string(),
        b"ELLINIFY-UPDATED-STALE-globalresources\n".to_vec(),
    )];
    let mut updated_mod = build_updated_mod(testkit::SOM_GAME_ID, "0.3.0", &new_files);
    for style in &mut updated_mod.recipe.styles {
        style
            .files
            .retain(|file| file.payload_file != "font_latin.embb");
    }
    let updated_payload_dir =
        testkit::write_fixture_payload_dir(fx.tmp.path().join("staging-stale"), &new_files);
    let stale_dest = fx
        .game_dir
        .join("el_overlay/interface/bundles/gfx/font_latin.embb");

    let report =
        install_overlay(&fx.game_dir, &fx.game, &updated_mod, &updated_payload_dir).unwrap();
    assert_eq!(report.outcome, InstallOutcome::Updated);
    assert!(report
        .files_removed
        .contains(&"el_overlay/interface/bundles/gfx/font_latin.embb".to_string()));
    assert!(!stale_dest.exists());
    assert!(report.check.ok);
    let manifest = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR)).unwrap();
    assert_eq!(manifest.created.len(), 1);

    // Restore old layout, then modify the stale file before updating again.
    let fx2 = fixture_for(testkit::SOM_GAME_ID);
    install_overlay(&fx2.game_dir, &fx2.game, &fx2.mod_, &fx2.payload_dir).unwrap();
    let stale_dest2 = fx2
        .game_dir
        .join("el_overlay/interface/bundles/gfx/font_latin.embb");
    fs::write(&stale_dest2, b"user modified stale file").unwrap();
    let report2 =
        install_overlay(&fx2.game_dir, &fx2.game, &updated_mod, &updated_payload_dir).unwrap();
    assert_eq!(report2.outcome, InstallOutcome::Updated);
    assert!(report2
        .files_kept
        .contains(&"el_overlay/interface/bundles/gfx/font_latin.embb".to_string()));
    assert_eq!(fs::read(&stale_dest2).unwrap(), b"user modified stale file");
    let _ = fx.tmp;
}

#[test]
fn repair_after_config_reverted_and_after_overlay_damage() {
    let fx = fixture_for(testkit::SOM_GAME_ID);
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let installed_config = testkit::som_installed_archcfg();
    let stock = testkit::som_stock_archcfg();
    let backup_path = fx.game_dir.join(BACKUP_DIR).join("files").join(ARCHCFG_REL);

    // Simulate Steam verify resetting default.archcfg to the stock file.
    fs::write(fx.game_dir.join(ARCHCFG_REL), &stock).unwrap();
    let state = detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert_eq!(state.status, InstallStatus::NeedsRepair);
    let check = check_overlay(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert!(!check.ok);
    let report = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    assert_eq!(report.outcome, InstallOutcome::Repaired);
    assert!(report.check.ok);
    assert_eq!(
        fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(),
        installed_config
    );
    assert_eq!(fs::read(&backup_path).unwrap(), stock);

    // Deleted overlay file.
    let dest = fx
        .game_dir
        .join("el_overlay/globalbundles/globalresources_en.embb");
    fs::remove_file(&dest).unwrap();
    assert_eq!(
        detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID).status,
        InstallStatus::NeedsRepair
    );
    let report = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    assert_eq!(report.outcome, InstallOutcome::Repaired);
    assert!(report.check.ok);
    assert_eq!(
        fs::read(&dest).unwrap(),
        payload_bytes(&fx.files, "globalresources_en.embb")
    );

    // Corrupted (changed) overlay file.
    fs::write(&dest, b"corrupted overlay bytes").unwrap();
    let state = detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert_eq!(state.status, InstallStatus::NeedsRepair);
    let check = check_overlay(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert!(!check.ok);
    let report = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    assert_eq!(report.outcome, InstallOutcome::Repaired);
    assert!(report.check.ok);
    assert_eq!(
        fs::read(&dest).unwrap(),
        payload_bytes(&fx.files, "globalresources_en.embb")
    );
    assert_eq!(fs::read(&backup_path).unwrap(), stock);
}

#[test]
fn rollback_after_injected_failure_at_each_fresh_install_stage() {
    let stages = [
        InstallStage::AfterBackup,
        InstallStage::AfterFirstOverlayWrite,
        InstallStage::AfterOverlayWrites,
        InstallStage::AfterConfigWrite,
        InstallStage::BeforeFinalize,
        InstallStage::AfterFinalize,
    ];
    for stage in stages {
        let fx = fixture_for(testkit::SOM_GAME_ID);
        let before = snapshot(&fx.game_dir);
        let options = InstallOptions {
            test_fail_stage: Some(stage),
        };
        let error = install_overlay_with_options(
            &fx.game_dir,
            &fx.game,
            &fx.mod_,
            &fx.payload_dir,
            &options,
        )
        .unwrap_err();
        assert_eq!(error.code(), "INSTALL_FAILED", "stage {stage:?}");
        assert_eq!(
            snapshot(&fx.game_dir),
            before,
            "stage {stage:?} left changes"
        );
        assert_eq!(
            detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID).status,
            InstallStatus::NotInstalled,
            "stage {stage:?}"
        );
    }
}

#[test]
fn rollback_after_injected_failure_during_update_restores_old_install() {
    let stages = [
        InstallStage::AfterBackup,
        InstallStage::AfterFirstOverlayWrite,
        InstallStage::AfterOverlayWrites,
        InstallStage::BeforeFinalize,
        InstallStage::AfterFinalize,
    ];
    for stage in stages {
        let fx = fixture_for(testkit::SOM_GAME_ID);
        install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
        let baseline = snapshot(&fx.game_dir);
        let mut new_files = fx.files.clone();
        for (name, bytes) in &mut new_files {
            if name == "globalresources_en.embb" {
                *bytes = b"ELLINIFY-UPDATED-ROLLBACK-globalresources\n".to_vec();
            }
        }
        let updated_mod = build_updated_mod(testkit::SOM_GAME_ID, "0.2.0", &new_files);
        let updated_payload_dir =
            testkit::write_fixture_payload_dir(fx.tmp.path().join("staging-v2"), &new_files);
        let options = InstallOptions {
            test_fail_stage: Some(stage),
        };
        let error = install_overlay_with_options(
            &fx.game_dir,
            &fx.game,
            &updated_mod,
            &updated_payload_dir,
            &options,
        )
        .unwrap_err();
        assert_eq!(error.code(), "INSTALL_FAILED", "stage {stage:?}");
        assert_eq!(
            snapshot(&fx.game_dir),
            baseline,
            "stage {stage:?} left changes"
        );
        let manifest = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR)).unwrap();
        assert_eq!(manifest.status, ManifestStatus::Installed);
        assert_eq!(manifest.mod_version, "0.1.0");
        assert!(check_overlay(&fx.game_dir, &fx.game, testkit::MOD_ID).ok);
    }
}

#[test]
fn rollback_failure_leaves_interrupted_manifest() {
    let fx = fixture_for(testkit::SOM_GAME_ID);
    // Create an installing manifest (as a crashed install would leave behind).
    fs::create_dir_all(fx.game_dir.join(BACKUP_DIR).join("files/x64")).unwrap();
    let stock = testkit::som_stock_archcfg();
    fs::write(
        fx.game_dir
            .join(BACKUP_DIR)
            .join("files/x64/default.archcfg"),
        &stock,
    )
    .unwrap();
    let mut raw: ellinify_core::types::BackupManifest = serde_json::from_value(serde_json::json!({
        "manifest_version": 1,
        "tool": "ellinify",
        "app_version": "0.1.0",
        "game_id": testkit::SOM_GAME_ID,
        "mod_id": testkit::MOD_ID,
        "mod_version": "0.1.0",
        "recipe_kind": "overlay",
        "status": "installing",
        "created_at": "2026-12-29T00:00:00Z",
        "updated_at": "2026-12-29T00:00:00Z",
        "game_dir": fx.game_dir.display().to_string(),
        "archcfg": {
            "path": ARCHCFG_REL,
            "line": "..\\el_overlay",
            "original_sha256": testkit::sha256_hex(&stock),
            "original_size": stock.len(),
            "installed_sha256": testkit::sha256_hex(&testkit::som_installed_archcfg()),
            "installed_size": testkit::som_installed_archcfg().len(),
            "strategy": "append_end"
        },
        "backed_up": [{
            "path": ARCHCFG_REL,
            "backup": "files/x64/default.archcfg",
            "sha256": testkit::sha256_hex(&stock),
            "size": stock.len()
        }],
        "payloads": {},
        "created": [],
        "archives": [],
        "loose": []
    }))
    .unwrap();
    raw.updated_at = raw.created_at;
    backup::save_manifest(&fx.game_dir.join(BACKUP_DIR), &mut raw).unwrap();
    let state = detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID);
    assert_eq!(state.status, InstallStatus::Interrupted);
    let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "INSTALL_INTERRUPTED");
    let _ = fx.tmp;
}

fn style_overlay_files(game_id: &str, style: &str) -> &'static [(&'static str, &'static str)] {
    match (game_id, style) {
        (testkit::SOM_GAME_ID, "full") => testkit::SOM_OVERLAY_FILES,
        (testkit::SOM_GAME_ID, "subtitles") => testkit::SOM_SUBTITLES_OVERLAY_FILES,
        (testkit::SOW_GAME_ID, "full") => testkit::SOW_OVERLAY_FILES,
        (testkit::SOW_GAME_ID, "subtitles") => testkit::SOW_SUBTITLES_OVERLAY_FILES,
        other => panic!("unexpected game/style {other:?}"),
    }
}

fn check_item_status(report: &ellinify_core::types::CheckReport, id: &str) -> CheckItemStatus {
    report
        .items
        .iter()
        .find(|item| item.id == id)
        .unwrap_or_else(|| panic!("missing check item {id}"))
        .status
}

#[test]
fn fresh_install_supports_both_styles_for_both_games() {
    for game_id in [testkit::SOM_GAME_ID, testkit::SOW_GAME_ID] {
        for style in ["full", "subtitles"] {
            let fx = fixture_for(game_id);
            let report = ellinify_core::install::install_overlay_with_style(
                &fx.game_dir,
                &fx.game,
                &fx.mod_,
                &fx.payload_dir,
                Some(style),
            )
            .unwrap();
            assert!(report.check.ok, "{game_id}/{style}: {:?}", report.check);
            assert_eq!(
                check_item_status(&report.check, "style"),
                CheckItemStatus::Ok
            );
            let manifest = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR)).unwrap();
            assert_eq!(manifest.style.as_deref(), Some(style));
            for (payload, dest) in style_overlay_files(game_id, style) {
                assert_eq!(
                    fs::read(fx.game_dir.join(dest)).unwrap(),
                    payload_bytes(&fx.files, payload),
                    "{game_id}/{style}: {dest}"
                );
            }
            let state = detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID);
            assert_eq!(state.status, InstallStatus::Installed);
            assert_eq!(state.installed_style.as_deref(), Some(style));

            let other = if style == "full" { "subtitles" } else { "full" };
            let mismatch = check_overlay(&fx.game_dir, &fx.game, testkit::MOD_ID);
            assert!(
                mismatch.ok,
                "check without explicit style verifies installed style"
            );
            let mismatch = ellinify_core::install::check_overlay_with_style(
                &fx.game_dir,
                &fx.game,
                testkit::MOD_ID,
                Some(other),
            );
            assert!(!mismatch.ok);
            assert_eq!(check_item_status(&mismatch, "style"), CheckItemStatus::Fail);
        }
    }
}

#[test]
fn style_switch_full_subtitles_restores_byte_identical_for_both_games() {
    for game_id in [testkit::SOM_GAME_ID, testkit::SOW_GAME_ID] {
        let fx = fixture_for(game_id);
        let stock = if game_id == testkit::SOM_GAME_ID {
            testkit::som_stock_archcfg()
        } else {
            testkit::sow_stock_archcfg()
        };
        ellinify_core::install::install_overlay_with_style(
            &fx.game_dir,
            &fx.game,
            &fx.mod_,
            &fx.payload_dir,
            Some("full"),
        )
        .unwrap();
        let backup_path = fx.game_dir.join(BACKUP_DIR).join("files").join(ARCHCFG_REL);
        let pristine = fs::read(&backup_path).unwrap();
        assert_eq!(pristine, stock);
        let created_at = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR))
            .unwrap()
            .created_at;

        let switched = ellinify_core::install::install_overlay_with_style(
            &fx.game_dir,
            &fx.game,
            &fx.mod_,
            &fx.payload_dir,
            Some("subtitles"),
        )
        .unwrap();
        assert_eq!(switched.outcome, InstallOutcome::Updated);
        assert!(switched.check.ok);
        let manifest = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR)).unwrap();
        assert_eq!(manifest.style.as_deref(), Some("subtitles"));
        assert_eq!(manifest.created_at, created_at);
        assert_eq!(fs::read(&backup_path).unwrap(), stock);
        for (payload, dest) in style_overlay_files(game_id, "subtitles") {
            assert_eq!(
                fs::read(fx.game_dir.join(dest)).unwrap(),
                payload_bytes(&fx.files, payload)
            );
        }
        assert_eq!(
            detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID)
                .installed_style
                .as_deref(),
            Some("subtitles")
        );

        let switched_back = ellinify_core::install::install_overlay_with_style(
            &fx.game_dir,
            &fx.game,
            &fx.mod_,
            &fx.payload_dir,
            Some("full"),
        )
        .unwrap();
        assert_eq!(switched_back.outcome, InstallOutcome::Updated);
        assert!(switched_back.check.ok);
        let manifest = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR)).unwrap();
        assert_eq!(manifest.style.as_deref(), Some("full"));
        for (payload, dest) in style_overlay_files(game_id, "full") {
            assert_eq!(
                fs::read(fx.game_dir.join(dest)).unwrap(),
                payload_bytes(&fx.files, payload)
            );
        }
        assert_eq!(fs::read(&backup_path).unwrap(), stock);

        let restored = ellinify_core::install::restore_overlay(&fx.game_dir, &fx.game).unwrap();
        assert_eq!(
            restored.outcome,
            ellinify_core::types::RestoreOutcome::Restored
        );
        let installed_config = if game_id == testkit::SOM_GAME_ID {
            testkit::som_stock_archcfg()
        } else {
            testkit::sow_stock_archcfg()
        };
        assert_eq!(
            fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(),
            installed_config
        );
        assert!(!fx.game_dir.join(OVERLAY_DIR).exists());
        assert!(!fx.game_dir.join(BACKUP_DIR).exists());
    }
}

#[test]
fn update_preserves_installed_style_unless_explicitly_changed() {
    let fx = fixture_for(testkit::SOM_GAME_ID);
    ellinify_core::install::install_overlay_with_style(
        &fx.game_dir,
        &fx.game,
        &fx.mod_,
        &fx.payload_dir,
        Some("subtitles"),
    )
    .unwrap();
    let mut new_files = fx.files.clone();
    for (name, bytes) in &mut new_files {
        if name == "globalresources_en.subtitles.embb" {
            *bytes = b"ELLINIFY-UPDATED-subtitles\n".to_vec();
        }
    }
    let updated_mod = build_updated_mod(testkit::SOM_GAME_ID, "0.2.0", &new_files);
    let updated_payload_dir =
        testkit::write_fixture_payload_dir(fx.tmp.path().join("staging-v2"), &new_files);
    let report =
        install_overlay(&fx.game_dir, &fx.game, &updated_mod, &updated_payload_dir).unwrap();
    assert_eq!(report.outcome, InstallOutcome::Updated);
    assert!(report.check.ok);
    let manifest = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR)).unwrap();
    assert_eq!(manifest.style.as_deref(), Some("subtitles"));
    assert_eq!(manifest.mod_version, "0.2.0");
    assert_eq!(
        fs::read(
            fx.game_dir
                .join("el_overlay/globalbundles/globalresources_en.embb")
        )
        .unwrap(),
        payload_bytes(&new_files, "globalresources_en.subtitles.embb")
    );

    let unknown = ellinify_core::install::install_overlay_with_style(
        &fx.game_dir,
        &fx.game,
        &updated_mod,
        &updated_payload_dir,
        Some("no-such-style"),
    )
    .unwrap_err();
    assert_eq!(unknown.code(), "MOD_STYLE_UNKNOWN");
}

#[test]
fn installs_with_crlf_config_missing_final_newline() {
    let cases: [(&str, &[u8], &[u8]); 3] = [
        (
            testkit::SOM_GAME_ID,
            b"..\\global.arch05\r\n..\\Game",
            b"..\\global.arch05\r\n..\\Game\r\n..\\el_overlay\r\n",
        ),
        (
            testkit::SOW_GAME_ID,
            b"..\\Game\r\n..\\HotChunk.Arch06",
            b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\el_overlay\r\n",
        ),
        (
            testkit::SOW_GAME_ID,
            b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\HighMip.Arch06",
            b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\el_overlay\r\n..\\HighMip.Arch06",
        ),
    ];
    for (game_id, stock, expected) in cases {
        let fx = fixture_for(game_id);
        testkit::write_archcfg(&fx.game_dir, stock);
        let report = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir)
            .unwrap_or_else(|error| panic!("{game_id} {:?}: {error:?}", stock));
        assert_eq!(report.outcome, InstallOutcome::Installed);
        assert!(report.check.ok, "{game_id}: {:?}", report.check);
        assert_eq!(fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(), expected);
        let state = detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID);
        assert_eq!(state.status, InstallStatus::Installed, "{game_id}");
        assert!(state.check.is_some_and(|check| check.ok));
        let restored = ellinify_core::install::restore_overlay(&fx.game_dir, &fx.game).unwrap();
        assert_eq!(
            restored.outcome,
            ellinify_core::types::RestoreOutcome::Restored
        );
        assert_eq!(fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(), stock);
    }
}
