use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use ellinify_core::backup;
use ellinify_core::config::{ARCHCFG_REL, BACKUP_DIR, OVERLAY_DIR};
use ellinify_core::install::{
    detect_install_state, install_overlay, install_overlay_with_options,
    install_overlay_with_style, restore_mod, ConfigRestoreAction, InstallOptions, InstallOutcome,
    InstallStage,
};
use ellinify_core::testkit;
use ellinify_core::types::{BuiltGame, BuiltMod, InstallStatus, ManifestStatus, RestoreOutcome};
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
    Other,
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
                entries.insert(rel, TreeEntry::Other);
            }
        }
    }
    visit(root, root, &mut entries);
    entries
}

fn backup_original_bytes(game_dir: &Path) -> Vec<u8> {
    let backup_dir = backup::backup_dir(game_dir);
    let manifest = backup::load_manifest(&backup_dir).unwrap();
    let rel = manifest.backed_up[0].backup.clone();
    fs::read(backup_dir.join(rel)).unwrap()
}

fn superseded_entries(game_dir: &Path) -> Vec<String> {
    let mut out = Vec::new();
    for entry in fs::read_dir(game_dir).unwrap() {
        let name = entry.unwrap().file_name().to_string_lossy().into_owned();
        if name.starts_with("_ellinify_backup.superseded-") {
            out.push(name);
        }
    }
    out.sort();
    out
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

fn contains_marker(bytes: &[u8]) -> bool {
    bytes.split(|byte| *byte == b'\n').any(|line| {
        let trimmed = line.strip_suffix(b"\r").unwrap_or(line);
        trimmed.eq_ignore_ascii_case(b"..\\el_overlay")
            || trimmed.eq_ignore_ascii_case(b"../el_overlay")
    })
}

fn marker_count(bytes: &[u8]) -> usize {
    bytes
        .split(|byte| *byte == b'\n')
        .filter(|line| {
            let trimmed = line.strip_suffix(b"\r").unwrap_or(line);
            trimmed.eq_ignore_ascii_case(b"..\\el_overlay")
                || trimmed.eq_ignore_ascii_case(b"../el_overlay")
        })
        .count()
}

/// Reinstalling after the user edited default.archcfg must adopt the edited
/// config (marker stripped) as the new restore baseline, keep the edit, and
/// not leak a superseded backup directory into the game folder.
#[test]
fn reinstall_after_user_edit_supersedes_baseline_without_marker_or_leaks() {
    for game_id in [testkit::SOM_GAME_ID, testkit::SOW_GAME_ID] {
        let fx = fixture_for(game_id);
        install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();

        let mut edited = fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap();
        edited.extend_from_slice(b"..\\other_mod\r\n");
        fs::write(fx.game_dir.join(ARCHCFG_REL), &edited).unwrap();

        let report = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
        assert!(report.check.ok, "{game_id}: {:?}", report.check);

        let config = fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap();
        assert!(
            config
                .windows(b"other_mod".len())
                .any(|w| w == b"other_mod"),
            "{game_id}"
        );
        assert_eq!(marker_count(&config), 1, "{game_id}");

        let baseline = backup_original_bytes(&fx.game_dir);
        assert!(
            !contains_marker(&baseline),
            "{game_id}: baseline has marker"
        );
        assert!(
            baseline.windows(9).any(|w| w == b"other_mod"),
            "{game_id}: baseline lost user edit"
        );
        assert_eq!(
            superseded_entries(&fx.game_dir),
            Vec::<String>::new(),
            "{game_id}: superseded backup leaked"
        );

        let restored = restore_mod(&fx.game_dir, &fx.game).unwrap();
        assert_eq!(restored.outcome, RestoreOutcome::Restored, "{game_id}");
        let after = fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap();
        assert_eq!(after, baseline, "{game_id}");
        assert!(!contains_marker(&after), "{game_id}");
        assert!(!fx.game_dir.join(OVERLAY_DIR).exists(), "{game_id}");
        assert!(!fx.game_dir.join(BACKUP_DIR).exists(), "{game_id}");
        let _ = fx.tmp;
    }
}

/// If the only post-install config change is marker duplication/movement,
/// stripping markers yields the pristine original: reinstall must keep the
/// pristine backup instead of superseding it.
#[test]
fn reinstall_after_marker_only_change_keeps_pristine_backup() {
    let fx = fixture_for(testkit::SOM_GAME_ID);
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let stock = testkit::som_stock_archcfg();

    let mut edited = fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap();
    edited.extend_from_slice(b"..\\el_overlay\r\n");
    fs::write(fx.game_dir.join(ARCHCFG_REL), &edited).unwrap();

    let report = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    assert_eq!(report.outcome, InstallOutcome::Repaired);
    assert!(report.check.ok);
    assert_eq!(backup_original_bytes(&fx.game_dir), stock);
    let manifest = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR)).unwrap();
    assert_eq!(
        manifest.archcfg.as_ref().unwrap().original_sha256,
        testkit::sha256_hex(&stock)
    );
    assert_eq!(superseded_entries(&fx.game_dir), Vec::<String>::new());
    assert_eq!(
        fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(),
        testkit::som_installed_archcfg()
    );
    let _ = fx.tmp;
}

