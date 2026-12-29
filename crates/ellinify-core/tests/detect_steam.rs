use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use ellinify_core::detect::{
    detect_steam, discover_steam_libraries, discover_steam_roots, DetectEnv, DetectSource,
    NoRegistry, RegistryHive, RegistryReader, STEAM_REG_KEY_CURRENT_USER,
    STEAM_REG_KEY_LOCAL_MACHINE, STEAM_REG_VALUE_INSTALLPATH, STEAM_REG_VALUE_STEAMPATH,
};
use ellinify_core::testkit::{make_som_game, make_sow_game, som_source_game, sow_source_game};
use ellinify_core::types::{GameStore, Platform, StoreKind};

fn write_text(path: &Path, text: &str) {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).unwrap();
    }
    fs::write(path, text).unwrap();
}

fn write_appmanifest(library: &Path, app_id: &str, installdir: &str) {
    let path = library
        .join("steamapps")
        .join(format!("appmanifest_{app_id}.acf"));
    write_text(
        &path,
        &format!(
            "\"AppState\"\n{{\n  \"appid\" \"{app_id}\"\n  \"installdir\" \"{installdir}\"\n}}\n"
        ),
    );
}

fn write_libraryfolders(library: &Path, paths: &[&Path]) {
    let mut body = String::from("\"libraryfolders\"\n{\n");
    for (index, path) in paths.iter().enumerate() {
        body.push_str(&format!(
            "  \"{index}\"\n  {{\n    \"path\" \"{}\"\n  }}\n",
            path.display()
        ));
    }
    body.push_str("}\n");
    write_text(&library.join("steamapps/libraryfolders.vdf"), &body);
}

fn linux_env(home: Option<PathBuf>, roots: Vec<PathBuf>) -> DetectEnv {
    DetectEnv {
        home,
        xdg_data_home: None,
        steam_roots: roots,
        platform: Platform::Linux,
        registry: None,
    }
}

fn canonical(path: &Path) -> PathBuf {
    fs::canonicalize(path).unwrap()
}

#[test]
fn discovers_standard_linux_roots_and_dedupes() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path().join("home");
    let roots = [
        home.join(".steam/steam"),
        home.join(".steam/root"),
        home.join(".local/share/Steam"),
        home.join(".var/app/com.valvesoftware.Steam/.local/share/Steam"),
    ];
    for root in &roots {
        fs::create_dir_all(root).unwrap();
    }
    let xdg = temp.path().join("xdg");
    fs::create_dir_all(xdg.join("Steam")).unwrap();

    let mut env = linux_env(Some(home.clone()), Vec::new());
    env.xdg_data_home = Some(xdg.clone());
    let discovered = discover_steam_roots(&env);
    assert_eq!(discovered.len(), 5);
    assert!(discovered.contains(&canonical(&roots[0])));
    assert!(discovered.contains(&canonical(&roots[3])));
    assert!(discovered.contains(&canonical(&xdg.join("Steam"))));

    env.steam_roots = vec![roots[0].clone(), roots[0].clone()];
    let deduped = discover_steam_roots(&env);
    assert_eq!(deduped.len(), 5);
}

#[test]
fn detects_game_in_standard_linux_steam_root() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path().join("home");
    let game_dir = make_som_game(home.join(".local/share/Steam/steamapps/common/ShadowOfMordor"));
    let env = linux_env(Some(home), Vec::new());

    let detections = detect_steam(&som_source_game(), &env);
    assert_eq!(detections.len(), 1);
    let detection = &detections[0];
    assert_eq!(detection.source, DetectSource::Steam);
    assert_eq!(detection.source.as_str(), "steam");
    assert_eq!(canonical(&detection.path), canonical(&game_dir));
    assert!(detection.valid, "{:?}", detection.problems);
    assert!(detection.problems.is_empty());
}

#[test]
fn detects_game_in_secondary_library_and_ignores_missing_libraries() {
    let temp = tempfile::tempdir().unwrap();
    let steam_root = temp.path().join("steam");
    let library_two = temp.path().join("library-two");
    let missing_library = temp.path().join("missing-library");

    write_libraryfolders(&steam_root, &[&library_two, &missing_library]);
    write_appmanifest(&library_two, "241930", "ShadowOfMordor");
    let game_dir = make_som_game(library_two.join("steamapps/common/ShadowOfMordor"));

    let env = linux_env(None, vec![steam_root.clone()]);
    let libraries = discover_steam_libraries(&env);
    assert_eq!(libraries.len(), 2);
    assert!(libraries.contains(&canonical(&steam_root)));
    assert!(libraries.contains(&canonical(&library_two)));

    let detections = detect_steam(&som_source_game(), &env);
    assert_eq!(detections.len(), 1);
    assert_eq!(canonical(&detections[0].path), canonical(&game_dir));
    assert!(detections[0].valid);
}

