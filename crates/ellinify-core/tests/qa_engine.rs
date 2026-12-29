//! A28 independent QA tests for install/restore edge cases and backup tampering.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use ellinify_core::backup;
use ellinify_core::config::{ARCHCFG_REL, BACKUP_DIR, LEGACY_BACKUP_DIR, OVERLAY_DIR};
use ellinify_core::install::{
    check_overlay, detect_install_state, install_overlay, install_overlay_with_options,
    restore_legacy, restore_mod, restore_overlay, InstallOptions, InstallStage,
};
use ellinify_core::legacy;
use ellinify_core::testkit;
use ellinify_core::types::{BuiltGame, BuiltMod, InstallMode, InstallStatus};
use serde_json::Value;

struct Fixture {
    #[allow(dead_code)]
    tmp: tempfile::TempDir,
    game_dir: PathBuf,
    game: BuiltGame,
    mod_: BuiltMod,
    payload_dir: PathBuf,
}

fn som_fixture() -> Fixture {
    let tmp = tempfile::tempdir().unwrap();
    let game_dir = testkit::make_som_game(tmp.path().join("game"));
    let files = testkit::fixture_payload_files_som();
    let zip_path = testkit::write_payload_zip(tmp.path().join("payload.zip"), &files);
    let game = testkit::som_built_game_with_zip("file:///ignored.zip", &zip_path);
    let mod_ = game.mods[0].clone();
    let payload_dir = testkit::write_fixture_payload_dir(tmp.path().join("staging"), &files);
    Fixture {
        tmp,
        game_dir,
        game,
        mod_,
        payload_dir,
    }
}

#[derive(Debug, PartialEq, Eq, Clone)]
enum Entry {
    Dir,
    File(Vec<u8>),
}

fn snapshot(root: &Path) -> BTreeMap<String, Entry> {
    fn visit(root: &Path, dir: &Path, out: &mut BTreeMap<String, Entry>) {
        let mut entries: Vec<_> = fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap())
            .collect();
        entries.sort_by_key(|entry| entry.file_name());
        for entry in entries {
            let path = entry.path();
            let rel = path
                .strip_prefix(root)
                .unwrap()
                .to_string_lossy()
                .replace('\\', "/");
            let metadata = fs::symlink_metadata(&path).unwrap();
            if metadata.file_type().is_dir() {
                out.insert(rel, Entry::Dir);
                visit(root, &path, out);
            } else if metadata.file_type().is_file() {
                out.insert(rel, Entry::File(fs::read(&path).unwrap()));
            } else {
                out.insert(rel, Entry::File(b"<special>".to_vec()));
            }
        }
    }
    let mut out = BTreeMap::new();
    visit(root, root, &mut out);
    out
}

fn read_manifest_json(game_dir: &Path) -> Value {
    serde_json::from_slice(&fs::read(backup::manifest_path(&backup::backup_dir(game_dir))).unwrap())
        .unwrap()
}

fn write_manifest_json(game_dir: &Path, value: &Value) {
    let mut bytes = serde_json::to_vec_pretty(value).unwrap();
    bytes.push(b'\n');
    fs::write(backup::manifest_path(&backup::backup_dir(game_dir)), bytes).unwrap();
}

#[test]
fn tampered_backup_file_refuses_restore_without_touching_anything() {
    let fx = som_fixture();
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let backup_file = fx.game_dir.join(BACKUP_DIR).join("files").join(ARCHCFG_REL);
    fs::write(&backup_file, b"tampered backup").unwrap();
    let before = snapshot(&fx.game_dir);

    let state = detect_install_state(&fx.game_dir, &fx.game, &fx.mod_.id);
    assert_eq!(state.status, InstallStatus::BackupDamaged);

    let error = restore_overlay(&fx.game_dir, &fx.game).unwrap_err();
    assert_eq!(error.code(), "BACKUP_DAMAGED");
    assert_eq!(snapshot(&fx.game_dir), before);
}