/// A failed superseding update must roll back to the exact pre-attempt tree,
/// including the previous backup directory and the user-edited config.
#[test]
fn rollback_superseding_update_failure_restores_baseline_tree() {
    for stage in [InstallStage::AfterConfigWrite, InstallStage::AfterFinalize] {
        let fx = fixture_for(testkit::SOM_GAME_ID);
        install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
        let mut edited = fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap();
        edited.extend_from_slice(b"..\\other_mod\r\n");
        fs::write(fx.game_dir.join(ARCHCFG_REL), &edited).unwrap();
        let baseline = snapshot(&fx.game_dir);

        let mut new_files = fx.files.clone();
        for (name, bytes) in &mut new_files {
            if name == "globalresources_en.embb" {
                *bytes = b"ELLINIFY-SUPERSEDE-FAIL-globalresources\n".to_vec();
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
        assert_eq!(snapshot(&fx.game_dir), baseline, "stage {stage:?}");
        assert_eq!(superseded_entries(&fx.game_dir), Vec::<String>::new());
        let manifest = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR)).unwrap();
        assert_eq!(manifest.status, ManifestStatus::Installed);
        assert_eq!(manifest.mod_version, "0.1.0");
        // Baseline tree had a user-edited config, so its state is NeedsRepair;
        // rollback must return to exactly that state, not to Installed.
        assert_eq!(
            detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID).status,
            InstallStatus::NeedsRepair
        );
    }
}

/// Rollback of an update that removes a stale overlay file must recreate the
/// removed file with its previous bytes.
#[test]
fn rollback_update_with_removal_failure_restores_removed_file() {
    // Removals run after overlay writes and this update does not change the
    // config bytes, so fail after removals (BeforeFinalize) and after the
    // manifest finalize (AfterFinalize).
    for stage in [InstallStage::BeforeFinalize, InstallStage::AfterFinalize] {
        let fx = fixture_for(testkit::SOM_GAME_ID);
        install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
        let baseline = snapshot(&fx.game_dir);

        let new_files = vec![(
            "globalresources_en.embb".to_string(),
            b"ELLINIFY-REMOVAL-ROLLBACK-globalresources\n".to_vec(),
        )];
        let mut updated_mod = build_updated_mod(testkit::SOM_GAME_ID, "0.3.0", &new_files);
        for style in &mut updated_mod.recipe.styles {
            style
                .files
                .retain(|file| file.payload_file != "font_latin.embb");
        }
        let updated_payload_dir =
            testkit::write_fixture_payload_dir(fx.tmp.path().join("staging-v3"), &new_files);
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
        assert_eq!(snapshot(&fx.game_dir), baseline, "stage {stage:?}");
        let manifest = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR)).unwrap();
        assert_eq!(manifest.mod_version, "0.1.0");
        assert_eq!(manifest.created.len(), 2);
    }
}

