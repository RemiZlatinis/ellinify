//! A28 independent QA/security tests for the core engine.

#[cfg(unix)]
use std::fs;
#[cfg(unix)]
use std::path::PathBuf;

#[cfg(unix)]
use ellinify_core::fsutil::path_is_within;
use ellinify_core::fsutil::safe_join;
#[cfg(unix)]
use ellinify_core::install::{install_overlay, restore_overlay};
#[cfg(unix)]
use ellinify_core::ltar05;
#[cfg(unix)]
use ellinify_core::testkit;
#[cfg(unix)]
use ellinify_core::types::BuiltGame;

#[cfg(unix)]
fn som_fixture(tmp: &tempfile::TempDir) -> (BuiltGame, PathBuf) {
    let files = testkit::fixture_payload_files_som();
    let zip_path = testkit::write_payload_zip(tmp.path().join("payload.zip"), &files);
    let game = testkit::som_built_game_with_zip("file:///ignored.zip", &zip_path);
    let payload_dir = testkit::write_fixture_payload_dir(tmp.path().join("staging"), &files);
    (game, payload_dir)
}

#[test]
fn safe_join_rejects_drive_prefix_in_any_component() {
    let root = std::path::Path::new("/tmp/game");
    // A drive-relative component inside a nested path is as dangerous as at index 0 on Windows:
    // PathBuf::push replaces the base path when the pushed component has a Windows prefix.
    for rel in ["dir/C:evil", "el_overlay/D:escape.bin", "a/b/c:"] {
        assert!(
            safe_join(root, rel).is_err(),
            "safe_join accepted unsafe Windows drive-prefixed component in {rel:?}"
        );
    }
}

#[cfg(unix)]
#[test]
fn install_overlay_must_not_write_outside_game_dir_via_symlinked_parent() {
    use std::os::unix::fs::symlink;

    let tmp = tempfile::tempdir().unwrap();
    let outside = tmp.path().join("outside");
    fs::create_dir_all(outside.join("x64")).unwrap();
    let outside_cfg = outside.join("x64/default.archcfg");
    fs::write(&outside_cfg, testkit::som_stock_archcfg()).unwrap();

    // A fake game folder whose `x64` directory is a symlink to a folder outside the game.
    let game_dir = tmp.path().join("game");
    fs::create_dir_all(&game_dir).unwrap();
    symlink(outside.join("x64"), game_dir.join("x64")).unwrap();
    fs::write(game_dir.join("ShadowOfMordor.exe"), b"launcher").unwrap();

    // Detection accepts this folder because the symlinked marker resolves to a file.
    let (game, payload_dir) = som_fixture(&tmp);
    let mod_ = game.mods[0].clone();
    let candidate = ellinify_core::detect::detect_manual(&game, &game_dir);
    assert!(candidate.valid, "fixture should look like a valid game dir");

    let before = fs::read(&outside_cfg).unwrap();
    let result = install_overlay(&game_dir, &game, &mod_, &payload_dir);
    assert_eq!(
        fs::read(&outside_cfg).unwrap(),
        before,
        "install wrote to a file outside the game directory through a symlinked parent \
         (result={result:?})"
    );
}

#[cfg(unix)]
#[test]
fn restore_overlay_must_not_write_outside_game_dir_via_symlinked_parent() {
    use std::os::unix::fs::symlink;

    let tmp = tempfile::tempdir().unwrap();
    let game_dir = testkit::make_som_game(tmp.path().join("game"));
    let (game, payload_dir) = som_fixture(&tmp);
    let mod_ = game.mods[0].clone();
    install_overlay(&game_dir, &game, &mod_, &payload_dir).unwrap();

    // Move the real x64 dir outside and replace it with a symlink carrying the installed config.
    let outside = tmp.path().join("outside");
    fs::create_dir_all(&outside).unwrap();
    fs::rename(game_dir.join("x64"), outside.join("x64")).unwrap();
    symlink(outside.join("x64"), game_dir.join("x64")).unwrap();
    let outside_cfg = outside.join("x64/default.archcfg");
    assert!(outside_cfg.is_file());
    let before = fs::read(&outside_cfg).unwrap();

    let result = restore_overlay(&game_dir, &game);
    assert_eq!(
        fs::read(&outside_cfg).unwrap(),
        before,
        "restore wrote to a file outside the game directory through a symlinked parent \
         (result={result:?})"
    );
}

