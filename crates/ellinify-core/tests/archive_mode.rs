use std::collections::BTreeMap;
use std::fs;
use std::io::{Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use ellinify_core::archive::{
    check_archive, check_archive_fast, check_archive_with_style, detect_archive_state,
    detect_archive_state_cached, detect_archive_state_fast, install_archive,
    install_archive_with_style, restore_archive, ARCHIVE_LOOSE_FILES,
};
#[cfg(unix)]
use ellinify_core::fsutil::write_probe_writable;
use ellinify_core::fsutil::{sha256_bytes, sha256_file};
use ellinify_core::hashcache::HashCache;
use ellinify_core::ltar05;
use ellinify_core::testkit;
use ellinify_core::types::{
    BackupManifest, BuiltGame, BuiltMod, CheckItemStatus, InstallMode, InstallStatus,
    ManifestStatus, PayloadHash, RecipeKind, RestoreOutcome,
};

const SOM_PAYLOAD_NAMES: [&str; 4] = [
    "globalresources_en.embb",
    "globalresources_en.bndlxml05",
    "font_latin.embb",
    "font_latin.bndlxml05",
];

fn payload_bytes(name: &str) -> Vec<u8> {
    testkit::fixture_payload_files_som()
        .into_iter()
        .find(|(file_name, _)| file_name == name)
        .unwrap()
        .1
}

fn som_fixture(
    dir: &Path,
    files: &[(String, Vec<u8>)],
    version: &str,
) -> (BuiltGame, BuiltMod, PathBuf) {
    fs::create_dir_all(dir).unwrap();
    let payload_dir = testkit::write_fixture_payload_dir(dir.join("payload"), files);
    let zip_path = testkit::write_payload_zip(dir.join("payload.zip"), files);
    let mut source_mod = testkit::som_source_mod();
    source_mod.version = semver::Version::parse(version).unwrap();
    let payload = testkit::build_payload_spec("file:///tmp/som.zip", &zip_path, files);
    let game_mod = testkit::built_mod_from_source(&source_mod, payload);
    let game = testkit::built_game_from_source(&testkit::som_source_game(), vec![game_mod.clone()]);
    (game, game_mod, payload_dir)
}

fn other_bytes() -> Vec<u8> {
    (0..1000_u32).map(|index| (index % 251) as u8).collect()
}

fn mainmenu_bytes() -> Vec<u8> {
    (0..70_000_u32)
        .map(|index| ((index * 37 + 11) % 251) as u8)
        .collect()
}

struct FakeGame {
    root: PathBuf,
    archive_bytes: BTreeMap<String, Vec<u8>>,
    loose_bytes: BTreeMap<String, Vec<u8>>,
}

fn make_fake_game(root: &Path, include_loose: bool) -> FakeGame {
    fs::create_dir_all(root).unwrap();
    testkit::write_som_stock_config(root);
    fs::write(root.join("x64/ShadowOfMordor.exe"), b"fake exe\n").unwrap();
    fs::write(root.join("ShadowOfMordor.exe"), b"fake launcher\n").unwrap();
    let mut archives = BTreeMap::new();
    let hotchunk = ltar05::build_archive_bytes(&[
        (
            "globalbundles\\globalresources_en.embb".to_string(),
            b"STOCK-STRINGS-OLD-0001".to_vec(),
        ),
        (
            "globalbundles\\globalresources_en.bndlxml05".to_string(),
            b"STOCK-STRING-MANIFEST".to_vec(),
        ),
        ("globalbundles\\other.embb".to_string(), other_bytes()),
        (
            "database\\strings\\readme.txt".to_string(),
            b"readme".to_vec(),
        ),
    ])
    .unwrap();
    archives.insert("hotchunk_Patch.arch05".to_string(), hotchunk);
    let ui = ltar05::build_archive_bytes(&[
        (
            "interface\\bundles\\gfx\\font_latin.embb".to_string(),
            b"STOCK-FONT-OLD".to_vec(),
        ),
        (
            "interface\\bundles\\gfx\\font_latin.bndlxml05".to_string(),
            b"STOCK-FONT-MANIFEST".to_vec(),
        ),
        ("interface\\ui\\mainmenu.gfx".to_string(), mainmenu_bytes()),
    ])
    .unwrap();
    archives.insert("ui_assets.arch05".to_string(), ui);
    let global = ltar05::build_archive_bytes(&[
        ("empty.bin".to_string(), Vec::new()),
        (
            "globalbundles\\base_assets.embb".to_string(),
            vec![0xAB; 140_000],
        ),
        ("database\\info.txt".to_string(), b"info".to_vec()),
    ])
    .unwrap();
    archives.insert("global.arch05".to_string(), global);
    for (rel, bytes) in &archives {
        fs::write(root.join(rel), bytes).unwrap();
    }
    let mut loose = BTreeMap::new();
    if include_loose {
        for &(rel, name) in ARCHIVE_LOOSE_FILES {
            let bytes = format!("STOCK-LOOSE-{name}").into_bytes();
            let path = root.join(rel);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, &bytes).unwrap();
            loose.insert(rel.to_string(), bytes);
        }
    }
    FakeGame {
        root: root.to_path_buf(),
        archive_bytes: archives,
        loose_bytes: loose,
    }
}

fn write_overlay_backup(root: &Path) {
    let backup_dir = root.join("_ellinify_backup");
    fs::create_dir_all(&backup_dir).unwrap();
    let manifest = serde_json::json!({
        "manifest_version": 1,
        "tool": "ellinify",
        "app_version": "0.1.0",
        "game_id": "shadow-of-mordor-goty",
        "mod_id": "greek-el",
        "mod_version": "0.1.0",
        "recipe_kind": "overlay",
        "status": "installed",
        "created_at": "2026-12-29T00:00:00Z",
        "updated_at": "2026-12-29T00:00:00Z",
        "game_dir": root.to_string_lossy(),
        "backed_up": [],
        "payloads": {},
        "created": [],
        "archives": [],
        "loose": []
    });
    let mut text = serde_json::to_string_pretty(&manifest).unwrap();
    text.push('\n');
    fs::write(backup_dir.join("manifest.json"), text).unwrap();
}

fn assert_game_untouched(fake: &FakeGame) {
    for (rel, bytes) in &fake.archive_bytes {
        assert_eq!(
            &fs::read(fake.root.join(rel)).unwrap(),
            bytes,
            "archive {rel} changed"
        );
    }
    for (rel, bytes) in &fake.loose_bytes {
        assert_eq!(
            &fs::read(fake.root.join(rel)).unwrap(),
            bytes,
            "loose {rel} changed"
        );
    }
    assert!(!fake.root.join("_ellinify_backup").exists());
}