#[test]
fn tampered_manifest_paths_and_hashes_are_rejected_without_modification() {
    let fx = som_fixture();
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let original_manifest = read_manifest_json(&fx.game_dir);
    let before = snapshot(&fx.game_dir);

    // Path traversal in backed_up.backup
    let mut value = original_manifest.clone();
    value["backed_up"][0]["backup"] = serde_json::json!("../outside.archcfg");
    write_manifest_json(&fx.game_dir, &value);
    let error = restore_mod(&fx.game_dir, &fx.game).unwrap_err();
    assert_eq!(error.code(), "BACKUP_DAMAGED");
    assert!(backup::load_manifest(&backup::backup_dir(&fx.game_dir)).is_err());

    // Path traversal in created.path
    let mut value = original_manifest.clone();
    value["created"][0]["path"] = serde_json::json!("../escape.bin");
    write_manifest_json(&fx.game_dir, &value);
    assert_eq!(
        backup::load_manifest(&backup::backup_dir(&fx.game_dir))
            .unwrap_err()
            .code(),
        "BACKUP_DAMAGED"
    );

    // Unknown fields are rejected (deny_unknown_fields)
    let mut value = original_manifest.clone();
    value["extra"] = serde_json::json!(true);
    write_manifest_json(&fx.game_dir, &value);
    assert_eq!(
        backup::load_manifest(&backup::backup_dir(&fx.game_dir))
            .unwrap_err()
            .code(),
        "BACKUP_DAMAGED"
    );

    // Hash tamper: format-valid sha256 that does not match backup bytes
    let mut value = original_manifest.clone();
    value["backed_up"][0]["sha256"] = serde_json::json!("f".repeat(64));
    value["archcfg"]["original_sha256"] = serde_json::json!("f".repeat(64));
    write_manifest_json(&fx.game_dir, &value);
    let error = restore_overlay(&fx.game_dir, &fx.game).unwrap_err();
    assert_eq!(error.code(), "BACKUP_DAMAGED");

    // Game files were never touched across all tampered manifests.
    let current = snapshot(&fx.game_dir);
    assert_eq!(
        current.get(ARCHCFG_REL),
        before.get(ARCHCFG_REL),
        "config changed by refused restores"
    );
    assert_eq!(
        current.get(&format!(
            "{OVERLAY_DIR}/globalbundles/globalresources_en.embb"
        )),
        before.get(&format!(
            "{OVERLAY_DIR}/globalbundles/globalresources_en.embb"
        ))
    );
}

#[test]
fn duplicate_and_case_variant_markers_are_normalized_and_restore_is_byte_identical() {
    let fx = som_fixture();
    let mut config = testkit::som_stock_archcfg();
    config.extend_from_slice(b"  ..\\EL_OVERLAY \t\r\n");
    config.extend_from_slice(b"../el_overlay\r\n");
    config.extend_from_slice(b"..\\el_overlay\r\n");
    fs::write(fx.game_dir.join(ARCHCFG_REL), &config).unwrap();

    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let installed = fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap();
    let marker_count = installed
        .split(|byte| *byte == b'\n')
        .filter(|line| {
            let text = String::from_utf8_lossy(line);
            let norm = text.trim().to_ascii_lowercase();
            norm == "..\\el_overlay" || norm == "../el_overlay"
        })
        .count();
    assert_eq!(
        marker_count, 1,
        "install must leave exactly one marker line"
    );
    assert!(check_overlay(&fx.game_dir, &fx.game, &fx.mod_.id).ok);

    let report = restore_overlay(&fx.game_dir, &fx.game).unwrap();
    assert!(!report.kept_backup);
    assert_eq!(
        fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(),
        config,
        "restore must return byte-identical original config (including original duplicate markers)"
    );
    assert!(!fx.game_dir.join(BACKUP_DIR).exists());
}

#[test]
fn interrupted_manifest_is_classified_and_restorable() {
    let fx = som_fixture();
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    let mut manifest = read_manifest_json(&fx.game_dir);
    assert_eq!(manifest["status"], "installed");
    manifest["status"] = serde_json::json!("installing");
    write_manifest_json(&fx.game_dir, &manifest);

    let state = detect_install_state(&fx.game_dir, &fx.game, &fx.mod_.id);
    assert_eq!(state.status, InstallStatus::Interrupted);
    assert_eq!(state.mode, Some(InstallMode::Overlay));

    // A fresh install while interrupted is refused with INSTALL_INTERRUPTED.
    let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "INSTALL_INTERRUPTED");

    let report = restore_mod(&fx.game_dir, &fx.game).unwrap();
    assert_eq!(
        report.outcome,
        ellinify_core::types::RestoreOutcome::Restored
    );
    assert_eq!(
        fs::read(fx.game_dir.join(ARCHCFG_REL)).unwrap(),
        testkit::som_stock_archcfg()
    );
    assert!(!fx.game_dir.join(BACKUP_DIR).exists());
    let state = detect_install_state(&fx.game_dir, &fx.game, &fx.mod_.id);
    assert_eq!(state.status, InstallStatus::NotInstalled);
}

