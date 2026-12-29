use std::fs;
use std::path::PathBuf;

use ellinify_core::detect::{
    detect_manual, has_archcfg, validate_game_dir, validate_manual_dir, DetectSource,
};
use ellinify_core::testkit::{
    built_game_from_source, make_som_game, make_sow_game, som_source_game, sow_source_game,
};

fn touch(path: &PathBuf) {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).unwrap();
    }
    fs::write(path, b"fixture").unwrap();
}

#[test]
fn valid_game_fixtures_pass_for_both_games() {
    let temp = tempfile::tempdir().unwrap();
    let som_dir = make_som_game(temp.path().join("som"));
    let sow_dir = make_sow_game(temp.path().join("sow"));

    let som_result = validate_game_dir(&som_source_game(), &som_dir);
    assert!(som_result.ok, "{:?}", som_result.problems);
    assert!(som_result.problems.is_empty());

    let sow_result = validate_game_dir(&sow_source_game(), &sow_dir);
    assert!(sow_result.ok, "{:?}", sow_result.problems);
    assert!(sow_result.problems.is_empty());

    assert!(has_archcfg(&som_dir));
    assert!(has_archcfg(&sow_dir));

    let built_som = built_game_from_source(&som_source_game(), Vec::new());
    assert!(validate_game_dir(&built_som, &som_dir).ok);
}

#[test]
fn strong_marker_or_loose_glob_is_enough() {
    let temp = tempfile::tempdir().unwrap();
    let som_game = som_source_game();
    let sow_game = sow_source_game();

    let strong_only = temp.path().join("strong-only");
    touch(&strong_only.join("ShadowOfMordor.exe"));
    assert!(validate_game_dir(&som_game, &strong_only).ok);

    let strong_x64_only = temp.path().join("strong-x64-only");
    touch(&strong_x64_only.join("x64/ShadowOfWar.exe"));
    assert!(validate_game_dir(&sow_game, &strong_x64_only).ok);

    let loose_som = temp.path().join("loose-som");
    touch(&loose_som.join("global.arch05"));
    let loose_result = validate_game_dir(&som_game, &loose_som);
    assert!(loose_result.ok, "{:?}", loose_result.problems);
    assert!(!has_archcfg(&loose_som));

    let loose_som_case = temp.path().join("loose-som-case");
    touch(&loose_som_case.join("Global.Arch05"));
    assert!(validate_game_dir(&som_game, &loose_som_case).ok);

    let loose_sow_root = temp.path().join("loose-sow-root");
    touch(&loose_sow_root.join("Global.Arch06"));
    assert!(validate_game_dir(&sow_game, &loose_sow_root).ok);

    let loose_sow_x64 = temp.path().join("loose-sow-x64");
    touch(&loose_sow_x64.join("x64/custom.arch06"));
    assert!(validate_game_dir(&sow_game, &loose_sow_x64).ok);
}

#[test]
fn wrong_or_empty_folders_are_invalid_with_problems() {
    let temp = tempfile::tempdir().unwrap();
    let som_game = som_source_game();
    let sow_game = sow_source_game();

    let empty = temp.path().join("empty");
    fs::create_dir_all(&empty).unwrap();
    let empty_result = validate_game_dir(&som_game, &empty);
    assert!(!empty_result.ok);
    assert!(!empty_result.problems.is_empty());

    let wrong_game = temp.path().join("wrong-game");
    touch(&wrong_game.join("x64/ShadowOfWar.exe"));
    touch(&wrong_game.join("Game.arch06"));
    let wrong_result = validate_game_dir(&som_game, &wrong_game);
    assert!(!wrong_result.ok);
    assert!(!wrong_result.problems.is_empty());

    let wrong_direction = temp.path().join("wrong-direction");
    touch(&wrong_direction.join("global.arch05"));
    let wrong_direction_result = validate_game_dir(&sow_game, &wrong_direction);
    assert!(!wrong_direction_result.ok);
    assert!(!wrong_direction_result.problems.is_empty());

    let missing = temp.path().join("does-not-exist");
    let missing_result = validate_game_dir(&som_game, &missing);
    assert!(!missing_result.ok);
    assert_eq!(missing_result.problems.len(), 1);

    let file_path = temp.path().join("not-a-folder");
    fs::write(&file_path, b"file").unwrap();
    let file_result = validate_game_dir(&som_game, &file_path);
    assert!(!file_result.ok);
    assert_eq!(file_result.problems.len(), 1);

    assert!(!has_archcfg(&empty));
    assert!(!has_archcfg(&missing));
}

#[test]
fn nested_markers_and_globs_do_not_escape_game_dir() {
    let temp = tempfile::tempdir().unwrap();
    let som_game = som_source_game();
    let outside = temp.path().join("outside");
    touch(&outside.join("ShadowOfMordor.exe"));
    let game_dir = temp.path().join("game");
    fs::create_dir_all(&game_dir).unwrap();

    let mut relative_marker = som_game.clone();
    relative_marker.validation.strong_markers = vec!["../outside/ShadowOfMordor.exe".to_string()];
    relative_marker.validation.loose_globs = vec!["../outside/*.exe".to_string()];
    let result = validate_game_dir(&relative_marker, &game_dir);
    assert!(!result.ok);
}

#[test]
fn manual_override_uses_same_validation_and_keeps_source() {
    let temp = tempfile::tempdir().unwrap();
    let som_dir = make_som_game(temp.path().join("som-manual"));
    let som_game = som_source_game();

    let validation = validate_manual_dir(&som_game, &som_dir);
    assert!(validation.ok, "{:?}", validation.problems);
    assert!(validation.problems.is_empty());

    let candidate = detect_manual(&som_game, &som_dir);
    assert_eq!(candidate.path, som_dir);
    assert_eq!(candidate.source, DetectSource::Manual);
    assert_eq!(candidate.source.as_str(), "manual");
    assert!(candidate.valid);
    assert!(candidate.problems.is_empty());

    let fake = temp.path().join("fake");
    fs::create_dir_all(&fake).unwrap();
    let fake_validation = validate_manual_dir(&som_game, &fake);
    assert!(!fake_validation.ok);
    assert!(!fake_validation.problems.is_empty());

    let fake_candidate = detect_manual(&som_game, &fake);
    assert_eq!(fake_candidate.source, DetectSource::Manual);
    assert!(!fake_candidate.valid);
    assert!(!fake_candidate.problems.is_empty());

    let sow_game = sow_source_game();
    let sow_dir = make_sow_game(temp.path().join("sow-manual"));
    assert!(validate_manual_dir(&sow_game, &sow_dir).ok);
}