fn assert_archive_patched(
    original: &[u8],
    patched_path: &Path,
    targets: &BTreeMap<String, Vec<u8>>,
) {
    let patched = fs::read(patched_path).unwrap();
    let old_tables = ltar05::read_tables_bytes(original).unwrap();
    let new_tables = ltar05::read_tables_bytes(&patched).unwrap();
    assert_eq!(old_tables.header, new_tables.header);
    assert_eq!(old_tables.paths, new_tables.paths);
    assert_eq!(old_tables.folder_blob, new_tables.folder_blob);
    assert_eq!(old_tables.entries.len(), new_tables.entries.len());
    for (index, old_entry) in old_tables.entries.iter().enumerate() {
        let new_entry = &new_tables.entries[index];
        assert_eq!(new_entry.path, old_entry.path);
        assert_eq!(new_entry.flags, old_entry.flags);
        assert_eq!(new_entry.name_offset, old_entry.name_offset);
        if let Some(wanted) = targets.get(&old_entry.path) {
            let got = ltar05::extract_table_entry_file(patched_path, new_entry).unwrap();
            assert_eq!(&got, wanted, "target entry {}", old_entry.path);
        } else {
            assert_eq!(new_entry.size, old_entry.size);
            assert_eq!(new_entry.compressed_size, old_entry.compressed_size);
            let old_raw = &original[old_entry.offset as usize
                ..(old_entry.offset + old_entry.compressed_size) as usize];
            let new_raw = &patched[new_entry.offset as usize
                ..(new_entry.offset + new_entry.compressed_size) as usize];
            assert_eq!(new_raw, old_raw, "non-target entry {}", old_entry.path);
        }
    }
}

fn original_entry_data(archive_bytes: &[u8], entry_path: &str) -> Vec<u8> {
    let archive = ltar05::read_archive_bytes(archive_bytes, true).unwrap();
    archive
        .files
        .into_iter()
        .find(|entry| entry.path() == entry_path)
        .unwrap()
        .data
        .unwrap()
}

fn manifest_of(root: &Path) -> BackupManifest {
    let bytes = fs::read(root.join("_ellinify_backup/manifest.json")).unwrap();
    serde_json::from_slice(&bytes).unwrap()
}

#[test]
fn archive_install_check_restore_roundtrip() {
    let temp = tempfile::tempdir().unwrap();
    let files = testkit::fixture_payload_files_som();
    let (game, game_mod, payload_dir) = som_fixture(temp.path(), &files, "0.1.0");
    let fake = make_fake_game(&temp.path().join("game"), true);
    let root = &fake.root;
    let original_hotchunk = fake.archive_bytes["hotchunk_Patch.arch05"].clone();
    let original_ui = fake.archive_bytes["ui_assets.arch05"].clone();
    let original_global = fake.archive_bytes["global.arch05"].clone();

    let report = install_archive(root, &game, &game_mod, &payload_dir).unwrap();
    assert!(!report.already_installed);
    assert_eq!(report.game_id, "shadow-of-mordor-goty");
    assert_eq!(report.mod_id, "greek-el");
    assert_eq!(report.mod_version, "0.1.0");
    assert_eq!(report.payload_files, SOM_PAYLOAD_NAMES);
    assert!(report.warnings.is_empty());
    assert_eq!(report.patched_archives.len(), 2);
    let patched_paths: Vec<&str> = report
        .patched_archives
        .iter()
        .map(|archive| archive.path.as_str())
        .collect();
    assert_eq!(
        patched_paths,
        vec!["hotchunk_Patch.arch05", "ui_assets.arch05"]
    );
    assert_eq!(
        report.patched_archives[0].entries,
        vec![
            "globalbundles\\globalresources_en.embb",
            "globalbundles\\globalresources_en.bndlxml05"
        ]
    );
    assert_eq!(
        report.patched_archives[1].entries,
        vec![
            "interface\\bundles\\gfx\\font_latin.embb",
            "interface\\bundles\\gfx\\font_latin.bndlxml05"
        ]
    );
    assert_eq!(report.replaced_loose.len(), 4);

    assert_eq!(
        fs::read(root.join("global.arch05")).unwrap(),
        original_global
    );

    let mut hot_targets = BTreeMap::new();
    hot_targets.insert(
        "globalbundles\\globalresources_en.embb".to_string(),
        payload_bytes("globalresources_en.embb"),
    );
    hot_targets.insert(
        "globalbundles\\globalresources_en.bndlxml05".to_string(),
        payload_bytes("globalresources_en.bndlxml05"),
    );
    assert_archive_patched(
        &original_hotchunk,
        &root.join("hotchunk_Patch.arch05"),
        &hot_targets,
    );
    let mut ui_targets = BTreeMap::new();
    ui_targets.insert(
        "interface\\bundles\\gfx\\font_latin.embb".to_string(),
        payload_bytes("font_latin.embb"),
    );
    ui_targets.insert(
        "interface\\bundles\\gfx\\font_latin.bndlxml05".to_string(),
        payload_bytes("font_latin.bndlxml05"),
    );
    assert_archive_patched(&original_ui, &root.join("ui_assets.arch05"), &ui_targets);
    for &(rel, name) in ARCHIVE_LOOSE_FILES {
        assert_eq!(
            fs::read(root.join(rel)).unwrap(),
            payload_bytes(name),
            "loose {rel}"
        );
    }

    let manifest = manifest_of(root);
    assert_eq!(manifest.manifest_version, 1);
    assert_eq!(manifest.tool, "ellinify");
    assert_eq!(manifest.game_id, "shadow-of-mordor-goty");
    assert_eq!(manifest.mod_id, "greek-el");
    assert_eq!(manifest.mod_version, "0.1.0");
    assert_eq!(manifest.recipe_kind, RecipeKind::Archive);
    assert_eq!(manifest.status, ManifestStatus::Installed);
    assert!(manifest.archcfg.is_none());
    assert!(manifest.created.is_empty());
    assert_eq!(manifest.backed_up.len(), 6);
    assert_eq!(manifest.archives.len(), 2);
    assert_eq!(manifest.loose.len(), 4);
    assert_eq!(manifest.payloads.len(), 4);
    let payload_hash = manifest.payloads["globalresources_en.embb"].clone();
    let expected = payload_bytes("globalresources_en.embb");
    assert_eq!(
        payload_hash,
        PayloadHash {
            sha256: sha256_bytes(&expected),
            size: expected.len() as u64
        }
    );
    for archive in &manifest.archives {
        let backup_path = root.join("_ellinify_backup").join(&archive.backup);
        let backup_bytes = fs::read(&backup_path).unwrap();
        assert_eq!(backup_bytes, fake.archive_bytes[&archive.path]);
        assert_eq!(archive.original_sha256, sha256_bytes(&backup_bytes));
        assert_eq!(archive.original_size, backup_bytes.len() as u64);
        assert_eq!(
            archive.installed_sha256,
            sha256_file(root.join(&archive.path)).unwrap()
        );
        assert_eq!(archive.backend.as_deref(), Some("rust-ltar05"));
        assert_eq!(archive.entries.len(), 2);
        for entry in &archive.entries {
            let installed = payload_bytes(&entry.payload);
            assert_eq!(entry.installed_sha256, sha256_bytes(&installed));
            assert_eq!(entry.installed_size, installed.len() as u64);
            let original_entry =
                original_entry_data(&fake.archive_bytes[&archive.path], &entry.path);
            assert_eq!(entry.original_sha256, sha256_bytes(&original_entry));
            assert_eq!(entry.original_size, original_entry.len() as u64);
        }
    }
    for loose in &manifest.loose {
        let backup_bytes = fs::read(root.join("_ellinify_backup").join(&loose.backup)).unwrap();
        assert_eq!(backup_bytes, fake.loose_bytes[&loose.path]);
        assert_eq!(loose.original_sha256, sha256_bytes(&backup_bytes));
    }

    let check = check_archive(root, &game, &game_mod);
    assert!(check.ok, "check items: {:?}", check.items);
    assert!(check
        .items
        .iter()
        .all(|item| item.status == CheckItemStatus::Ok));
    assert!(check.items.iter().any(|item| item.id == "manifest"));
    assert!(check.items.iter().any(|item| item.id == "backup"));
    assert!(check
        .items
        .iter()
        .any(|item| item.id == "archive:hotchunk_Patch.arch05"));
    assert!(check.items.iter().any(|item| {
        item.id == "archive_entry:ui_assets.arch05::interface\\bundles\\gfx\\font_latin.embb"
    }));
    assert!(check
        .items
        .iter()
        .any(|item| item.id == "loose:game/globalbundles/globalresources_en.embb"));

    let state = detect_archive_state(root, &game, &game_mod).unwrap();
    assert_eq!(state.status, InstallStatus::Installed);
    assert_eq!(state.mode, Some(InstallMode::Archive));
    assert_eq!(state.installed_mod_id.as_deref(), Some("greek-el"));
    assert_eq!(state.installed_version.as_deref(), Some("0.1.0"));
    assert!(state.installed_at.is_some());
    assert!(state.check.as_ref().unwrap().ok);

    let restore = restore_archive(root, &game).unwrap();
    assert_eq!(restore.outcome, RestoreOutcome::Restored);
    assert!(!restore.kept_backup);
    assert!(restore.already_original.is_empty());
    assert_eq!(restore.restored_files.len(), 6);
    assert_eq!(
        fs::read(root.join("hotchunk_Patch.arch05")).unwrap(),
        original_hotchunk
    );
    assert_eq!(
        fs::read(root.join("ui_assets.arch05")).unwrap(),
        original_ui
    );
    assert_eq!(
        fs::read(root.join("global.arch05")).unwrap(),
        original_global
    );
    for (rel, original) in &fake.loose_bytes {
        assert_eq!(
            &fs::read(root.join(rel)).unwrap(),
            original,
            "restored loose {rel}"
        );
    }
    assert!(!root.join("_ellinify_backup").exists());

    let state = detect_archive_state(root, &game, &game_mod).unwrap();
    assert_eq!(state.status, InstallStatus::NotInstalled);
    assert_eq!(state.mode, None);
    assert!(state.check.is_none());

    let check = check_archive(root, &game, &game_mod);
    assert!(!check.ok);
    assert!(check
        .items
        .iter()
        .any(|item| item.id == "manifest" && item.status == CheckItemStatus::Fail));

    let restore_again = restore_archive(root, &game).unwrap();
    assert_eq!(restore_again.outcome, RestoreOutcome::NothingToRestore);
    assert!(restore_again.restored_files.is_empty());
    assert!(!restore_again.kept_backup);
}