/// A crashed fresh install (manifest still `installing`, config written, only
/// part of the overlay written) refuses a new install but restore recovers
/// the pristine config and removes the partial overlay.
#[test]
fn interrupted_fresh_install_restore_cleans_partial_overlay() {
    let fx = fixture_for(testkit::SOM_GAME_ID);
    let stock = testkit::som_stock_archcfg();
    let installed = testkit::som_installed_archcfg();

    fs::create_dir_all(fx.game_dir.join(BACKUP_DIR).join("files/x64")).unwrap();
    fs::write(
        fx.game_dir
            .join(BACKUP_DIR)
            .join("files/x64/default.archcfg"),
        &stock,
    )
    .unwrap();
    let created: Vec<serde_json::Value> = testkit::SOM_OVERLAY_FILES
        .iter()
        .map(|(payload, dest)| {
            let bytes = payload_bytes(&fx.files, payload);
            serde_json::json!({
                "path": dest,
                "payload": payload,
                "sha256": testkit::sha256_hex(bytes),
                "size": bytes.len(),
            })
        })
        .collect();
    let mut manifest: ellinify_core::types::BackupManifest =
        serde_json::from_value(serde_json::json!({
            "manifest_version": 1,
            "tool": "ellinify",
            "app_version": "0.1.0",
            "game_id": testkit::SOM_GAME_ID,
            "mod_id": testkit::MOD_ID,
            "mod_version": "0.1.0",
            "recipe_kind": "overlay",
            "style": "full",
            "status": "installing",
            "created_at": "2026-12-29T00:00:00Z",
            "updated_at": "2026-12-29T00:00:00Z",
            "game_dir": fx.game_dir.display().to_string(),
            "archcfg": {
                "path": ARCHCFG_REL,
                "line": "..\\el_overlay",
                "original_sha256": testkit::sha256_hex(&stock),
                "original_size": stock.len(),
                "installed_sha256": testkit::sha256_hex(&installed),
                "installed_size": installed.len(),
                "strategy": "append_end"
            },
            "backed_up": [{
                "path": ARCHCFG_REL,
                "backup": "files/x64/default.archcfg",
                "sha256": testkit::sha256_hex(&stock),
                "size": stock.len()
            }],
            "payloads": {},
            "created": created,
            "archives": [],
            "loose": []
        }))
        .unwrap();
    backup::save_manifest(&fx.game_dir.join(BACKUP_DIR), &mut manifest).unwrap();

    // Partial overlay: config written, first file written, second missing.
    fs::write(fx.game_dir.join(ARCHCFG_REL), &installed).unwrap();
    let partial_dest = fx
        .game_dir
        .join("el_overlay/globalbundles/globalresources_en.embb");
    fs::create_dir_all(partial_dest.parent().unwrap()).unwrap();
    fs::write(
        &partial_dest,
        payload_bytes(&fx.files, "globalresources_en.embb"),
    )
    .unwrap();

    assert_eq!(
        detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID).status,
        InstallStatus::Interrupted
    );
    let before = snapshot(&fx.game_dir);
    let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "INSTALL_INTERRUPTED");
    assert_eq!(snapshot(&fx.game_dir), before);

    let report = restore_mod(&fx.game_dir, &fx.game).unwrap();
    assert_eq!(report.outcome, RestoreOutcome::Restored);
    assert_eq!(report.config_action, ConfigRestoreAction::RestoredOriginal);
    assert_eq!(fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(), stock);
    assert!(!partial_dest.exists());
    assert!(!fx.game_dir.join(OVERLAY_DIR).exists());
    assert!(!fx.game_dir.join(BACKUP_DIR).exists());
    let _ = fx.tmp;
}

/// Partial restore is idempotent: a second run reports partial again and
/// keeps the backup; once the user reverts their edit, a third run restores
/// fully and removes the backup.
#[test]
fn partial_restore_second_run_keeps_backup_then_full_after_revert() {
    let fx = fixture_for(testkit::SOM_GAME_ID);
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let stock = testkit::som_stock_archcfg();

    let mut edited = testkit::som_installed_archcfg();
    edited.extend_from_slice(b"..\\other_mod\r\n");
    fs::write(fx.game_dir.join(ARCHCFG_REL), &edited).unwrap();

    let first = restore_mod(&fx.game_dir, &fx.game).unwrap();
    assert_eq!(first.outcome, RestoreOutcome::Partial);
    assert!(matches!(
        first.config_action,
        ConfigRestoreAction::StrippedMarker { removed: 1 }
    ));
    let mut expected = stock.clone();
    expected.extend_from_slice(b"..\\other_mod\r\n");
    assert_eq!(fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(), expected);
    assert!(fx.game_dir.join(BACKUP_DIR).exists());

    let second = restore_mod(&fx.game_dir, &fx.game).unwrap();
    assert_eq!(second.outcome, RestoreOutcome::Partial);
    assert_eq!(second.config_action, ConfigRestoreAction::UnchangedNoMarker);
    assert!(second.removed_files.is_empty());
    assert!(second.kept_backup);
    assert!(fx.game_dir.join(BACKUP_DIR).exists());
    assert_eq!(fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(), expected);

    fs::write(fx.game_dir.join(ARCHCFG_REL), &stock).unwrap();
    let third = restore_mod(&fx.game_dir, &fx.game).unwrap();
    assert_eq!(third.outcome, RestoreOutcome::Restored);
    assert_eq!(third.config_action, ConfigRestoreAction::LeftOriginal);
    assert!(!fx.game_dir.join(BACKUP_DIR).exists());
    let _ = fx.tmp;
}

