use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use ellinify_core::detect::{detect_steam, validate_game_dir, DetectEnv};
use ellinify_core::install::{check_overlay, install_overlay_with_style, restore_mod};
use ellinify_core::testkit;
use ellinify_core::types::{BuiltGame, Platform, RestoreKind, RestoreOutcome};

#[derive(Debug, PartialEq, Eq)]
enum TreeEntry {
    Dir,
    File(Vec<u8>),
}

fn snapshot(root: &Path) -> BTreeMap<String, TreeEntry> {
    fn visit(root: &Path, dir: &Path, entries: &mut BTreeMap<String, TreeEntry>) {
        let mut items: Vec<_> = fs::read_dir(dir).unwrap().map(|e| e.unwrap()).collect();
        items.sort_by_key(|entry| entry.file_name());
        for entry in items {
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
            } else {
                entries.insert(rel, TreeEntry::File(fs::read(&path).unwrap()));
            }
        }
    }
    let mut entries = BTreeMap::new();
    visit(root, root, &mut entries);
    entries
}

fn touch(path: &Path) {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).unwrap();
    }
    fs::write(path, b"fixture").unwrap();
}

fn write_appmanifest(library: &Path, app_id: &str, installdir: &str) {
    let path = library
        .join("steamapps")
        .join(format!("appmanifest_{app_id}.acf"));
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).unwrap();
    }
    fs::write(
        path,
        format!(
            "\"AppState\"\n{{\n  \"appid\" \"{app_id}\"\n  \"installdir\" \"{installdir}\"\n}}\n"
        ),
    )
    .unwrap();
}

fn linux_env(root: PathBuf) -> DetectEnv {
    DetectEnv {
        home: None,
        xdg_data_home: None,
        steam_roots: vec![root],
        platform: Platform::Linux,
        registry: None,
    }
}

fn edition_layouts(game_id: &str, root: &Path) -> [PathBuf; 2] {
    let standard = if game_id == testkit::SOW_GAME_ID {
        testkit::make_sow_game(root.join("standard"))
    } else {
        testkit::make_som_game(root.join("standard"))
    };
    let complete = root.join("complete");
    fs::create_dir_all(&complete).unwrap();
    if game_id == testkit::SOW_GAME_ID {
        testkit::make_sow_game(&complete);
        touch(&complete.join("dlc/story/Desolation.arch06"));
        touch(&complete.join("x64/BladeOfGaladriel.arch06"));
    } else {
        testkit::make_som_game(&complete);
        touch(&complete.join("dlc/BrightLord.arch05"));
        touch(&complete.join("x64/BrightLord.arch05"));
    }
    [standard, complete]
}

#[test]
fn standard_and_complete_edition_layouts_validate_for_both_games() {
    for (game_id, game) in [
        (testkit::SOM_GAME_ID, testkit::som_source_game()),
        (testkit::SOW_GAME_ID, testkit::sow_source_game()),
    ] {
        let tmp = tempfile::tempdir().unwrap();
        for layout in edition_layouts(game_id, tmp.path()) {
            let result = validate_game_dir(&game, &layout);
            assert!(
                result.ok,
                "{} layout {} rejected: {:?}",
                game_id,
                layout.display(),
                result.problems
            );
        }
    }
}

#[test]
fn steam_detection_accepts_every_edition_folder_name() {
    let tmp = tempfile::tempdir().unwrap();

    // Fallback directory hints cover both common folder spellings.
    let som_root = tmp.path().join("som-root");
    let som_space = testkit::make_som_game(som_root.join("steamapps/common/Shadow of Mordor"));
    let detections = detect_steam(&testkit::som_source_game(), &linux_env(som_root));
    assert_eq!(detections.len(), 1);
    assert!(detections[0].valid);
    assert_eq!(
        fs::canonicalize(&detections[0].path).unwrap(),
        fs::canonicalize(&som_space).unwrap()
    );

    // Authoritative appmanifest installdir works regardless of edition wording.
    for (game_id, game, app_id, installdir) in [
        (
            testkit::SOM_GAME_ID,
            testkit::som_source_game(),
            "241930",
            "Shadow of Mordor GOTY Edition",
        ),
        (
            testkit::SOW_GAME_ID,
            testkit::sow_source_game(),
            "356190",
            "Shadow of War Definitive Edition",
        ),
    ] {
        let root = tmp.path().join(format!("root-{game_id}"));
        write_appmanifest(&root, app_id, installdir);
        let dir = testkit::make_som_game(root.join("steamapps/common").join(installdir));
        let detections = detect_steam(&game, &linux_env(root));
        assert_eq!(detections.len(), 1, "{game_id}");
        assert!(
            detections[0].valid,
            "{game_id}: {:?}",
            detections[0].problems
        );
        assert_eq!(
            fs::canonicalize(&detections[0].path).unwrap(),
            fs::canonicalize(&dir).unwrap()
        );
    }
}

fn built_game(game_id: &str, zip_path: &Path) -> BuiltGame {
    if game_id == testkit::SOW_GAME_ID {
        testkit::sow_built_game_with_zip("file:///ignored.zip", zip_path)
    } else {
        testkit::som_built_game_with_zip("file:///ignored.zip", zip_path)
    }
}

fn make_game(game_id: &str, root: PathBuf) -> PathBuf {
    if game_id == testkit::SOW_GAME_ID {
        testkit::make_sow_game(root)
    } else {
        testkit::make_som_game(root)
    }
}

#[test]
fn every_mod_and_style_installs_and_restores_on_every_edition_layout() {
    for game_id in [testkit::SOM_GAME_ID, testkit::SOW_GAME_ID] {
        let files = testkit::fixture_payload_files_for(game_id);
        for complete_edition in [false, true] {
            let tmp = tempfile::tempdir().unwrap();
            let game_dir = make_game(game_id, tmp.path().join("game"));
            if complete_edition {
                if game_id == testkit::SOW_GAME_ID {
                    touch(&game_dir.join("dlc/story/Desolation.arch06"));
                    touch(&game_dir.join("x64/BladeOfGaladriel.arch06"));
                } else {
                    touch(&game_dir.join("dlc/BrightLord.arch05"));
                    touch(&game_dir.join("x64/BrightLord.arch05"));
                }
            }
            let zip_path = testkit::write_payload_zip(tmp.path().join("payload.zip"), &files);
            let game = built_game(game_id, &zip_path);
            let mod_ = game.mods[0].clone();
            let payload_dir =
                testkit::write_fixture_payload_dir(tmp.path().join("staging"), &files);
            let style_ids: Vec<String> = mod_.recipe.styles.iter().map(|s| s.id.clone()).collect();

            for style in style_ids {
                let before = snapshot(&game_dir);
                let install =
                    install_overlay_with_style(&game_dir, &game, &mod_, &payload_dir, Some(&style))
                        .unwrap_or_else(|error| {
                            panic!("{game_id} style {style} failed on edition layout: {error}")
                        });
                assert!(install.check.ok, "{game_id} style {style}");
                let check = check_overlay(&game_dir, &game, &mod_.id);
                assert!(check.ok, "{game_id} style {style}: {check:?}");
                let restored = restore_mod(&game_dir, &game).unwrap();
                assert_eq!(restored.kind, RestoreKind::App);
                assert_eq!(restored.outcome, RestoreOutcome::Restored);
                assert!(restored.kept_files.is_empty());
                assert_eq!(
                    snapshot(&game_dir),
                    before,
                    "{game_id} style {style} complete={complete_edition}"
                );
            }
        }
    }
}