#[test]
fn reinstall_is_idempotent_and_version_bump_updates_manifest_only() {
    let temp = tempfile::tempdir().unwrap();
    let files = testkit::fixture_payload_files_som();
    let (game, game_mod, payload_dir) = som_fixture(temp.path(), &files, "0.1.0");
    let fake = make_fake_game(&temp.path().join("game"), false);
    let root = &fake.root;
    let first = install_archive(root, &game, &game_mod, &payload_dir).unwrap();
    assert!(!first.already_installed);
    assert_eq!(first.patched_archives.len(), 2);
    assert_eq!(first.replaced_loose.len(), 0);

    let installed: BTreeMap<String, Vec<u8>> =
        ["hotchunk_Patch.arch05", "ui_assets.arch05", "global.arch05"]
            .iter()
            .map(|rel| ((*rel).to_string(), fs::read(root.join(rel)).unwrap()))
            .collect();
    let manifest_before = fs::read(root.join("_ellinify_backup/manifest.json")).unwrap();
    let second = install_archive(root, &game, &game_mod, &payload_dir).unwrap();
    assert!(second.already_installed);
    assert!(second.patched_archives.is_empty());
    assert!(second.replaced_loose.is_empty());
    for (rel, bytes) in &installed {
        assert_eq!(fs::read(root.join(rel)).unwrap(), *bytes);
    }
    assert_eq!(
        fs::read(root.join("_ellinify_backup/manifest.json")).unwrap(),
        manifest_before
    );

    let (game_v2, game_mod_v2, _payload_dir_v2) =
        som_fixture(&temp.path().join("v2"), &files, "0.2.0");
    let state_before = detect_archive_state(root, &game_v2, &game_mod_v2).unwrap();
    assert_eq!(state_before.status, InstallStatus::UpdateAvailable);
    let update = install_archive(root, &game_v2, &game_mod_v2, &payload_dir).unwrap();
    assert!(update.already_installed);
    assert_eq!(update.mod_version, "0.2.0");
    assert!(update.patched_archives.is_empty());
    for (rel, bytes) in &installed {
        assert_eq!(fs::read(root.join(rel)).unwrap(), *bytes);
    }
    let manifest = manifest_of(root);
    assert_eq!(manifest.mod_version, "0.2.0");
    assert_eq!(manifest.status, ManifestStatus::Installed);
    assert_eq!(manifest.backed_up.len(), 2);
    assert!(check_archive(root, &game_v2, &game_mod_v2).ok);
    let state = detect_archive_state(root, &game_v2, &game_mod_v2).unwrap();
    assert_eq!(state.status, InstallStatus::Installed);
    assert_eq!(state.installed_version.as_deref(), Some("0.2.0"));
}