/// Duplicating only our marker line is not a user edit worth keeping: restore
/// strips both markers, lands byte-identical on the original, and removes
/// the backup.
#[test]
fn restore_with_duplicate_markers_only_restores_fully() {
    let fx = fixture_for(testkit::SOM_GAME_ID);
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let mut edited = testkit::som_installed_archcfg();
    edited.extend_from_slice(b"../EL_OVERLAY\r\n");
    fs::write(fx.game_dir.join(ARCHCFG_REL), &edited).unwrap();

    let report = restore_mod(&fx.game_dir, &fx.game).unwrap();
    assert_eq!(report.outcome, RestoreOutcome::Restored);
    assert!(matches!(
        report.config_action,
        ConfigRestoreAction::StrippedMarker { removed: 2 }
    ));
    assert!(!report.kept_backup);
    assert_eq!(
        fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(),
        testkit::som_stock_archcfg()
    );
    assert!(!fx.game_dir.join(BACKUP_DIR).exists());
    let _ = fx.tmp;
}

fn assert_install_and_restore_refuse_damaged(fx: &Fixture) {
    let before = snapshot(&fx.game_dir);
    let install_error =
        install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(install_error.code(), "BACKUP_DAMAGED");
    assert_eq!(snapshot(&fx.game_dir), before);
    let restore_error = restore_mod(&fx.game_dir, &fx.game).unwrap_err();
    assert_eq!(restore_error.code(), "BACKUP_DAMAGED");
    assert_eq!(snapshot(&fx.game_dir), before);
    assert_eq!(
        detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID).status,
        InstallStatus::BackupDamaged
    );
}

/// Damaged-backup variants (missing file, same-size tamper, tampered
/// original hash in the manifest, backup path replaced by a file) must
/// refuse both install and restore without touching the game tree.
#[test]
fn damaged_backup_variants_refuse_install_and_restore_without_changes() {
    // Missing backed-up file.
    let fx = fixture_for(testkit::SOM_GAME_ID);
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    fs::remove_file(fx.game_dir.join(BACKUP_DIR).join("files").join(ARCHCFG_REL)).unwrap();
    assert_install_and_restore_refuse_damaged(&fx);

    // Same-size tamper of the backed-up file (hash mismatch, size intact).
    let fx = fixture_for(testkit::SOM_GAME_ID);
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let backup_path = fx.game_dir.join(BACKUP_DIR).join("files").join(ARCHCFG_REL);
    let mut tampered = fs::read(&backup_path).unwrap();
    tampered[0] ^= 0x01;
    fs::write(&backup_path, &tampered).unwrap();
    assert_install_and_restore_refuse_damaged(&fx);

    // Tampered archcfg.original_sha256 in manifest.json (valid hex, wrong value).
    let fx = fixture_for(testkit::SOM_GAME_ID);
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let manifest_path = fx.game_dir.join(BACKUP_DIR).join("manifest.json");
    let mut value: serde_json::Value =
        serde_json::from_slice(&fs::read(&manifest_path).unwrap()).unwrap();
    value["archcfg"]["original_sha256"] = serde_json::json!("f".repeat(64));
    fs::write(&manifest_path, serde_json::to_vec_pretty(&value).unwrap()).unwrap();
    assert_install_and_restore_refuse_damaged(&fx);

    // Backup path replaced by a regular file.
    let fx = fixture_for(testkit::SOM_GAME_ID);
    fs::write(fx.game_dir.join(BACKUP_DIR), b"not a directory").unwrap();
    let install_error =
        install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(install_error.code(), "BACKUP_DAMAGED");
    let restore_error = restore_mod(&fx.game_dir, &fx.game).unwrap_err();
    assert_eq!(restore_error.code(), "BACKUP_DAMAGED");
    assert_eq!(
        fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(),
        testkit::som_stock_archcfg()
    );
    let _ = fx.tmp;
}