#[test]
fn backup_dir_without_manifest_and_foreign_overlay_without_manifest() {
    let fx = som_fixture();
    fs::create_dir_all(fx.game_dir.join(BACKUP_DIR)).unwrap();
    assert_eq!(
        detect_install_state(&fx.game_dir, &fx.game, &fx.mod_.id).status,
        InstallStatus::BackupDamaged
    );
    let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "BACKUP_DAMAGED");
    let error = restore_overlay(&fx.game_dir, &fx.game).unwrap_err();
    assert_eq!(error.code(), "BACKUP_DAMAGED");

    let fx2 = som_fixture();
    let evil = fx2.game_dir.join(OVERLAY_DIR).join("evil.txt");
    fs::create_dir_all(evil.parent().unwrap()).unwrap();
    fs::write(&evil, b"foreign").unwrap();
    assert_eq!(
        detect_install_state(&fx2.game_dir, &fx2.game, &fx2.mod_.id).status,
        InstallStatus::ForeignOverlay
    );
    let error = install_overlay(&fx2.game_dir, &fx2.game, &fx2.mod_, &fx2.payload_dir).unwrap_err();
    assert_eq!(error.code(), "OVERLAY_FOREIGN_FILES");
    assert!(evil.exists());
    // restore with no backup does not delete foreign overlay files
    let report = restore_mod(&fx2.game_dir, &fx2.game).unwrap();
    assert_eq!(
        report.outcome,
        ellinify_core::types::RestoreOutcome::NothingToRestore
    );
    assert!(evil.exists());
}

#[test]
fn missing_archcfg_and_lf_only_config_are_refused_without_changes() {
    let fx = som_fixture();
    fs::remove_file(fx.game_dir.join(ARCHCFG_REL)).unwrap();
    let before = snapshot(&fx.game_dir);
    let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "CONFIG_ARCHCFG_MISSING");
    assert_eq!(snapshot(&fx.game_dir), before);

    let fx2 = som_fixture();
    let lf_only = b"..\\global.arch05\r\n..\\Game\n";
    fs::write(fx2.game_dir.join(ARCHCFG_REL), lf_only).unwrap();
    let before2 = snapshot(&fx2.game_dir);
    let error = install_overlay(&fx2.game_dir, &fx2.game, &fx2.mod_, &fx2.payload_dir).unwrap_err();
    assert_eq!(error.code(), "CONFIG_INVALID_CRLF");
    assert_eq!(snapshot(&fx2.game_dir), before2);
}

#[cfg(unix)]
#[test]
fn read_only_game_dir_is_refused_without_changes() {
    use std::os::unix::fs::PermissionsExt;
    let fx = som_fixture();
    let before = snapshot(&fx.game_dir);
    fs::set_permissions(&fx.game_dir, fs::Permissions::from_mode(0o555)).unwrap();
    let result = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir);
    fs::set_permissions(&fx.game_dir, fs::Permissions::from_mode(0o755)).unwrap();
    let error = result.unwrap_err();
    assert_eq!(error.code(), "GAME_DIR_NOT_WRITABLE");
    assert_eq!(snapshot(&fx.game_dir), before);
}

#[test]
fn injected_failure_rolls_back_exact_tree() {
    for stage in [
        InstallStage::AfterBackup,
        InstallStage::AfterFirstOverlayWrite,
        InstallStage::AfterConfigWrite,
        InstallStage::BeforeFinalize,
        InstallStage::AfterFinalize,
    ] {
        let fx = som_fixture();
        let before = snapshot(&fx.game_dir);
        let error = install_overlay_with_options(
            &fx.game_dir,
            &fx.game,
            &fx.mod_,
            &fx.payload_dir,
            &InstallOptions {
                test_fail_stage: Some(stage),
            },
        )
        .unwrap_err();
        assert_eq!(error.code(), "INSTALL_FAILED", "stage={stage:?}");
        assert_eq!(
            snapshot(&fx.game_dir),
            before,
            "rollback did not restore exact tree at stage {stage:?}"
        );
    }
}