#[test]
fn update_with_new_payloads_reuses_pristine_backup_and_restores_original() {
    let temp = tempfile::tempdir().unwrap();
    let files_v1 = testkit::fixture_payload_files_som();
    let (game_v1, mod_v1, payload_v1) = som_fixture(temp.path(), &files_v1, "0.1.0");
    let fake = make_fake_game(&temp.path().join("game"), true);
    let root = &fake.root;
    let original_hotchunk = fake.archive_bytes["hotchunk_Patch.arch05"].clone();
    let original_ui = fake.archive_bytes["ui_assets.arch05"].clone();
    let first = install_archive(root, &game_v1, &mod_v1, &payload_v1).unwrap();
    assert!(!first.already_installed);
    assert_eq!(
        fs::read(root.join("_ellinify_backup/files/hotchunk_Patch.arch05")).unwrap(),
        original_hotchunk
    );

    let files_v2: Vec<(String, Vec<u8>)> = files_v1
        .iter()
        .map(|(name, bytes)| (name.clone(), [bytes.as_slice(), b"-V2"].concat()))
        .collect();
    let (game_v2, mod_v2, payload_v2) = som_fixture(&temp.path().join("v2"), &files_v2, "0.2.0");
    let state_before = detect_archive_state(root, &game_v2, &mod_v2).unwrap();
    assert_eq!(state_before.status, InstallStatus::UpdateAvailable);
    let check_before = state_before.check.as_ref().unwrap();
    assert!(check_before.ok);
    assert!(check_before
        .items
        .iter()
        .any(|item| item.id == "payloads" && item.status == CheckItemStatus::Warn));

    let second = install_archive(root, &game_v2, &mod_v2, &payload_v2).unwrap();
    assert!(!second.already_installed);
    assert_eq!(second.patched_archives.len(), 2);
    assert_eq!(second.replaced_loose.len(), 4);
    assert_eq!(
        fs::read(root.join("_ellinify_backup/files/hotchunk_Patch.arch05")).unwrap(),
        original_hotchunk
    );
    assert_eq!(
        fs::read(root.join("_ellinify_backup/files/ui_assets.arch05")).unwrap(),
        original_ui
    );
    let manifest = manifest_of(root);
    assert_eq!(manifest.mod_version, "0.2.0");
    let hot_record = manifest
        .archives
        .iter()
        .find(|record| record.path == "hotchunk_Patch.arch05")
        .unwrap();
    assert_eq!(hot_record.original_sha256, sha256_bytes(&original_hotchunk));
    for entry in &hot_record.entries {
        let installed = files_v2
            .iter()
            .find(|(name, _)| *name == entry.payload)
            .unwrap()
            .1
            .clone();
        assert_eq!(entry.installed_sha256, sha256_bytes(&installed));
        assert_eq!(
            entry.original_sha256,
            sha256_bytes(&original_entry_data(&original_hotchunk, &entry.path))
        );
    }
    let mut hot_targets = BTreeMap::new();
    for (name, bytes) in &files_v2 {
        let path = if *name == "globalresources_en.embb" {
            "globalbundles\\globalresources_en.embb"
        } else if *name == "globalresources_en.bndlxml05" {
            "globalbundles\\globalresources_en.bndlxml05"
        } else {
            continue;
        };
        hot_targets.insert(path.to_string(), bytes.clone());
    }
    assert_archive_patched(
        &original_hotchunk,
        &root.join("hotchunk_Patch.arch05"),
        &hot_targets,
    );
    assert!(check_archive(root, &game_v2, &mod_v2).ok);
    let restore = restore_archive(root, &game_v2).unwrap();
    assert_eq!(restore.outcome, RestoreOutcome::Restored);
    assert_eq!(
        fs::read(root.join("hotchunk_Patch.arch05")).unwrap(),
        original_hotchunk
    );
    assert_eq!(
        fs::read(root.join("ui_assets.arch05")).unwrap(),
        original_ui
    );
    for (rel, original) in &fake.loose_bytes {
        assert_eq!(&fs::read(root.join(rel)).unwrap(), original);
    }
    assert!(!root.join("_ellinify_backup").exists());
}

#[test]
fn loose_only_layout_install_check_restore() {
    let temp = tempfile::tempdir().unwrap();
    let files = testkit::fixture_payload_files_som();
    let (game, game_mod, payload_dir) = som_fixture(temp.path(), &files, "0.1.0");
    let root = temp.path().join("game");
    fs::create_dir_all(&root).unwrap();
    testkit::write_som_stock_config(&root);
    let global = ltar05::build_archive_bytes(&[(
        "globalbundles\\base_assets.embb".to_string(),
        vec![1, 2, 3],
    )])
    .unwrap();
    fs::write(root.join("global.arch05"), &global).unwrap();
    let mut loose = BTreeMap::new();
    for &(rel, name) in ARCHIVE_LOOSE_FILES {
        let bytes = format!("LOOSE-STOCK-{name}").into_bytes();
        let path = root.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, &bytes).unwrap();
        loose.insert(rel.to_string(), bytes);
    }
    let report = install_archive(&root, &game, &game_mod, &payload_dir).unwrap();
    assert!(!report.already_installed);
    assert!(report.patched_archives.is_empty());
    assert_eq!(report.replaced_loose.len(), 4);
    assert_eq!(fs::read(root.join("global.arch05")).unwrap(), global);
    for &(rel, name) in ARCHIVE_LOOSE_FILES {
        assert_eq!(fs::read(root.join(rel)).unwrap(), payload_bytes(name));
    }
    let check = check_archive(&root, &game, &game_mod);
    assert!(check.ok);
    assert!(check
        .items
        .iter()
        .all(|item| item.status == CheckItemStatus::Ok));
    assert!(check.items.iter().any(|item| item.id.starts_with("loose:")));
    assert!(!check
        .items
        .iter()
        .any(|item| item.id.starts_with("archive:")));
    let restore = restore_archive(&root, &game).unwrap();
    assert_eq!(restore.outcome, RestoreOutcome::Restored);
    assert_eq!(restore.restored_files.len(), 4);
    for (rel, bytes) in &loose {
        assert_eq!(&fs::read(root.join(rel)).unwrap(), bytes);
    }
    assert!(!root.join("_ellinify_backup").exists());
}