#[cfg(unix)]
#[test]
fn restore_overlay_must_not_delete_outside_game_dir_via_symlinked_overlay_dir() {
    use std::os::unix::fs::symlink;

    let tmp = tempfile::tempdir().unwrap();
    let game_dir = testkit::make_som_game(tmp.path().join("game"));
    let (game, payload_dir) = som_fixture(&tmp);
    let mod_ = game.mods[0].clone();
    install_overlay(&game_dir, &game, &mod_, &payload_dir).unwrap();

    // Move el_overlay outside and put a symlink at the original location.
    let outside = tmp.path().join("outside");
    fs::create_dir_all(&outside).unwrap();
    let moved = outside.join("el_overlay");
    fs::rename(game_dir.join("el_overlay"), &moved).unwrap();
    symlink(&moved, game_dir.join("el_overlay")).unwrap();
    let outside_file = moved.join("globalbundles/globalresources_en.embb");
    assert!(outside_file.is_file());
    let before = fs::read(&outside_file).unwrap();

    let result = restore_overlay(&game_dir, &game);
    assert_eq!(
        fs::read(&outside_file).unwrap_or_default(),
        before,
        "restore deleted a file outside the game directory through a symlinked el_overlay \
         (result={result:?})"
    );
    assert!(outside_file.exists(), "outside overlay file was deleted");
}

#[cfg(unix)]
#[test]
fn install_archive_must_not_write_outside_game_dir_via_symlinked_loose_parent() {
    use std::os::unix::fs::symlink;

    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("game");
    fs::create_dir_all(&root).unwrap();
    testkit::write_som_stock_config(&root);
    fs::write(root.join("x64/ShadowOfMordor.exe"), b"fake exe\n").unwrap();
    fs::write(root.join("ShadowOfMordor.exe"), b"fake launcher\n").unwrap();
    let hotchunk = ltar05::build_archive_bytes(&[
        (
            "globalbundles\\globalresources_en.embb".to_string(),
            b"STOCK-GLOBAL".to_vec(),
        ),
        (
            "globalbundles\\globalresources_en.bndlxml05".to_string(),
            b"STOCK-GLOBAL-MANIFEST".to_vec(),
        ),
    ])
    .unwrap();
    let ui = ltar05::build_archive_bytes(&[
        (
            "interface\\bundles\\gfx\\font_latin.embb".to_string(),
            b"STOCK-FONT".to_vec(),
        ),
        (
            "interface\\bundles\\gfx\\font_latin.bndlxml05".to_string(),
            b"STOCK-FONT-MANIFEST".to_vec(),
        ),
    ])
    .unwrap();
    fs::write(root.join("hotchunk_Patch.arch05"), hotchunk).unwrap();
    fs::write(root.join("ui_assets.arch05"), ui).unwrap();

    // Loose files live outside the game directory behind a symlinked `game` folder.
    let outside_game = tmp.path().join("outside/game");
    fs::create_dir_all(outside_game.join("globalbundles")).unwrap();
    fs::create_dir_all(outside_game.join("interface/bundles/gfx")).unwrap();
    let loose1 = outside_game.join("globalbundles/globalresources_en.embb");
    let loose2 = outside_game.join("interface/bundles/gfx/font_latin.embb");
    fs::write(&loose1, b"OUTSIDE-GLOBAL").unwrap();
    fs::write(&loose2, b"OUTSIDE-FONT").unwrap();
    symlink(&outside_game, root.join("game")).unwrap();

    let files = testkit::fixture_payload_files_som();
    let zip_path = testkit::write_payload_zip(tmp.path().join("payload.zip"), &files);
    let game = testkit::som_built_game_with_zip("file:///ignored.zip", &zip_path);
    let mod_ = game.mods[0].clone();
    let payload_dir = testkit::write_fixture_payload_dir(tmp.path().join("staging"), &files);
    let before1 = fs::read(&loose1).unwrap();
    let before2 = fs::read(&loose2).unwrap();
    let result = ellinify_core::archive::install_archive(&root, &game, &mod_, &payload_dir);
    assert_eq!(
        fs::read(&loose1).unwrap(),
        before1,
        "archive install wrote a loose file outside the game directory through a symlinked \
         parent (result={result:?})"
    );
    assert_eq!(
        fs::read(&loose2).unwrap(),
        before2,
        "archive install wrote a loose file outside the game directory through a symlinked \
         parent (result={result:?})"
    );
}