fn write_legacy_manifest(game_dir: &Path, mode: &str) {
    let dir = game_dir.join(LEGACY_BACKUP_DIR);
    fs::create_dir_all(&dir).unwrap();
    let manifest = serde_json::json!({
        "manifest_version": 1,
        "tool": "shadow-of-mordor-greek",
        "package_version": "0.1.0",
        "mode": mode,
        "status": "installed",
        "created_at": "2026-12-29T00:00:00Z",
        "updated_at": "2026-12-29T00:00:00Z",
        "backed_up": [],
        "created": [],
        "archives": [],
        "loose": []
    });
    let mut text = serde_json::to_string_pretty(&manifest).unwrap();
    text.push('\n');
    fs::write(dir.join("manifest.json"), text).unwrap();
}

#[test]
fn legacy_archive_manifest_is_detected_and_restore_is_refused_safely() {
    let fx = som_fixture();
    write_legacy_manifest(&fx.game_dir, "archive");
    let before = snapshot(&fx.game_dir);

    let info = legacy::detect_legacy(&fx.game_dir)
        .unwrap()
        .expect("legacy archive manifest detected");
    assert_eq!(info.mode, legacy::LegacyMode::Archive);

    let state = detect_install_state(&fx.game_dir, &fx.game, &fx.mod_.id);
    assert_eq!(state.status, InstallStatus::LegacyInstalled);
    assert_eq!(state.mode, Some(InstallMode::Archive));

    let error = restore_legacy(&fx.game_dir).unwrap_err();
    assert_eq!(error.code(), "RESTORE_REFUSED");
    let error = restore_mod(&fx.game_dir, &fx.game).unwrap_err();
    assert_eq!(error.code(), "RESTORE_REFUSED");

    // Fresh install is refused because a legacy backup is present.
    let error = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap_err();
    assert_eq!(error.code(), "LEGACY_INSTALL_PRESENT");

    assert_eq!(
        snapshot(&fx.game_dir),
        before,
        "legacy archive restore/refusal must not modify any file"
    );
}

#[test]
fn both_legacy_and_app_backup_state_agrees_with_restore_target() {
    let fx = som_fixture();
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    write_legacy_manifest(&fx.game_dir, "overlay");

    let state = detect_install_state(&fx.game_dir, &fx.game, &fx.mod_.id);
    let app_backup_present = fs::symlink_metadata(backup::backup_dir(&fx.game_dir)).is_ok();
    if app_backup_present {
        assert_ne!(
            state.status,
            InstallStatus::LegacyInstalled,
            "state shows legacy while restore_mod targets the app backup first"
        );
    }
    let report = restore_mod(&fx.game_dir, &fx.game).unwrap();
    assert_eq!(report.kind, ellinify_core::types::RestoreKind::App);
}

#[test]
fn both_legacy_and_app_backup_allows_repair_and_preserves_legacy_dir() {
    let fx = som_fixture();
    install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    write_legacy_manifest(&fx.game_dir, "overlay");

    // Remove one overlay file to force a repair while both backup dirs exist.
    let missing = fx
        .game_dir
        .join("el_overlay/interface/bundles/gfx/font_latin.embb");
    fs::remove_file(&missing).unwrap();
    let state = detect_install_state(&fx.game_dir, &fx.game, &fx.mod_.id);
    assert_ne!(state.status, InstallStatus::LegacyInstalled);
    assert_eq!(state.status, InstallStatus::NeedsRepair);

    let report = install_overlay(&fx.game_dir, &fx.game, &fx.mod_, &fx.payload_dir).unwrap();
    assert_eq!(
        report.outcome,
        ellinify_core::install::InstallOutcome::Repaired
    );
    assert!(missing.is_file());
    assert!(fx.game_dir.join(LEGACY_BACKUP_DIR).exists());
    let state = detect_install_state(&fx.game_dir, &fx.game, &fx.mod_.id);
    assert_eq!(state.status, InstallStatus::Installed);
    assert_eq!(state.mode, Some(InstallMode::Overlay));

    let restored = restore_mod(&fx.game_dir, &fx.game).unwrap();
    assert_eq!(restored.kind, ellinify_core::types::RestoreKind::App);
    assert!(fx.game_dir.join(LEGACY_BACKUP_DIR).exists());
    assert!(!fx.game_dir.join(BACKUP_DIR).exists());
}