#[test]
fn payload_and_layout_preflight_errors_leave_game_untouched() {
    let temp = tempfile::tempdir().unwrap();
    let files = testkit::fixture_payload_files_som();
    let (game, game_mod, payload_dir) = som_fixture(temp.path(), &files, "0.1.0");
    let fake = make_fake_game(&temp.path().join("game"), true);

    fs::remove_file(payload_dir.join("font_latin.embb")).unwrap();
    let error = install_archive(&fake.root, &game, &game_mod, &payload_dir).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_EXTRACT_FAILED");
    assert_game_untouched(&fake);

    fs::write(payload_dir.join("font_latin.embb"), b"wrong bytes").unwrap();
    let error = install_archive(&fake.root, &game, &game_mod, &payload_dir).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_HASH_MISMATCH");
    assert_game_untouched(&fake);

    let error = install_archive(
        &fake.root,
        &game,
        &game_mod,
        &temp.path().join("no-such-payload"),
    )
    .unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_EXTRACT_FAILED");
    assert_game_untouched(&fake);

    let (game2, game_mod2, payload_dir2) = som_fixture(&temp.path().join("ok"), &files, "0.1.0");
    let empty_root = temp.path().join("empty-game");
    fs::create_dir_all(&empty_root).unwrap();
    testkit::write_som_stock_config(&empty_root);
    let global = ltar05::build_archive_bytes(&[
        ("globalbundles\\base_assets.embb".to_string(), vec![5; 100]),
        (
            "interface\\bundles\\gfx\\font_latin_extra.embb".to_string(),
            b"fuzzy".to_vec(),
        ),
    ])
    .unwrap();
    fs::write(empty_root.join("global.arch05"), &global).unwrap();
    let error = install_archive(&empty_root, &game2, &game_mod2, &payload_dir2).unwrap_err();
    assert_eq!(error.code(), "ARCHIVE_MODE_UNAVAILABLE");
    assert!(error
        .detail()
        .contains("expected game assets were not found"));
    assert!(error.detail().contains("Related entries that DO exist"));
    assert!(!empty_root.join("_ellinify_backup").exists());
    assert_eq!(fs::read(empty_root.join("global.arch05")).unwrap(), global);

    let sow_files = testkit::fixture_payload_files_sow();
    let payload_dir_sow =
        testkit::write_fixture_payload_dir(temp.path().join("sow-payload"), &sow_files);
    let sow_zip = testkit::write_payload_zip(temp.path().join("sow.zip"), &sow_files);
    let sow_game = testkit::sow_built_game_with_zip("file:///tmp/sow.zip", &sow_zip);
    let sow_mod = sow_game.mods[0].clone();
    let error = install_archive(&fake.root, &sow_game, &sow_mod, &payload_dir_sow).unwrap_err();
    assert_eq!(error.code(), "ARCHIVE_MODE_UNAVAILABLE");
    assert_game_untouched(&fake);
    let check = check_archive(&fake.root, &sow_game, &sow_mod);
    assert!(!check.ok);
    assert!(check
        .items
        .iter()
        .any(|item| item.id == "archive_mode" && item.status == CheckItemStatus::Fail));
    let state = detect_archive_state(&fake.root, &sow_game, &sow_mod).unwrap();
    assert_eq!(state.status, InstallStatus::Unsupported);
    let restore = restore_archive(&fake.root, &sow_game).unwrap();
    assert_eq!(restore.outcome, RestoreOutcome::NothingToRestore);
}

#[test]
fn unreadable_archive_is_skipped_with_warning() {
    let temp = tempfile::tempdir().unwrap();
    let files = testkit::fixture_payload_files_som();
    let (game, game_mod, payload_dir) = som_fixture(temp.path(), &files, "0.1.0");
    let fake = make_fake_game(&temp.path().join("game"), false);
    fs::write(fake.root.join("global.arch05"), b"not an LTAR archive").unwrap();
    let report = install_archive(&fake.root, &game, &game_mod, &payload_dir).unwrap();
    assert!(!report.already_installed);
    assert_eq!(report.patched_archives.len(), 2);
    assert_eq!(report.warnings.len(), 1);
    assert!(report.warnings[0].contains("could not be read"));
    assert!(check_archive(&fake.root, &game, &game_mod).ok);
    let restore = restore_archive(&fake.root, &game).unwrap();
    assert_eq!(restore.outcome, RestoreOutcome::Restored);
    assert_eq!(
        fs::read(fake.root.join("global.arch05")).unwrap(),
        b"not an LTAR archive"
    );
}

#[test]
fn overlay_backup_and_legacy_install_are_refused() {
    let temp = tempfile::tempdir().unwrap();
    let files = testkit::fixture_payload_files_som();
    let (game, game_mod, payload_dir) = som_fixture(temp.path(), &files, "0.1.0");
    let fake = make_fake_game(&temp.path().join("game"), true);
    write_overlay_backup(&fake.root);
    let error = install_archive(&fake.root, &game, &game_mod, &payload_dir).unwrap_err();
    assert_eq!(error.code(), "BACKUP_EXISTS");
    assert_game_untouched_ignoring_backup(&fake);
    let error = restore_archive(&fake.root, &game).unwrap_err();
    assert_eq!(error.code(), "RESTORE_REFUSED");
    let check = check_archive(&fake.root, &game, &game_mod);
    assert!(!check.ok);
    assert!(check
        .items
        .iter()
        .any(|item| item.id == "manifest" && item.status == CheckItemStatus::Fail));
    let state = detect_archive_state(&fake.root, &game, &game_mod).unwrap();
    assert_eq!(state.status, InstallStatus::NotInstalled);
    assert_eq!(state.mode, Some(InstallMode::Overlay));
    assert!(state.check.is_none());

    let legacy_root = temp.path().join("legacy-game");
    let legacy_fake = make_fake_game(&legacy_root, true);
    fs::create_dir_all(legacy_root.join("_greek_mod_backup")).unwrap();
    fs::write(legacy_root.join("_greek_mod_backup/manifest.json"), b"{}").unwrap();
    let error = install_archive(&legacy_root, &game, &game_mod, &payload_dir).unwrap_err();
    assert_eq!(error.code(), "LEGACY_INSTALL_PRESENT");
    assert_game_untouched_ignoring_backup(&legacy_fake);
    assert!(!legacy_root.join("_ellinify_backup").exists());
}

fn assert_game_untouched_ignoring_backup(fake: &FakeGame) {
    for (rel, bytes) in &fake.archive_bytes {
        assert_eq!(&fs::read(fake.root.join(rel)).unwrap(), bytes);
    }
    for (rel, bytes) in &fake.loose_bytes {
        assert_eq!(&fs::read(fake.root.join(rel)).unwrap(), bytes);
    }
}