#[test]
fn parses_legacy_libraryfolders_format_for_detection() {
    let temp = tempfile::tempdir().unwrap();
    let steam_root = temp.path().join("steam");
    let library_two = temp.path().join("legacy-library");
    fs::create_dir_all(&steam_root).unwrap();

    let vdf = format!(
        "\"LibraryFolders\"\n{{\n  \"TimeNextStatsReport\" \"1\"\n  \"1\" \"{}\"\n}}\n",
        library_two.display()
    );
    write_text(&steam_root.join("steamapps/libraryfolders.vdf"), &vdf);
    write_appmanifest(&library_two, "356190", "ShadowOfWar");
    let game_dir = make_sow_game(library_two.join("steamapps/common/ShadowOfWar"));

    let env = linux_env(None, vec![steam_root]);
    let detections = detect_steam(&sow_source_game(), &env);
    assert_eq!(detections.len(), 1);
    assert_eq!(canonical(&detections[0].path), canonical(&game_dir));
    assert!(detections[0].valid);
}

#[test]
fn falls_back_to_hints_when_appmanifest_is_missing_or_malformed() {
    let temp = tempfile::tempdir().unwrap();

    let root_missing = temp.path().join("steam-missing-acf");
    let som_dir = make_som_game(root_missing.join("steamapps/common/ShadowOfMordor"));
    let env = linux_env(None, vec![root_missing]);
    let detections = detect_steam(&som_source_game(), &env);
    assert_eq!(detections.len(), 1);
    assert_eq!(canonical(&detections[0].path), canonical(&som_dir));
    assert!(detections[0].valid);

    let root_malformed = temp.path().join("steam-malformed");
    write_text(
        &root_malformed.join("steamapps/appmanifest_241930.acf"),
        "\"AppState\" { \"installdir\" \"unterminated",
    );
    write_text(
        &root_malformed.join("steamapps/libraryfolders.vdf"),
        "not valid {{{",
    );
    let sow_dir = make_sow_game(root_malformed.join("steamapps/common/Shadow of War"));
    let env = linux_env(None, vec![root_malformed]);
    let detections = detect_steam(&sow_source_game(), &env);
    assert_eq!(detections.len(), 1);
    assert_eq!(canonical(&detections[0].path), canonical(&sow_dir));
    assert!(detections[0].valid);
}

#[test]
fn detects_without_libraryfolders_file_by_using_root_library() {
    let temp = tempfile::tempdir().unwrap();
    let steam_root = temp.path().join("steam-root-only");
    write_appmanifest(&steam_root, "356190", "ShadowOfWar");
    let game_dir = make_sow_game(steam_root.join("steamapps/common/ShadowOfWar"));

    let env = linux_env(None, vec![steam_root.clone()]);
    let detections = detect_steam(&sow_source_game(), &env);
    assert_eq!(detections.len(), 1);
    assert_eq!(canonical(&detections[0].path), canonical(&game_dir));
    assert!(detections[0].valid);
}

#[test]
fn invalid_marker_folder_is_returned_with_problems() {
    let temp = tempfile::tempdir().unwrap();
    let steam_root = temp.path().join("steam-invalid");
    write_appmanifest(&steam_root, "356190", "ShadowOfWar");
    let broken_dir = steam_root.join("steamapps/common/ShadowOfWar");
    fs::create_dir_all(&broken_dir).unwrap();
    make_sow_game(temp.path().join("valid-elsewhere"));

    let env = linux_env(None, vec![steam_root]);
    let detections = detect_steam(&sow_source_game(), &env);
    assert_eq!(detections.len(), 1);
    assert_eq!(canonical(&detections[0].path), canonical(&broken_dir));
    assert!(!detections[0].valid);
    assert!(!detections[0].problems.is_empty());
}