/// A manifest claiming a created file outside el_overlay (or duplicating a
/// created/backed-up entry) is damaged: restore must never delete game
/// files based on such entries.
#[test]
fn manifest_created_outside_overlay_and_duplicates_are_rejected() {
    let fx = fixture_for(testkit::SOM_GAME_ID);
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let manifest = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR)).unwrap();

    let mut outside = manifest.clone();
    outside.created[0].path = "x64/ShadowOfMordor.exe".to_string();
    assert_eq!(
        backup::validate_manifest(&outside).unwrap_err().code(),
        "BACKUP_DAMAGED"
    );

    let mut dup_created = manifest.clone();
    let dup = dup_created.created[0].clone();
    dup_created.created.push(dup);
    assert_eq!(
        backup::validate_manifest(&dup_created).unwrap_err().code(),
        "BACKUP_DAMAGED"
    );

    let mut dup_backed_up = manifest.clone();
    let dup = dup_backed_up.backed_up[0].clone();
    dup_backed_up.backed_up.push(dup);
    assert_eq!(
        backup::validate_manifest(&dup_backed_up)
            .unwrap_err()
            .code(),
        "BACKUP_DAMAGED"
    );

    // End to end: tampered JSON on disk refuses restore and spares the exe.
    let exe_rel = "x64/ShadowOfMordor.exe";
    let exe_sha = testkit::sha256_hex(&fs::read(fx.game_dir.join(exe_rel)).unwrap());
    let manifest_path = fx.game_dir.join(BACKUP_DIR).join("manifest.json");
    let mut value: serde_json::Value =
        serde_json::from_slice(&fs::read(&manifest_path).unwrap()).unwrap();
    value["created"][0]["path"] = serde_json::json!(exe_rel);
    value["created"][0]["sha256"] = serde_json::json!(exe_sha);
    fs::write(&manifest_path, serde_json::to_vec_pretty(&value).unwrap()).unwrap();
    let before = snapshot(&fx.game_dir);
    let error = restore_mod(&fx.game_dir, &fx.game).unwrap_err();
    assert_eq!(error.code(), "BACKUP_DAMAGED");
    assert_eq!(snapshot(&fx.game_dir), before);
    let _ = fx.tmp;
}

/// Foreign overlay entries (nested file after install, a directory where a
/// file belongs, el_overlay itself as a file, a symlink) refuse install
/// without changes.
#[test]
fn foreign_overlay_variants_refused_without_changes() {
    // Foreign nested file after a successful install: update refused.
    let fx = fixture_for(testkit::SOM_GAME_ID);
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let foreign = fx.game_dir.join("el_overlay/evil/nested.bin");
    fs::create_dir_all(foreign.parent().unwrap()).unwrap();
    fs::write(&foreign, b"foreign").unwrap();
    let before = snapshot(&fx.game_dir);
    let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "OVERLAY_FOREIGN_FILES");
    assert_eq!(snapshot(&fx.game_dir), before);
    assert_eq!(fs::read(&foreign).unwrap(), b"foreign");

    // Overlay destination replaced by a directory.
    let fx = fixture_for(testkit::SOM_GAME_ID);
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let dest = fx
        .game_dir
        .join("el_overlay/globalbundles/globalresources_en.embb");
    fs::remove_file(&dest).unwrap();
    fs::create_dir(&dest).unwrap();
    let before = snapshot(&fx.game_dir);
    let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "OVERLAY_FOREIGN_FILES");
    assert_eq!(snapshot(&fx.game_dir), before);

    // el_overlay itself is a regular file (fresh install).
    let fx = fixture_for(testkit::SOM_GAME_ID);
    fs::write(fx.game_dir.join(OVERLAY_DIR), b"not a directory").unwrap();
    let before = snapshot(&fx.game_dir);
    let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "OVERLAY_FOREIGN_FILES");
    assert_eq!(snapshot(&fx.game_dir), before);
    assert_eq!(
        detect_install_state(&fx.game_dir, &fx.game, testkit::MOD_ID).status,
        InstallStatus::ForeignOverlay
    );

    #[cfg(unix)]
    {
        let fx = fixture_for(testkit::SOM_GAME_ID);
        fs::create_dir_all(fx.game_dir.join(OVERLAY_DIR)).unwrap();
        std::os::unix::fs::symlink(
            "/etc/hostname",
            fx.game_dir.join(OVERLAY_DIR).join("link.bin"),
        )
        .unwrap();
        let before = snapshot(&fx.game_dir);
        let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
        assert_eq!(error.code(), "OVERLAY_FOREIGN_FILES");
        assert_eq!(snapshot(&fx.game_dir), before);
    }
    let _ = fx.tmp;
}