#[test]
fn corrupt_backup_and_missing_manifest_are_refused() {
    let temp = tempfile::tempdir().unwrap();
    let files = testkit::fixture_payload_files_som();
    let (game, game_mod, payload_dir) = som_fixture(temp.path(), &files, "0.1.0");

    let fake = make_fake_game(&temp.path().join("game-corrupt-backup"), false);
    install_archive(&fake.root, &game, &game_mod, &payload_dir).unwrap();
    let installed_hot = fs::read(fake.root.join("hotchunk_Patch.arch05")).unwrap();
    fs::write(
        fake.root
            .join("_ellinify_backup/files/hotchunk_Patch.arch05"),
        b"corrupted backup bytes",
    )
    .unwrap();
    let check = check_archive(&fake.root, &game, &game_mod);
    assert!(!check.ok);
    assert!(check
        .items
        .iter()
        .any(|item| item.id == "backup" && item.status == CheckItemStatus::Fail));
    let state = detect_archive_state(&fake.root, &game, &game_mod).unwrap();
    assert_eq!(state.status, InstallStatus::BackupDamaged);
    let error = restore_archive(&fake.root, &game).unwrap_err();
    assert_eq!(error.code(), "BACKUP_DAMAGED");
    assert_eq!(
        fs::read(fake.root.join("hotchunk_Patch.arch05")).unwrap(),
        installed_hot
    );
    let error = install_archive(&fake.root, &game, &game_mod, &payload_dir).unwrap_err();
    assert_eq!(error.code(), "BACKUP_DAMAGED");

    let fake = make_fake_game(&temp.path().join("game-corrupt-manifest"), false);
    install_archive(&fake.root, &game, &game_mod, &payload_dir).unwrap();
    fs::write(
        fake.root.join("_ellinify_backup/manifest.json"),
        b"{not valid json",
    )
    .unwrap();
    let check = check_archive(&fake.root, &game, &game_mod);
    assert!(!check.ok);
    assert!(check
        .items
        .iter()
        .any(|item| item.id == "manifest" && item.status == CheckItemStatus::Fail));
    let state = detect_archive_state(&fake.root, &game, &game_mod).unwrap();
    assert_eq!(state.status, InstallStatus::BackupDamaged);
    assert_eq!(
        restore_archive(&fake.root, &game).unwrap_err().code(),
        "BACKUP_DAMAGED"
    );
    assert_eq!(
        install_archive(&fake.root, &game, &game_mod, &payload_dir)
            .unwrap_err()
            .code(),
        "BACKUP_DAMAGED"
    );

    let fake = make_fake_game(&temp.path().join("game-missing-manifest"), false);
    fs::create_dir_all(fake.root.join("_ellinify_backup/files")).unwrap();
    assert_eq!(
        install_archive(&fake.root, &game, &game_mod, &payload_dir)
            .unwrap_err()
            .code(),
        "BACKUP_DAMAGED"
    );
    assert_eq!(
        restore_archive(&fake.root, &game).unwrap_err().code(),
        "BACKUP_DAMAGED"
    );
    let check = check_archive(&fake.root, &game, &game_mod);
    assert!(!check.ok);
    assert!(check
        .items
        .iter()
        .any(|item| item.id == "manifest" && item.status == CheckItemStatus::Fail));
    let state = detect_archive_state(&fake.root, &game, &game_mod).unwrap();
    assert_eq!(state.status, InstallStatus::BackupDamaged);
}

#[test]
fn tampered_archive_and_loose_file_detected_refused_reinstall_and_restorable() {
    let temp = tempfile::tempdir().unwrap();
    let files = testkit::fixture_payload_files_som();
    let (game, game_mod, payload_dir) = som_fixture(temp.path(), &files, "0.1.0");
    let fake = make_fake_game(&temp.path().join("game"), true);
    let root = &fake.root;
    let original_hot = fake.archive_bytes["hotchunk_Patch.arch05"].clone();
    install_archive(root, &game, &game_mod, &payload_dir).unwrap();

    let tampered_hot = [
        fs::read(root.join("hotchunk_Patch.arch05")).unwrap(),
        b"TAMPER".to_vec(),
    ]
    .concat();
    fs::write(root.join("hotchunk_Patch.arch05"), &tampered_hot).unwrap();
    let check = check_archive(root, &game, &game_mod);
    assert!(!check.ok);
    assert!(check
        .items
        .iter()
        .any(|item| item.id == "archive:hotchunk_Patch.arch05"
            && item.status == CheckItemStatus::Fail));
    assert!(check.items.iter().any(|item| item
        .id
        .starts_with("archive_entry:hotchunk_Patch.arch05::")
        && item.status == CheckItemStatus::Ok));
    let state = detect_archive_state(root, &game, &game_mod).unwrap();
    assert_eq!(state.status, InstallStatus::NeedsRepair);
    let error = install_archive(root, &game, &game_mod, &payload_dir).unwrap_err();
    assert_eq!(error.code(), "INSTALL_FAILED");
    assert!(error
        .detail()
        .contains("changed since the last archive install"));
    assert_eq!(
        fs::read(root.join("hotchunk_Patch.arch05")).unwrap(),
        tampered_hot
    );
    let restore = restore_archive(root, &game).unwrap();
    assert_eq!(restore.outcome, RestoreOutcome::Restored);
    assert_eq!(
        fs::read(root.join("hotchunk_Patch.arch05")).unwrap(),
        original_hot
    );
    assert!(!root.join("_ellinify_backup").exists());

    install_archive(root, &game, &game_mod, &payload_dir).unwrap();
    let loose_rel = "game/globalbundles/globalresources_en.embb";
    fs::write(root.join(loose_rel), b"FOREIGN-USER-EDIT").unwrap();
    let check = check_archive(root, &game, &game_mod);
    assert!(!check.ok);
    assert!(check.items.iter().any(
        |item| item.id == format!("loose:{loose_rel}") && item.status == CheckItemStatus::Fail
    ));
    let state = detect_archive_state(root, &game, &game_mod).unwrap();
    assert_eq!(state.status, InstallStatus::NeedsRepair);
    let error = install_archive(root, &game, &game_mod, &payload_dir).unwrap_err();
    assert_eq!(error.code(), "INSTALL_FAILED");
    let restore = restore_archive(root, &game).unwrap();
    assert_eq!(restore.outcome, RestoreOutcome::Restored);
    assert_eq!(
        fs::read(root.join(loose_rel)).unwrap(),
        fake.loose_bytes[loose_rel]
    );
    assert!(!root.join("_ellinify_backup").exists());
}