#[cfg(unix)]
#[test]
fn install_overlay_rejects_symlinked_config_file_and_overlay_dir() {
    use std::os::unix::fs::symlink;

    // Final-component symlink on default.archcfg is rejected as a non-regular file.
    let tmp = tempfile::tempdir().unwrap();
    let outside_cfg = tmp.path().join("outside.archcfg");
    fs::write(&outside_cfg, testkit::som_stock_archcfg()).unwrap();
    let game_dir = tmp.path().join("game");
    fs::create_dir_all(game_dir.join("x64")).unwrap();
    symlink(&outside_cfg, game_dir.join("x64/default.archcfg")).unwrap();
    fs::write(game_dir.join("ShadowOfMordor.exe"), b"launcher").unwrap();
    let (game, payload_dir) = som_fixture(&tmp);
    let mod_ = game.mods[0].clone();
    let before = fs::read(&outside_cfg).unwrap();
    let err = install_overlay(&game_dir, &game, &mod_, &payload_dir).unwrap_err();
    assert_eq!(err.code(), "CONFIG_ARCHCFG_MISSING");
    assert_eq!(fs::read(&outside_cfg).unwrap(), before);

    // Symlinked el_overlay directory is rejected as foreign, outside stays untouched.
    let tmp2 = tempfile::tempdir().unwrap();
    let game_dir2 = testkit::make_som_game(tmp2.path().join("game"));
    let outside_overlay = tmp2.path().join("outside/el_overlay");
    fs::create_dir_all(&outside_overlay).unwrap();
    symlink(&outside_overlay, game_dir2.join("el_overlay")).unwrap();
    let (game2, payload_dir2) = som_fixture(&tmp2);
    let mod2 = game2.mods[0].clone();
    let err = install_overlay(&game_dir2, &game2, &mod2, &payload_dir2).unwrap_err();
    assert_eq!(err.code(), "OVERLAY_FOREIGN_FILES");
    assert_eq!(fs::read_dir(&outside_overlay).unwrap().count(), 0);
}

#[cfg(unix)]
#[test]
fn symlinked_paths_return_unsafe_errors_and_leave_outside_untouched() {
    use std::os::unix::fs::symlink;

    let tmp = tempfile::tempdir().unwrap();
    let outside = tmp.path().join("outside");
    fs::create_dir_all(outside.join("x64")).unwrap();
    let outside_cfg = outside.join("x64/default.archcfg");
    fs::write(&outside_cfg, testkit::som_stock_archcfg()).unwrap();
    let game_dir = tmp.path().join("game");
    fs::create_dir_all(&game_dir).unwrap();
    symlink(outside.join("x64"), game_dir.join("x64")).unwrap();
    fs::write(game_dir.join("ShadowOfMordor.exe"), b"launcher").unwrap();
    let (game, payload_dir) = som_fixture(&tmp);
    let mod_ = game.mods[0].clone();
    let err = install_overlay(&game_dir, &game, &mod_, &payload_dir).unwrap_err();
    assert_eq!(err.code(), "PAYLOAD_UNSAFE_PATH");
    assert_eq!(
        fs::read(&outside_cfg).unwrap(),
        testkit::som_stock_archcfg()
    );

    let tmp2 = tempfile::tempdir().unwrap();
    let game_dir2 = testkit::make_som_game(tmp2.path().join("game"));
    let (game2, payload_dir2) = som_fixture(&tmp2);
    let mod2 = game2.mods[0].clone();
    install_overlay(&game_dir2, &game2, &mod2, &payload_dir2).unwrap();
    let outside2 = tmp2.path().join("outside");
    fs::create_dir_all(&outside2).unwrap();
    fs::rename(game_dir2.join("x64"), outside2.join("x64")).unwrap();
    symlink(outside2.join("x64"), game_dir2.join("x64")).unwrap();
    let outside_cfg2 = outside2.join("x64/default.archcfg");
    let before = fs::read(&outside_cfg2).unwrap();
    let err = restore_overlay(&game_dir2, &game2).unwrap_err();
    assert_eq!(err.code(), "PAYLOAD_UNSAFE_PATH");
    assert_eq!(fs::read(&outside_cfg2).unwrap(), before);

    let tmp3 = tempfile::tempdir().unwrap();
    let game_dir3 = testkit::make_som_game(tmp3.path().join("game"));
    let (game3, payload_dir3) = som_fixture(&tmp3);
    let mod3 = game3.mods[0].clone();
    install_overlay(&game_dir3, &game3, &mod3, &payload_dir3).unwrap();
    let outside3 = tmp3.path().join("outside");
    fs::create_dir_all(&outside3).unwrap();
    let moved = outside3.join("el_overlay");
    fs::rename(game_dir3.join("el_overlay"), &moved).unwrap();
    symlink(&moved, game_dir3.join("el_overlay")).unwrap();
    let outside_file = moved.join("globalbundles/globalresources_en.embb");
    let before3 = fs::read(&outside_file).unwrap();
    let err = restore_overlay(&game_dir3, &game3).unwrap_err();
    assert_eq!(err.code(), "PAYLOAD_UNSAFE_PATH");
    assert_eq!(fs::read(&outside_file).unwrap(), before3);
}