#[test]
fn dedupes_libraries_and_candidates() {
    let temp = tempfile::tempdir().unwrap();
    let steam_root = temp.path().join("steam-dedupe");
    let library_two = temp.path().join("library-dedupe");
    fs::create_dir_all(&steam_root).unwrap();
    write_libraryfolders(&steam_root, &[&steam_root, &library_two, &library_two]);
    write_appmanifest(&library_two, "241930", "ShadowOfMordor");
    let game_dir = make_som_game(library_two.join("steamapps/common/ShadowOfMordor"));

    let env = linux_env(None, vec![steam_root.clone(), steam_root]);
    let libraries = discover_steam_libraries(&env);
    assert_eq!(libraries.len(), 2);

    let mut game = som_source_game();
    game.stores.push(GameStore {
        store: StoreKind::Steam,
        app_id: None,
        steam_dir_hints: vec!["ShadowOfMordor".to_string()],
    });
    let detections = detect_steam(&game, &env);
    assert_eq!(detections.len(), 1);
    assert_eq!(canonical(&detections[0].path), canonical(&game_dir));
    assert!(detections[0].valid);
}

#[test]
fn empty_environment_returns_no_detections() {
    let temp = tempfile::tempdir().unwrap();
    let env = linux_env(Some(temp.path().join("empty-home")), Vec::new());
    assert!(discover_steam_roots(&env).is_empty());
    assert!(detect_steam(&som_source_game(), &env).is_empty());

    let existing_root = temp.path().join("existing-root");
    fs::create_dir_all(existing_root.join("steamapps/common")).unwrap();
    let env = linux_env(None, vec![existing_root]);
    assert!(detect_steam(&som_source_game(), &env).is_empty());
}

struct FakeRegistry {
    entries: HashMap<(RegistryHive, String, String), String>,
}

impl FakeRegistry {
    fn new() -> Self {
        Self {
            entries: HashMap::new(),
        }
    }

    fn insert(&mut self, hive: RegistryHive, key: &str, value: &str, path: &Path) {
        self.entries.insert(
            (hive, key.to_string(), value.to_string()),
            path.display().to_string(),
        );
    }
}

impl RegistryReader for FakeRegistry {
    fn read_string(&self, hive: RegistryHive, key: &str, value: &str) -> Option<String> {
        self.entries
            .get(&(hive, key.to_string(), value.to_string()))
            .cloned()
    }
}

#[test]
fn windows_registry_reader_is_injected_without_winreg_on_linux() {
    let temp = tempfile::tempdir().unwrap();
    let hkcu_root = temp.path().join("hkcu-steam");
    let hklm_root = temp.path().join("hklm-steam");
    fs::create_dir_all(&hkcu_root).unwrap();
    fs::create_dir_all(&hklm_root).unwrap();

    let mut registry = FakeRegistry::new();
    registry.insert(
        RegistryHive::CurrentUser,
        STEAM_REG_KEY_CURRENT_USER,
        STEAM_REG_VALUE_STEAMPATH,
        &hkcu_root,
    );
    registry.insert(
        RegistryHive::LocalMachine,
        STEAM_REG_KEY_LOCAL_MACHINE,
        STEAM_REG_VALUE_INSTALLPATH,
        &hklm_root,
    );

    let env = DetectEnv {
        home: None,
        xdg_data_home: None,
        steam_roots: Vec::new(),
        platform: Platform::Windows,
        registry: Some(Arc::new(registry)),
    };
    let roots = discover_steam_roots(&env);
    assert_eq!(roots.len(), 2);
    assert_eq!(roots[0], canonical(&hkcu_root));
    assert_eq!(roots[1], canonical(&hklm_root));

    write_appmanifest(&hkcu_root, "241930", "ShadowOfMordor");
    let game_dir = make_som_game(hkcu_root.join("steamapps/common/ShadowOfMordor"));
    let detections = detect_steam(&som_source_game(), &env);
    assert_eq!(detections.len(), 1);
    assert_eq!(canonical(&detections[0].path), canonical(&game_dir));
    assert!(detections[0].valid);
}

#[test]
fn no_registry_reader_returns_none() {
    let registry = NoRegistry;
    assert_eq!(
        registry.read_string(
            RegistryHive::CurrentUser,
            STEAM_REG_KEY_CURRENT_USER,
            STEAM_REG_VALUE_STEAMPATH,
        ),
        None
    );
}