#[test]
fn tampered_archive_with_invalid_structure_is_detected_and_restored() {
    let temp = tempfile::tempdir().unwrap();
    let files = testkit::fixture_payload_files_som();
    let (game, game_mod, payload_dir) = som_fixture(temp.path(), &files, "0.1.0");
    let fake = make_fake_game(&temp.path().join("game"), false);
    let root = &fake.root;
    let original_ui = fake.archive_bytes["ui_assets.arch05"].clone();
    install_archive(root, &game, &game_mod, &payload_dir).unwrap();
    fs::write(root.join("ui_assets.arch05"), b"truncated").unwrap();
    let check = check_archive(root, &game, &game_mod);
    assert!(!check.ok);
    assert!(check
        .items
        .iter()
        .any(|item| item.id == "archive:ui_assets.arch05" && item.status == CheckItemStatus::Fail));
    assert!(check
        .items
        .iter()
        .any(|item| item.id == "archive:ui_assets.arch05:tables"
            && item.status == CheckItemStatus::Fail));
    let state = detect_archive_state(root, &game, &game_mod).unwrap();
    assert_eq!(state.status, InstallStatus::NeedsRepair);
    let restore = restore_archive(root, &game).unwrap();
    assert_eq!(restore.outcome, RestoreOutcome::Restored);
    assert_eq!(
        fs::read(root.join("ui_assets.arch05")).unwrap(),
        original_ui
    );
    assert!(!root.join("_ellinify_backup").exists());
}

#[test]
fn interrupted_manifest_reports_interrupted_and_restores() {
    let temp = tempfile::tempdir().unwrap();
    let files = testkit::fixture_payload_files_som();
    let (game, game_mod, payload_dir) = som_fixture(temp.path(), &files, "0.1.0");
    let fake = make_fake_game(&temp.path().join("game"), true);
    let root = &fake.root;
    let original_hot = fake.archive_bytes["hotchunk_Patch.arch05"].clone();
    install_archive(root, &game, &game_mod, &payload_dir).unwrap();
    let mut manifest = manifest_of(root);
    manifest.status = ManifestStatus::Installing;
    let mut text = serde_json::to_string_pretty(&manifest).unwrap();
    text.push('\n');
    fs::write(root.join("_ellinify_backup/manifest.json"), text).unwrap();

    let check = check_archive(root, &game, &game_mod);
    assert!(!check.ok);
    assert!(check
        .items
        .iter()
        .any(|item| item.id == "status" && item.status == CheckItemStatus::Fail));
    let state = detect_archive_state(root, &game, &game_mod).unwrap();
    assert_eq!(state.status, InstallStatus::Interrupted);
    let error = install_archive(root, &game, &game_mod, &payload_dir).unwrap_err();
    assert_eq!(error.code(), "INSTALL_INTERRUPTED");
    let restore = restore_archive(root, &game).unwrap();
    assert_eq!(restore.outcome, RestoreOutcome::Restored);
    assert_eq!(
        fs::read(root.join("hotchunk_Patch.arch05")).unwrap(),
        original_hot
    );
    assert!(!root.join("_ellinify_backup").exists());
}