#[cfg(unix)]
#[test]
fn legacy_restore_must_not_write_or_delete_outside_via_symlinked_paths() {
    use std::os::unix::fs::symlink;

    let tmp = tempfile::tempdir().unwrap();
    let game_dir = testkit::make_som_legacy_installed(tmp.path().join("game"));
    let outside = tmp.path().join("outside");
    fs::create_dir_all(&outside).unwrap();
    fs::rename(game_dir.join("x64"), outside.join("x64")).unwrap();
    symlink(outside.join("x64"), game_dir.join("x64")).unwrap();
    let outside_cfg = outside.join("x64/default.archcfg");
    let before = fs::read(&outside_cfg).unwrap();
    let err = ellinify_core::install::restore_legacy(&game_dir).unwrap_err();
    assert_eq!(err.code(), "BACKUP_DAMAGED");
    assert_eq!(fs::read(&outside_cfg).unwrap(), before);

    let tmp2 = tempfile::tempdir().unwrap();
    let game_dir2 = testkit::make_som_legacy_installed(tmp2.path().join("game"));
    let outside2 = tmp2.path().join("outside");
    fs::create_dir_all(&outside2).unwrap();
    let moved = outside2.join("el_overlay");
    fs::rename(game_dir2.join("el_overlay"), &moved).unwrap();
    symlink(&moved, game_dir2.join("el_overlay")).unwrap();
    let outside_file = moved.join("globalbundles/globalresources_en.embb");
    let before2 = fs::read(&outside_file).unwrap();
    let config_before = fs::read(game_dir2.join("x64/default.archcfg")).unwrap();
    let err = ellinify_core::install::restore_legacy(&game_dir2).unwrap_err();
    assert_eq!(err.code(), "BACKUP_DAMAGED");
    assert_eq!(fs::read(&outside_file).unwrap(), before2);
    assert_eq!(
        fs::read(game_dir2.join("x64/default.archcfg")).unwrap(),
        config_before
    );
}

#[test]
fn path_is_within_rejects_symlinked_parent_escape() {
    #[cfg(unix)]
    {
        use std::os::unix::fs::symlink;
        let tmp = tempfile::tempdir().unwrap();
        let game = tmp.path().join("game");
        let outside = tmp.path().join("outside");
        fs::create_dir_all(&game).unwrap();
        fs::create_dir_all(outside.join("x64")).unwrap();
        fs::write(outside.join("x64/default.archcfg"), b"original").unwrap();
        symlink(outside.join("x64"), game.join("x64")).unwrap();
        let candidate = safe_join(&game, "x64/default.archcfg").unwrap();
        assert!(
            !path_is_within(&game, &candidate),
            "path_is_within must flag a path whose parent escapes the game dir"
        );
    }
}
