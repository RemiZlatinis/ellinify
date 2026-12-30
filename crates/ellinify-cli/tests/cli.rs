use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use ellinify_core::ltar05;
use ellinify_core::testkit;
use serde_json::{json, Value};

const SOM: &str = "shadow-of-mordor-goty";
const SOW: &str = "shadow-of-war";

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

struct TempDir {
    path: PathBuf,
}

impl TempDir {
    fn new() -> Self {
        let counter = TEMP_COUNTER.fetch_add(1, Ordering::SeqCst);
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        let path = std::env::temp_dir().join(format!(
            "ellinify-cli-test-{}-{}-{}",
            std::process::id(),
            counter,
            nanos
        ));
        fs::create_dir_all(&path).expect("create temp dir");
        Self { path }
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .expect("resolve repo root")
}

fn file_url(path: &Path) -> String {
    let abs = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let mut text = abs.to_string_lossy().replace('\\', "/");
    if let Some(stripped) = text.strip_prefix("//?/") {
        text = stripped.to_string();
    }
    let mut encoded = String::new();
    for byte in text.bytes() {
        let keep =
            byte.is_ascii_alphanumeric() || matches!(byte, b'/' | b'-' | b'_' | b'.' | b'~' | b':');
        if keep {
            encoded.push(byte as char);
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    if encoded.starts_with('/') {
        format!("file://{encoded}")
    } else {
        format!("file:///{encoded}")
    }
}

fn build_catalog_json() -> String {
    let root = repo_root();
    let index: Value = serde_json::from_str(
        &fs::read_to_string(root.join("catalog/payloads/index.json")).expect("read payload index"),
    )
    .expect("parse payload index");
    let payload_entries = index["payloads"]
        .as_array()
        .expect("payloads array")
        .clone();
    let mut games = Vec::new();
    for game_file in [
        "catalog/games/shadow-of-mordor-goty.json",
        "catalog/games/shadow-of-war.json",
    ] {
        let mut game: Value =
            serde_json::from_str(&fs::read_to_string(root.join(game_file)).expect("read game"))
                .expect("parse game");
        let game_id = game["id"].as_str().expect("game id").to_string();
        let mod_ids: Vec<String> = game["mods"]
            .as_array()
            .expect("game mods")
            .iter()
            .map(|value| value.as_str().expect("mod id").to_string())
            .collect();
        let mut built_mods = Vec::new();
        for mod_id in mod_ids {
            let mod_path = root
                .join("catalog/mods")
                .join(&game_id)
                .join(format!("{mod_id}.json"));
            let source_mod: Value =
                serde_json::from_str(&fs::read_to_string(&mod_path).expect("read mod"))
                    .expect("parse mod");
            let payload_id = source_mod["payload"]["id"].as_str().expect("payload id");
            let archive = source_mod["payload"]["archive"]
                .as_str()
                .expect("payload archive");
            let entry = payload_entries
                .iter()
                .find(|entry| {
                    entry["id"].as_str() == Some(payload_id)
                        && entry["archive"].as_str() == Some(archive)
                })
                .expect("payload index entry");
            let payload = json!({
                "url": file_url(&root.join("catalog/payloads").join(archive)),
                "sha256": entry["sha256"],
                "size": entry["size"],
                "files": entry["files"].clone(),
            });
            let mut built_mod = source_mod.as_object().expect("mod object").clone();
            built_mod.remove("payload");
            built_mod.insert("payload".to_string(), payload);
            built_mods.push(Value::Object(built_mod));
        }
        game["mods"] = Value::Array(built_mods);
        games.push(game);
    }
    let catalog = json!({
        "schema_version": 1,
        "generated_at": "2026-12-29T00:00:00Z",
        "app_min_version": "0.1.0",
        "site_url": "https://ellinify.example",
        "games": games,
    });
    format!(
        "{}\n",
        serde_json::to_string_pretty(&catalog).expect("serialize catalog")
    )
}

fn repo_mod_version(game_id: &str) -> String {
    let path = repo_root()
        .join("catalog/mods")
        .join(game_id)
        .join("greek-el.json");
    let value: Value = serde_json::from_str(&fs::read_to_string(path).expect("read catalog mod"))
        .expect("parse catalog mod");
    value["version"]
        .as_str()
        .expect("catalog mod version")
        .to_string()
}

fn write_catalog(dir: &Path) -> PathBuf {
    fs::create_dir_all(dir).expect("create catalog dir");
    let path = dir.join("catalog.json");
    fs::write(&path, build_catalog_json()).expect("write catalog");
    path
}

struct CliRun {
    code: Option<i32>,
    stdout: String,
    stderr: String,
}

impl CliRun {
    fn json(&self) -> Value {
        serde_json::from_str(&self.stdout)
            .unwrap_or_else(|error| panic!("stdout is not valid JSON ({error}): {:?}", self.stdout))
    }
}

fn run_cli(args: &[String], envs: &[(&str, &str)], remove_envs: &[&str]) -> CliRun {
    let mut command = Command::new(env!("CARGO_BIN_EXE_ellinify-cli"));
    command.args(args);
    for (key, value) in envs {
        command.env(key, value);
    }
    for key in remove_envs {
        command.env_remove(key);
    }
    let output = command.output().expect("run ellinify-cli");
    CliRun {
        code: output.status.code(),
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
    }
}

fn flags(catalog: &Path, temp: &TempDir) -> Vec<String> {
    vec![
        "--catalog-file".to_string(),
        catalog.to_string_lossy().into_owned(),
        "--config-dir".to_string(),
        temp.path().join("config").to_string_lossy().into_owned(),
        "--cache-dir".to_string(),
        temp.path().join("cache").to_string_lossy().into_owned(),
        "--log-dir".to_string(),
        temp.path().join("logs").to_string_lossy().into_owned(),
    ]
}

fn command_args(flags: &[String], rest: &[&str]) -> Vec<String> {
    let mut args = flags.to_vec();
    args.extend(rest.iter().map(|value| (*value).to_string()));
    args
}

fn game_state<'a>(state: &'a Value, game_id: &str) -> &'a Value {
    state["games"]
        .as_array()
        .expect("games array")
        .iter()
        .find(|game| game["id"].as_str() == Some(game_id))
        .unwrap_or_else(|| panic!("game {game_id} missing"))
}

fn som_ltar_archives(game_dir: &Path) -> Vec<(String, Vec<u8>)> {
    let global = ltar05::build_archive_bytes(&[
        (
            "globalbundles\\globalresources_en.embb".to_string(),
            b"STOCK-GLOBAL-EMBB".to_vec(),
        ),
        (
            "globalbundles\\globalresources_en.bndlxml05".to_string(),
            b"STOCK-GLOBAL-MANIFEST".to_vec(),
        ),
    ])
    .expect("build global archive");
    let ui = ltar05::build_archive_bytes(&[
        (
            "interface\\bundles\\gfx\\font_latin.embb".to_string(),
            b"STOCK-FONT-EMBB".to_vec(),
        ),
        (
            "interface\\bundles\\gfx\\font_latin.bndlxml05".to_string(),
            b"STOCK-FONT-MANIFEST".to_vec(),
        ),
    ])
    .expect("build ui archive");
    let files = vec![
        ("global.arch05".to_string(), global),
        ("ui_assets.arch05".to_string(), ui),
    ];
    for (name, bytes) in &files {
        fs::write(game_dir.join(name), bytes).expect("write fake archive");
    }
    files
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
fn catalog_validate_ok_and_invalid_exit_2() {
    let temp = TempDir::new();
    let catalog = write_catalog(&temp.path().join("catalog"));
    let ok = run_cli(
        &[
            "catalog".to_string(),
            "validate".to_string(),
            "--catalog".to_string(),
            catalog.to_string_lossy().into_owned(),
        ],
        &[],
        &[],
    );
    assert_eq!(ok.code, Some(0), "stderr: {}", ok.stderr);
    assert!(
        ok.stdout.contains("ok: 2 games, 2 mods"),
        "stdout: {}",
        ok.stdout
    );

    let bad = temp.path().join("bad.json");
    fs::write(&bad, "{}").unwrap();
    let invalid = run_cli(
        &[
            "catalog".to_string(),
            "validate".to_string(),
            "--catalog".to_string(),
            bad.to_string_lossy().into_owned(),
        ],
        &[],
        &[],
    );
    assert_eq!(invalid.code, Some(2));
    assert!(invalid.stdout.is_empty());
    assert!(
        invalid.stderr.contains("CATALOG_INVALID"),
        "stderr: {}",
        invalid.stderr
    );

    let unsupported = temp.path().join("unsupported.json");
    fs::write(&unsupported, r#"{"schema_version": 2}"#).unwrap();
    let result = run_cli(
        &[
            "catalog".to_string(),
            "validate".to_string(),
            "--catalog".to_string(),
            unsupported.to_string_lossy().into_owned(),
        ],
        &[],
        &[],
    );
    assert_eq!(result.code, Some(2));
    assert!(result.stderr.contains("CATALOG_UNSUPPORTED_VERSION"));
}

#[cfg(unix)]
#[test]
fn detect_and_status_json_with_fake_steam_home() {
    let temp = TempDir::new();
    let catalog = write_catalog(&temp.path().join("catalog"));
    let home = temp.path().join("home");
    let som_root =
        testkit::make_som_game(home.join(".steam/steam/steamapps/common/ShadowOfMordor"));
    let sow_root = testkit::make_sow_game(home.join(".steam/steam/steamapps/common/ShadowOfWar"));
    let home_str = home.to_string_lossy().into_owned();
    let envs = [
        ("HOME", home_str.as_str()),
        ("USERPROFILE", home_str.as_str()),
    ];
    let remove = ["XDG_DATA_HOME", "ELLINIFY_CATALOG_URL"];
    let base = flags(&catalog, &temp);

    let detect = run_cli(&command_args(&base, &["detect", "--json"]), &envs, &remove);
    assert_eq!(detect.code, Some(0), "stderr: {}", detect.stderr);
    let state = detect.json();
    let som = game_state(&state, SOM);
    assert_eq!(som["install"]["status"], "ok");
    assert_eq!(som["install"]["active"]["source"], "steam");
    assert_eq!(som["install"]["active"]["valid"], true);
    let detected_som = PathBuf::from(som["install"]["active"]["path"].as_str().unwrap());
    assert_eq!(detected_som, fs::canonicalize(&som_root).unwrap());
    let sow = game_state(&state, SOW);
    assert_eq!(sow["install"]["status"], "ok");
    let detected_sow = PathBuf::from(sow["install"]["active"]["path"].as_str().unwrap());
    assert_eq!(detected_sow, fs::canonicalize(&sow_root).unwrap());
    assert_eq!(som["mods"][0]["installState"]["status"], "not_installed");
    assert_eq!(state["catalog"]["source"], "remote");

    let status = run_cli(&command_args(&base, &["status", "--json"]), &envs, &remove);
    assert_eq!(status.code, Some(0), "stderr: {}", status.stderr);
    let state = status.json();
    assert_eq!(game_state(&state, SOM)["install"]["status"], "ok");
    assert_eq!(state["app"]["name"], "Ellinify");
    assert_eq!(
        state["app"]["catalogUrl"],
        catalog.to_string_lossy().as_ref()
    );

    let human = run_cli(&command_args(&base, &["detect"]), &envs, &remove);
    assert_eq!(human.code, Some(0));
    assert!(human.stdout.contains("ok"));
    assert!(human.stdout.contains("steam"));
}

#[test]
fn overlay_cli_flow_both_games() {
    let catalog_temp = TempDir::new();
    let catalog = write_catalog(&catalog_temp.path().join("catalog"));
    for game_id in [SOM, SOW] {
        let expected_version = repo_mod_version(game_id);
        let temp = TempDir::new();
        let base = flags(&catalog, &temp);
        let game_dir = if game_id == SOM {
            testkit::make_som_game(temp.path().join("games/som"))
        } else {
            testkit::make_sow_game(temp.path().join("games/sow"))
        };
        let game_dir_str = game_dir.to_string_lossy().into_owned();
        let game_dir_expected = normalized_path_display(&game_dir);
        let stock = if game_id == SOM {
            testkit::som_stock_archcfg()
        } else {
            testkit::sow_stock_archcfg()
        };
        let installed = if game_id == SOM {
            testkit::som_installed_archcfg()
        } else {
            testkit::sow_installed_archcfg()
        };
        let overlay_dest = if game_id == SOM {
            "el_overlay/globalbundles/globalresources_en.embb"
        } else {
            "el_overlay/database/string/enus/string.strdb"
        };

        let install = run_cli(
            &command_args(
                &base,
                &[
                    "install",
                    "--game-id",
                    game_id,
                    "--game-dir",
                    &game_dir_str,
                    "--json",
                ],
            ),
            &[],
            &[],
        );
        assert_eq!(
            install.code,
            Some(0),
            "{game_id} stderr: {}",
            install.stderr
        );
        let result = install.json();
        assert_eq!(result["gameId"], game_id);
        assert_eq!(result["modId"], "greek-el");
        assert_eq!(result["version"], expected_version);
        assert_eq!(result["installedPath"], game_dir_expected);
        assert_eq!(result["check"]["ok"], true);
        let mod_state = &game_state(&result["state"], game_id)["mods"][0]["installState"];
        assert_eq!(mod_state["status"], "installed");
        assert_eq!(mod_state["mode"], "overlay");
        assert_eq!(mod_state["installedVersion"], expected_version);
        assert_eq!(mod_state["installedStyle"], "full");
        assert_eq!(mod_state["installedModId"], "greek-el");
        assert!(mod_state["check"]["ok"].as_bool().unwrap());
        assert!(!install.stderr.trim().is_empty());
        assert!(install.stderr.contains('%'));
        assert_eq!(
            fs::read(game_dir.join("x64/default.archcfg")).unwrap(),
            installed
        );
        assert!(game_dir.join(overlay_dest).is_file());
        assert!(game_dir.join("_ellinify_backup").is_dir());
        let manifest_before: Value = serde_json::from_str(
            &fs::read_to_string(game_dir.join("_ellinify_backup/manifest.json")).unwrap(),
        )
        .unwrap();

        let check = run_cli(
            &command_args(
                &base,
                &[
                    "check",
                    "--game-id",
                    game_id,
                    "--game-dir",
                    &game_dir_str,
                    "--json",
                ],
            ),
            &[],
            &[],
        );
        assert_eq!(check.code, Some(0), "{game_id} stderr: {}", check.stderr);
        let state = check.json();
        let mod_state = &game_state(&state, game_id)["mods"][0]["installState"];
        assert_eq!(mod_state["status"], "installed");
        assert_eq!(mod_state["check"]["ok"], true);

        let reinstall = run_cli(
            &command_args(
                &base,
                &[
                    "install",
                    "--game-id",
                    game_id,
                    "--game-dir",
                    &game_dir_str,
                    "--json",
                ],
            ),
            &[],
            &[],
        );
        assert_eq!(
            reinstall.code,
            Some(0),
            "{game_id} stderr: {}",
            reinstall.stderr
        );
        assert_eq!(reinstall.json()["check"]["ok"], true);
        assert_eq!(
            fs::read(game_dir.join("x64/default.archcfg")).unwrap(),
            installed
        );
        let manifest_after: Value = serde_json::from_str(
            &fs::read_to_string(game_dir.join("_ellinify_backup/manifest.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(manifest_after["created_at"], manifest_before["created_at"]);

        // status uses the persisted manual folder from the config dir.
        let status = run_cli(&command_args(&base, &["status", "--json"]), &[], &[]);
        assert_eq!(status.code, Some(0), "{game_id} stderr: {}", status.stderr);
        let state = status.json();
        let install_view = &game_state(&state, game_id)["install"];
        assert_eq!(install_view["status"], "ok");
        assert_eq!(install_view["active"]["source"], "manual");
        assert_eq!(
            game_state(&state, game_id)["mods"][0]["installState"]["status"],
            "installed"
        );

        let restore = run_cli(
            &command_args(
                &base,
                &[
                    "restore",
                    "--game-id",
                    game_id,
                    "--game-dir",
                    &game_dir_str,
                    "--json",
                ],
            ),
            &[],
            &[],
        );
        assert_eq!(
            restore.code,
            Some(0),
            "{game_id} stderr: {}",
            restore.stderr
        );
        let restored = restore.json();
        assert_eq!(restored["kind"], "app");
        assert_eq!(restored["outcome"], "restored");
        assert_eq!(restored["keptBackup"], false);
        assert!(!restored["messageEl"].as_str().unwrap().is_empty());
        assert_eq!(
            game_state(&restored["state"], game_id)["mods"][0]["installState"]["status"],
            "not_installed"
        );
        assert_eq!(
            fs::read(game_dir.join("x64/default.archcfg")).unwrap(),
            stock
        );
        assert!(!game_dir.join("el_overlay").exists());
        assert!(!game_dir.join("_ellinify_backup").exists());

        let nothing = run_cli(
            &command_args(
                &base,
                &[
                    "restore",
                    "--game-id",
                    game_id,
                    "--game-dir",
                    &game_dir_str,
                    "--json",
                ],
            ),
            &[],
            &[],
        );
        assert_eq!(nothing.code, Some(0));
        let nothing_json = nothing.json();
        assert_eq!(nothing_json["kind"], "none");
        assert_eq!(nothing_json["outcome"], "nothing_to_restore");
    }
}

#[test]
fn archive_mode_cli_flow_som() {
    let temp = TempDir::new();
    let catalog = write_catalog(&temp.path().join("catalog"));
    let base = flags(&catalog, &temp);
    let game_dir = testkit::make_som_game(temp.path().join("games/som-archive"));
    let originals = som_ltar_archives(&game_dir);
    let stock_config = fs::read(game_dir.join("x64/default.archcfg")).unwrap();
    let game_dir_str = game_dir.to_string_lossy().into_owned();

    let install = run_cli(
        &command_args(
            &base,
            &[
                "install",
                "--game-id",
                SOM,
                "--game-dir",
                &game_dir_str,
                "--mode",
                "archive",
                "--json",
            ],
        ),
        &[],
        &[],
    );
    assert_eq!(install.code, Some(0), "stderr: {}", install.stderr);
    let result = install.json();
    assert_eq!(result["check"]["ok"], true);
    let mod_state = &game_state(&result["state"], SOM)["mods"][0]["installState"];
    assert_eq!(mod_state["status"], "installed");
    assert_eq!(mod_state["mode"], "archive");
    assert_eq!(
        fs::read(game_dir.join("x64/default.archcfg")).unwrap(),
        stock_config
    );
    assert!(!game_dir.join("el_overlay").exists());
    for (name, original) in &originals {
        assert_ne!(&fs::read(game_dir.join(name)).unwrap(), original);
    }

    let restore = run_cli(
        &command_args(
            &base,
            &[
                "restore",
                "--game-id",
                SOM,
                "--game-dir",
                &game_dir_str,
                "--json",
            ],
        ),
        &[],
        &[],
    );
    assert_eq!(restore.code, Some(0), "stderr: {}", restore.stderr);
    let restored = restore.json();
    assert_eq!(restored["kind"], "app");
    assert_eq!(restored["outcome"], "restored");
    for (name, original) in &originals {
        assert_eq!(
            &fs::read(game_dir.join(name)).unwrap(),
            original,
            "{name} not restored"
        );
    }
    assert_eq!(
        fs::read(game_dir.join("x64/default.archcfg")).unwrap(),
        stock_config
    );
}

#[test]
fn legacy_restore_cli_both_games() {
    let temp = TempDir::new();
    let catalog = write_catalog(&temp.path().join("catalog"));
    let base = flags(&catalog, &temp);
    for game_id in [SOM, SOW] {
        let (root, stock) = if game_id == SOM {
            (
                testkit::make_som_legacy_installed(temp.path().join("games/som-legacy")),
                testkit::som_stock_archcfg(),
            )
        } else {
            (
                testkit::make_sow_legacy_installed(temp.path().join("games/sow-legacy")),
                testkit::sow_stock_archcfg(),
            )
        };
        let root_str = root.to_string_lossy().into_owned();
        let check = run_cli(
            &command_args(
                &base,
                &[
                    "check",
                    "--game-id",
                    game_id,
                    "--game-dir",
                    &root_str,
                    "--json",
                ],
            ),
            &[],
            &[],
        );
        assert_eq!(check.code, Some(0), "{game_id} stderr: {}", check.stderr);
        assert_eq!(
            game_state(&check.json(), game_id)["mods"][0]["installState"]["status"],
            "legacy_installed"
        );

        let restore = run_cli(
            &command_args(
                &base,
                &[
                    "restore",
                    "--game-id",
                    game_id,
                    "--game-dir",
                    &root_str,
                    "--json",
                ],
            ),
            &[],
            &[],
        );
        assert_eq!(
            restore.code,
            Some(0),
            "{game_id} stderr: {}",
            restore.stderr
        );
        let restored = restore.json();
        assert_eq!(restored["kind"], "legacy");
        assert_eq!(restored["outcome"], "restored");
        assert_eq!(
            game_state(&restored["state"], game_id)["mods"][0]["installState"]["status"],
            "not_installed"
        );
        assert_eq!(fs::read(root.join("x64/default.archcfg")).unwrap(), stock);
        assert!(!root.join("_greek_mod_backup").exists());
    }
}

#[test]
fn error_exit_codes_and_stdout_hygiene() {
    let temp = TempDir::new();
    let catalog = write_catalog(&temp.path().join("catalog"));
    let base = flags(&catalog, &temp);

    let empty_dir = temp.path().join("empty");
    fs::create_dir_all(&empty_dir).unwrap();
    let empty_str = empty_dir.to_string_lossy().into_owned();
    let invalid_dir = run_cli(
        &command_args(
            &base,
            &[
                "install",
                "--game-id",
                SOM,
                "--game-dir",
                &empty_str,
                "--json",
            ],
        ),
        &[],
        &[],
    );
    assert_eq!(invalid_dir.code, Some(3));
    assert!(invalid_dir.stdout.is_empty());
    assert!(
        invalid_dir.stderr.contains("GAME_DIR_INVALID"),
        "stderr: {}",
        invalid_dir.stderr
    );

    let som_dir = testkit::make_som_game(temp.path().join("games/som"));
    let som_str = som_dir.to_string_lossy().into_owned();
    let unknown_game = run_cli(
        &command_args(
            &base,
            &[
                "install",
                "--game-id",
                "no-such-game",
                "--game-dir",
                &som_str,
                "--json",
            ],
        ),
        &[],
        &[],
    );
    assert_eq!(unknown_game.code, Some(3));
    assert!(unknown_game.stdout.is_empty());
    assert!(unknown_game.stderr.contains("GAME_UNKNOWN"));

    let lf_dir = testkit::make_som_game(temp.path().join("games/som-lf"));
    let lf_bytes = lf_only(&testkit::som_stock_archcfg());
    fs::write(lf_dir.join("x64/default.archcfg"), &lf_bytes).unwrap();
    let lf_str = lf_dir.to_string_lossy().into_owned();
    let lf_run = run_cli(
        &command_args(
            &base,
            &["install", "--game-id", SOM, "--game-dir", &lf_str, "--json"],
        ),
        &[],
        &[],
    );
    assert_eq!(lf_run.code, Some(3));
    assert!(lf_run.stdout.is_empty());
    assert!(lf_run.stderr.contains("CONFIG_INVALID_CRLF"));
    assert_eq!(
        fs::read(lf_dir.join("x64/default.archcfg")).unwrap(),
        lf_bytes
    );
    assert!(!lf_dir.join("_ellinify_backup").exists());

    let usage = run_cli(&["--not-a-real-flag".to_string()], &[], &[]);
    assert_eq!(usage.code, Some(2));

    let missing_arg = run_cli(&["install".to_string()], &[], &[]);
    assert_eq!(missing_arg.code, Some(2));

    let conflict = run_cli(
        &[
            "--catalog-file".to_string(),
            catalog.to_string_lossy().into_owned(),
            "--catalog-url".to_string(),
            "https://ellinify.example/catalog.json".to_string(),
            "status".to_string(),
        ],
        &[],
        &[],
    );
    assert_eq!(conflict.code, Some(2));
}

#[test]
fn install_style_flag_selects_style_and_help_lists_it() {
    let temp = TempDir::new();
    let catalog = write_catalog(&temp.path().join("catalog"));
    let base = flags(&catalog, &temp);
    let game_dir = testkit::make_som_game(temp.path().join("games/som-style"));
    let game_dir_str = game_dir.to_string_lossy().into_owned();

    let install = run_cli(
        &command_args(
            &base,
            &[
                "install",
                "--game-id",
                SOM,
                "--game-dir",
                &game_dir_str,
                "--style",
                "subtitles",
                "--json",
            ],
        ),
        &[],
        &[],
    );
    assert_eq!(install.code, Some(0), "stderr: {}", install.stderr);
    let result = install.json();
    assert_eq!(result["version"], repo_mod_version(SOM));
    assert_eq!(result["check"]["ok"], true);
    let mod_state = &game_state(&result["state"], SOM)["mods"][0]["installState"];
    assert_eq!(mod_state["installedStyle"], "subtitles");
    assert_eq!(mod_state["status"], "installed");
    let manifest: Value = serde_json::from_str(
        &fs::read_to_string(game_dir.join("_ellinify_backup/manifest.json")).unwrap(),
    )
    .unwrap();
    assert_eq!(manifest["style"], "subtitles");

    // Reinstall/update without --style preserves the installed style and is idempotent.
    let reinstall = run_cli(
        &command_args(
            &base,
            &[
                "install",
                "--game-id",
                SOM,
                "--game-dir",
                &game_dir_str,
                "--json",
            ],
        ),
        &[],
        &[],
    );
    assert_eq!(reinstall.code, Some(0), "stderr: {}", reinstall.stderr);
    let reinstall_result = reinstall.json();
    assert_eq!(reinstall_result["check"]["ok"], true);
    let reinstall_state = &game_state(&reinstall_result["state"], SOM)["mods"][0]["installState"];
    assert_eq!(reinstall_state["installedStyle"], "subtitles");
    assert_eq!(reinstall_state["status"], "installed");
    let manifest_after: Value = serde_json::from_str(
        &fs::read_to_string(game_dir.join("_ellinify_backup/manifest.json")).unwrap(),
    )
    .unwrap();
    assert_eq!(manifest_after["style"], "subtitles");
    assert_eq!(manifest_after["created_at"], manifest["created_at"]);

    let bad = run_cli(
        &command_args(
            &base,
            &[
                "install",
                "--game-id",
                SOM,
                "--game-dir",
                &game_dir_str,
                "--style",
                "nope",
                "--json",
            ],
        ),
        &[],
        &[],
    );
    assert_eq!(bad.code, Some(3));
    assert!(
        bad.stderr.contains("MOD_STYLE_UNKNOWN"),
        "stderr: {}",
        bad.stderr
    );

    let help = run_cli(&["install".to_string(), "--help".to_string()], &[], &[]);
    assert_eq!(help.code, Some(0));
    assert!(help.stdout.contains("--style"), "stdout: {}", help.stdout);
}

fn normalized_path_display(path: &std::path::Path) -> String {
    let canonical = std::fs::canonicalize(path).unwrap();
    let text = canonical.to_string_lossy().into_owned();
    text.strip_prefix(r"\\?\").unwrap_or(&text).to_string()
}