#[cfg(unix)]
#[test]
fn write_failure_rolls_back_archives_and_removes_fresh_backup() {
    use std::os::unix::fs::PermissionsExt;
    let temp = tempfile::tempdir().unwrap();
    let files = testkit::fixture_payload_files_som();
    let (game, game_mod, payload_dir) = som_fixture(temp.path(), &files, "0.1.0");
    let fake = make_fake_game(&temp.path().join("game"), true);
    let root = &fake.root;
    let locked_dir = root.join("game/globalbundles");
    fs::set_permissions(&locked_dir, fs::Permissions::from_mode(0o555)).unwrap();
    assert!(
        !write_probe_writable(&locked_dir),
        "rollback test requires a non-root user so a read-only folder blocks writes"
    );
    let error = install_archive(root, &game, &game_mod, &payload_dir).unwrap_err();
    fs::set_permissions(&locked_dir, fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(error.code(), "INSTALL_FAILED");
    assert!(error.detail().contains("rolled back"));
    assert_eq!(
        fs::read(root.join("hotchunk_Patch.arch05")).unwrap(),
        fake.archive_bytes["hotchunk_Patch.arch05"]
    );
    assert_eq!(
        fs::read(root.join("ui_assets.arch05")).unwrap(),
        fake.archive_bytes["ui_assets.arch05"]
    );
    for (rel, bytes) in &fake.loose_bytes {
        assert_eq!(&fs::read(root.join(rel)).unwrap(), bytes);
    }
    assert!(!root.join("_ellinify_backup").exists());
    let names: Vec<String> = fs::read_dir(root)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert!(names.iter().all(|name| !name.ends_with(".tmp")));
}

#[test]
fn archive_style_switch_full_subtitles_preserves_backup_and_restores() {
    let temp = tempfile::tempdir().unwrap();
    let files = testkit::fixture_payload_files_som();
    let (game, game_mod, payload_dir) = som_fixture(temp.path(), &files, "0.2.0");
    let fake = make_fake_game(&temp.path().join("game"), true);
    let root = &fake.root;
    let original_hot = fake.archive_bytes["hotchunk_Patch.arch05"].clone();
    let original_ui = fake.archive_bytes["ui_assets.arch05"].clone();

    let first = install_archive(root, &game, &game_mod, &payload_dir).unwrap();
    assert!(!first.already_installed);
    let manifest = manifest_of(root);
    assert_eq!(manifest.style.as_deref(), Some("full"));
    assert!(check_archive(root, &game, &game_mod).ok);

    let mismatch = check_archive_with_style(root, &game, &game_mod, Some("subtitles"));
    assert!(!mismatch.ok);
    assert!(mismatch
        .items
        .iter()
        .any(|item| item.id == "style" && item.status == CheckItemStatus::Fail));
    let state = detect_archive_state(root, &game, &game_mod).unwrap();
    assert_eq!(state.installed_style.as_deref(), Some("full"));

    let switched =
        install_archive_with_style(root, &game, &game_mod, &payload_dir, Some("subtitles"))
            .unwrap();
    assert!(!switched.already_installed);
    assert_eq!(
        switched.payload_files,
        vec![
            "globalresources_en.subtitles.embb",
            "globalresources_en.subtitles.bndlxml05",
            "font_latin.embb",
            "font_latin.bndlxml05"
        ]
    );
    assert_eq!(switched.patched_archives.len(), 1);
    assert_eq!(switched.patched_archives[0].path, "hotchunk_Patch.arch05");
    assert_eq!(switched.replaced_loose.len(), 2);
    let manifest = manifest_of(root);
    assert_eq!(manifest.style.as_deref(), Some("subtitles"));
    assert_eq!(
        manifest.payloads["globalresources_en.subtitles.embb"].sha256,
        sha256_bytes(&payload_bytes("globalresources_en.subtitles.embb"))
    );
    let patched = fs::read(root.join("hotchunk_Patch.arch05")).unwrap();
    assert_eq!(
        original_entry_data(&patched, "globalbundles\\globalresources_en.embb"),
        payload_bytes("globalresources_en.subtitles.embb")
    );
    assert_eq!(
        original_entry_data(&patched, "globalbundles\\globalresources_en.bndlxml05"),
        payload_bytes("globalresources_en.subtitles.bndlxml05")
    );
    assert_eq!(
        fs::read(root.join("game/globalbundles/globalresources_en.embb")).unwrap(),
        payload_bytes("globalresources_en.subtitles.embb")
    );
    assert_eq!(
        fs::read(root.join("_ellinify_backup/files/hotchunk_Patch.arch05")).unwrap(),
        original_hot
    );
    assert!(check_archive(root, &game, &game_mod).ok);
    let state = detect_archive_state(root, &game, &game_mod).unwrap();
    assert_eq!(state.status, InstallStatus::Installed);
    assert_eq!(state.installed_style.as_deref(), Some("subtitles"));

    let switched_back =
        install_archive_with_style(root, &game, &game_mod, &payload_dir, Some("full")).unwrap();
    assert_eq!(switched_back.patched_archives.len(), 1);
    assert_eq!(switched_back.replaced_loose.len(), 2);
    let manifest = manifest_of(root);
    assert_eq!(manifest.style.as_deref(), Some("full"));
    let patched = fs::read(root.join("hotchunk_Patch.arch05")).unwrap();
    assert_eq!(
        original_entry_data(&patched, "globalbundles\\globalresources_en.embb"),
        payload_bytes("globalresources_en.embb")
    );
    assert!(check_archive(root, &game, &game_mod).ok);

    let restore = restore_archive(root, &game).unwrap();
    assert_eq!(restore.outcome, RestoreOutcome::Restored);
    assert_eq!(
        fs::read(root.join("hotchunk_Patch.arch05")).unwrap(),
        original_hot
    );
    assert_eq!(
        fs::read(root.join("ui_assets.arch05")).unwrap(),
        original_ui
    );
    for (rel, original) in &fake.loose_bytes {
        assert_eq!(&fs::read(root.join(rel)).unwrap(), original);
    }
    assert!(!root.join("_ellinify_backup").exists());
}

fn flip_first_byte(path: &Path, restore_mtime: Option<std::time::SystemTime>) {
    let mut file = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(path)
        .unwrap();
    let old_mtime = fs::metadata(path).unwrap().modified().unwrap();
    let mut first = [0_u8; 1];
    std::io::Read::read_exact(&mut file, &mut first).unwrap();
    first[0] ^= 0xFF;
    file.seek(SeekFrom::Start(0)).unwrap();
    file.write_all(&first).unwrap();
    file.sync_all().unwrap();
    file.set_modified(restore_mtime.unwrap_or(old_mtime))
        .unwrap();
}

#[test]
fn fast_state_detection_checks_metadata_and_full_check_catches_same_size_tamper() {
    let temp = tempfile::tempdir().unwrap();
    let files = testkit::fixture_payload_files_som();
    let (game, game_mod, payload_dir) = som_fixture(temp.path(), &files, "0.1.0");
    let fake = make_fake_game(&temp.path().join("game"), true);
    let root = &fake.root;
    install_archive(root, &game, &game_mod, &payload_dir).unwrap();

    let fast = detect_archive_state_fast(root, &game, &game_mod).unwrap();
    assert_eq!(fast.status, InstallStatus::Installed);
    let fast_check = fast.check.as_ref().unwrap();
    assert!(fast_check.ok);
    let fast_archive_item = fast_check
        .items
        .iter()
        .find(|item| item.id == "archive:ui_assets.arch05")
        .unwrap();
    assert_eq!(fast_archive_item.status, CheckItemStatus::Ok);
    assert!(fast_archive_item
        .detail
        .as_deref()
        .is_some_and(|detail| detail.contains("fast check")));
    assert!(fast_check.items.iter().any(|item| item.id
        == "archive_entry:ui_assets.arch05::interface\\bundles\\gfx\\font_latin.embb"));

    // Same-size content tamper in a loose file is invisible to metadata-only detection.
    let loose_rel = "game/globalbundles/globalresources_en.embb";
    flip_first_byte(&root.join(loose_rel), None);
    assert!(check_archive(root, &game, &game_mod)
        .items
        .iter()
        .any(
            |item| item.id == format!("loose:{loose_rel}") && item.status == CheckItemStatus::Fail
        ));
    let fast_check = check_archive_fast(root, &game, &game_mod);
    assert!(fast_check.ok);
    let fast_after = detect_archive_state_fast(root, &game, &game_mod).unwrap();
    assert_eq!(fast_after.status, InstallStatus::Installed);
    assert_eq!(
        detect_archive_state(root, &game, &game_mod).unwrap().status,
        InstallStatus::NeedsRepair
    );

    // A size change in a backup file is caught even by fast detection.
    let backup_hot = root.join("_ellinify_backup/files/hotchunk_Patch.arch05");
    let mut bytes = fs::read(&backup_hot).unwrap();
    bytes.extend_from_slice(b"TAMPER");
    fs::write(&backup_hot, bytes).unwrap();
    assert_eq!(
        detect_archive_state_fast(root, &game, &game_mod)
            .unwrap()
            .status,
        InstallStatus::BackupDamaged
    );
}

#[test]
fn cached_state_detection_reuses_hashes_until_size_or_mtime_changes() {
    let temp = tempfile::tempdir().unwrap();
    let files = testkit::fixture_payload_files_som();
    let (game, game_mod, payload_dir) = som_fixture(temp.path(), &files, "0.1.0");
    let fake = make_fake_game(&temp.path().join("game"), true);
    let root = &fake.root;
    install_archive(root, &game, &game_mod, &payload_dir).unwrap();

    let cache_path = temp.path().join("hash-cache.json");
    let mut cache = HashCache::load(&cache_path);
    let first = detect_archive_state_cached(root, &game, &game_mod, &mut cache).unwrap();
    assert_eq!(first.status, InstallStatus::Installed);
    cache.save_if_dirty();
    assert!(cache_path.is_file());

    // Same-size content change with restored mtime hits the cached digest.
    let loose = root.join("game/globalbundles/globalresources_en.embb");
    let old_mtime = fs::metadata(&loose).unwrap().modified().unwrap();
    flip_first_byte(&loose, Some(old_mtime));
    let mut cache = HashCache::load(&cache_path);
    let cached_hit = detect_archive_state_cached(root, &game, &game_mod, &mut cache).unwrap();
    assert_eq!(cached_hit.status, InstallStatus::Installed);

    // Any mtime change invalidates the entry and forces re-hashing.
    fs::OpenOptions::new()
        .write(true)
        .open(&loose)
        .unwrap()
        .set_modified(old_mtime + Duration::from_secs(2))
        .unwrap();
    let mut cache = HashCache::load(&cache_path);
    let cache_miss = detect_archive_state_cached(root, &game, &game_mod, &mut cache).unwrap();
    assert_eq!(cache_miss.status, InstallStatus::NeedsRepair);
}