/// Style switching to a style with a smaller file set removes now-stale
/// unmodified files and keeps (and reports) user-modified ones.
#[test]
fn style_switch_with_smaller_file_set_removes_stale_and_keeps_modified() {
    fn smaller_subtitles_mod(fx: &Fixture) -> BuiltMod {
        let mut switch_mod = fx.mod_.clone();
        for style in &mut switch_mod.recipe.styles {
            if style.id == "subtitles" {
                style
                    .files
                    .retain(|file| file.payload_file != "font_latin.embb");
            }
        }
        switch_mod
    }

    let font_dest_rel = "el_overlay/interface/bundles/gfx/font_latin.embb";

    // Unmodified stale file: removed by the switch.
    let fx = fixture_for(testkit::SOM_GAME_ID);
    install_overlay_with_style(
        &fx.game_dir,
        &fx.game,
        &fx.mod_,
        &fx.payload_dir,
        Some("full"),
    )
    .unwrap();
    let switch_mod = smaller_subtitles_mod(&fx);
    let report = install_overlay_with_style(
        &fx.game_dir,
        &fx.game,
        &switch_mod,
        &fx.payload_dir,
        Some("subtitles"),
    )
    .unwrap();
    assert_eq!(report.outcome, InstallOutcome::Updated);
    assert!(report.files_removed.contains(&font_dest_rel.to_string()));
    assert!(!fx.game_dir.join(font_dest_rel).exists());
    assert!(report.check.ok, "{:?}", report.check);
    let manifest = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR)).unwrap();
    assert_eq!(manifest.created.len(), 1);
    assert_eq!(manifest.style.as_deref(), Some("subtitles"));

    // User-modified stale file: kept and reported, switch still succeeds.
    let fx = fixture_for(testkit::SOM_GAME_ID);
    install_overlay_with_style(
        &fx.game_dir,
        &fx.game,
        &fx.mod_,
        &fx.payload_dir,
        Some("full"),
    )
    .unwrap();
    fs::write(fx.game_dir.join(font_dest_rel), b"user modified font").unwrap();
    let switch_mod = smaller_subtitles_mod(&fx);
    let report = install_overlay_with_style(
        &fx.game_dir,
        &fx.game,
        &switch_mod,
        &fx.payload_dir,
        Some("subtitles"),
    )
    .unwrap();
    assert_eq!(report.outcome, InstallOutcome::Updated);
    assert!(report.files_kept.contains(&font_dest_rel.to_string()));
    assert_eq!(
        fs::read(fx.game_dir.join(font_dest_rel)).unwrap(),
        b"user modified font"
    );
    let manifest = backup::load_manifest(&fx.game_dir.join(BACKUP_DIR)).unwrap();
    assert_eq!(manifest.created.len(), 1);
    let _ = fx.tmp;
}

/// If removing an overlay file fails mid-restore, restore reports failure,
/// keeps the backup, and a retry after fixing the cause completes cleanly
/// with a byte-identical config.
#[cfg(unix)]
#[test]
fn restore_retry_after_removal_failure_completes() {
    use std::os::unix::fs::PermissionsExt;

    let fx = fixture_for(testkit::SOM_GAME_ID);
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();

    let bundle_dir = fx.game_dir.join("el_overlay/globalbundles");
    fs::set_permissions(&bundle_dir, fs::Permissions::from_mode(0o555)).unwrap();
    let result = restore_mod(&fx.game_dir, &fx.game);
    fs::set_permissions(&bundle_dir, fs::Permissions::from_mode(0o755)).unwrap();
    let error = result.unwrap_err();
    assert_eq!(error.code(), "RESTORE_FAILED");
    // Config was already restored; backup and undeleted files remain for retry.
    assert_eq!(
        fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(),
        testkit::som_stock_archcfg()
    );
    assert!(fx.game_dir.join(BACKUP_DIR).exists());
    assert!(bundle_dir.join("globalresources_en.embb").exists());

    let report = restore_mod(&fx.game_dir, &fx.game).unwrap();
    assert_eq!(report.outcome, RestoreOutcome::Restored);
    assert_eq!(
        fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(),
        testkit::som_stock_archcfg()
    );
    assert!(!fx.game_dir.join(OVERLAY_DIR).exists());
    assert!(!fx.game_dir.join(BACKUP_DIR).exists());
    let _ = fx.tmp;
}
