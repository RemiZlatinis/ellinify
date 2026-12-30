//! A28 independent QA tests for CLI stdout/stderr hygiene, exit codes and read-only handling.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};

use ellinify_core::testkit;
use serde_json::{json, Value};

const SOM: &str = "shadow-of-mordor-goty";
const SOW: &str = "shadow-of-war";

static TEMP_SEQ: AtomicU64 = AtomicU64::new(0);

struct TempDir(PathBuf);

impl TempDir {
    fn new() -> Self {
        let seq = TEMP_SEQ.fetch_add(1, Ordering::Relaxed);
        let base = std::env::temp_dir().join(format!(
            "ellinify-qa-cli-{}-{}-{}",
            std::process::id(),
            seq,
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&base).unwrap();
        Self(base)
    }
    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .unwrap()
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

fn write_catalog(dir: &Path) -> PathBuf {
    let root = repo_root();
    let index: Value = serde_json::from_str(
        &fs::read_to_string(root.join("catalog/payloads/index.json")).unwrap(),
    )
    .unwrap();
    let payload_entries = index["payloads"].as_array().unwrap().clone();
    let mut games = Vec::new();
    for game_file in [
        "catalog/games/shadow-of-mordor-goty.json",
        "catalog/games/shadow-of-war.json",
    ] {
        let mut game: Value =
            serde_json::from_str(&fs::read_to_string(root.join(game_file)).unwrap()).unwrap();
        let game_id = game["id"].as_str().unwrap().to_string();
        let mod_ids: Vec<String> = game["mods"]
            .as_array()
            .unwrap()
            .iter()
            .map(|value| value.as_str().unwrap().to_string())
            .collect();
        let mut built_mods = Vec::new();
        for mod_id in mod_ids {
            let path = root
                .join("catalog/mods")
                .join(&game_id)
                .join(format!("{mod_id}.json"));
            let source_mod: Value =
                serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
            let payload_id = source_mod["payload"]["id"].as_str().unwrap();
            let archive = source_mod["payload"]["archive"].as_str().unwrap();
            let entry = payload_entries
                .iter()
                .find(|entry| {
                    entry["id"].as_str() == Some(payload_id)
                        && entry["archive"].as_str() == Some(archive)
                })
                .unwrap();
            let payload = json!({
                "url": file_url(&root.join("catalog/payloads").join(archive)),
                "sha256": entry["sha256"],
                "size": entry["size"],
                "files": entry["files"].clone(),
            });
            let mut built_mod = source_mod.as_object().unwrap().clone();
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
    fs::create_dir_all(dir).unwrap();
    let path = dir.join("catalog.json");
    fs::write(&path, serde_json::to_string_pretty(&catalog).unwrap()).unwrap();
    path
}

struct CliRun {
    code: Option<i32>,
    stdout: String,
    stderr: String,
}

fn run_cli(args: &[String]) -> CliRun {
    let output = Command::new(env!("CARGO_BIN_EXE_ellinify-cli"))
        .args(args)
        .output()
        .expect("run ellinify-cli");
    CliRun {
        code: output.status.code(),
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
    }
}

fn run_cli_in(dir: &Path, args: &[String]) -> CliRun {
    let output = Command::new(env!("CARGO_BIN_EXE_ellinify-cli"))
        .current_dir(dir)
        .args(args)
        .output()
        .expect("run ellinify-cli");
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

fn with_flags(flags: &[String], rest: &[&str]) -> Vec<String> {
    let mut args = flags.to_vec();
    args.extend(rest.iter().map(|value| (*value).to_string()));
    args
}

#[test]
fn install_check_restore_json_stdout_is_clean_and_progress_on_stderr() {
    let temp = TempDir::new();
    let catalog = write_catalog(&temp.path().join("catalog"));
    let flags = flags(&catalog, &temp);
    let game_dir = testkit::make_som_game(temp.path().join("games/som"));

    let game_str = game_dir.to_string_lossy().into_owned();
    let install = run_cli(&with_flags(
        &flags,
        &[
            "install",
            "--game-id",
            SOM,
            "--game-dir",
            &game_str,
            "--json",
        ],
    ));
    assert_eq!(install.code, Some(0), "stderr: {}", install.stderr);
    let value: Value = serde_json::from_str(&install.stdout)
        .unwrap_or_else(|error| panic!("stdout not pure JSON ({error}): {:?}", install.stdout));
    assert_eq!(value["gameId"], SOM);
    assert_eq!(value["modId"], "greek-el");
    assert_eq!(value["check"]["ok"], true);
    assert_eq!(
        value["state"]["games"][0]["mods"][0]["installState"]["status"],
        "installed"
    );
    assert!(
        install.stderr.contains('%') && install.stderr.contains("Λήψη"),
        "expected progress lines on stderr, got: {}",
        install.stderr
    );
    assert!(!install.stdout.contains('%'), "progress leaked to stdout");
    assert!(!install.stdout.contains("error:"));
    assert_eq!(
        value["gameId"].as_str().map(str::to_string).as_deref(),
        Some(SOM)
    );

    let check = run_cli(&with_flags(
        &flags,
        &["check", "--game-id", SOM, "--game-dir", &game_str, "--json"],
    ));
    assert_eq!(check.code, Some(0), "stderr: {}", check.stderr);
    let checked: Value = serde_json::from_str(&check.stdout).unwrap();
    assert_eq!(
        checked["games"][0]["mods"][0]["installState"]["status"],
        "installed"
    );
    assert_eq!(check.stderr.trim(), "", "check must not spam stderr");

    let restore = run_cli(&with_flags(
        &flags,
        &[
            "restore",
            "--game-id",
            SOM,
            "--game-dir",
            &game_str,
            "--json",
        ],
    ));
    assert_eq!(restore.code, Some(0), "stderr: {}", restore.stderr);
    let restored: Value = serde_json::from_str(&restore.stdout).unwrap();
    assert_eq!(restored["kind"], "app");
    assert_eq!(restored["outcome"], "restored");
    assert_eq!(restored["keptBackup"], false);
    assert_eq!(
        fs::read(game_dir.join("x64/default.archcfg")).unwrap(),
        testkit::som_stock_archcfg()
    );
    assert!(!game_dir.join("_ellinify_backup").exists());
}

#[test]
fn cli_error_exit_codes_and_stdout_hygiene() {
    let temp = TempDir::new();
    let catalog = write_catalog(&temp.path().join("catalog"));
    let flags = flags(&catalog, &temp);

    // Invalid arguments -> clap exit code 2
    let bad_arg = run_cli(&["--definitely-not-a-flag".to_string()]);
    assert_eq!(bad_arg.code, Some(2));
    assert!(bad_arg.stdout.trim().is_empty());

    // Invalid catalog validate -> exit 2
    let bad_catalog = temp.path().join("bad-catalog.json");
    fs::write(&bad_catalog, b"{}").unwrap();
    let bad = run_cli(&[
        "catalog".to_string(),
        "validate".to_string(),
        "--catalog".to_string(),
        bad_catalog.to_string_lossy().into_owned(),
    ]);
    assert_eq!(bad.code, Some(2));
    assert!(bad.stdout.trim().is_empty());
    assert!(bad.stderr.contains("catalog invalid"));

    // Unknown game -> exit 3, stdout empty
    let som_dir = testkit::make_som_game(temp.path().join("games/som"));
    let som = som_dir.to_string_lossy().into_owned();
    let unknown = run_cli(&with_flags(
        &flags,
        &[
            "install",
            "--game-id",
            "ghost-game",
            "--game-dir",
            &som,
            "--json",
        ],
    ));
    assert_eq!(unknown.code, Some(3), "stderr: {}", unknown.stderr);
    assert!(
        unknown.stdout.trim().is_empty(),
        "stdout: {}",
        unknown.stdout
    );
    assert!(unknown.stderr.contains("GAME_UNKNOWN"));

    // Missing archcfg -> exit 3, CONFIG_ARCHCFG_MISSING, stdout empty
    let missing_dir = testkit::make_som_game(temp.path().join("games/missing"));
    fs::remove_file(missing_dir.join("x64/default.archcfg")).unwrap();
    let missing = missing_dir.to_string_lossy().into_owned();
    let err = run_cli(&with_flags(
        &flags,
        &[
            "install",
            "--game-id",
            SOM,
            "--game-dir",
            &missing,
            "--json",
        ],
    ));
    assert_eq!(err.code, Some(3));
    assert!(err.stdout.trim().is_empty());
    assert!(err.stderr.contains("CONFIG_ARCHCFG_MISSING"));

    // LF-only config -> exit 3, CONFIG_INVALID_CRLF
    let lf_dir = testkit::make_som_game(temp.path().join("games/lf"));
    let stock = testkit::som_stock_archcfg();
    let lf: Vec<u8> = stock.windows(2).fold(Vec::new(), |mut acc, pair| {
        if pair == b"\r\n" {
            acc.push(b'\n');
        } else if pair[0] != b'\r' {
            acc.push(pair[0]);
        }
        acc
    });
    fs::write(lf_dir.join("x64/default.archcfg"), &lf).unwrap();
    let lf_str = lf_dir.to_string_lossy().into_owned();
    let err = run_cli(&with_flags(
        &flags,
        &["install", "--game-id", SOM, "--game-dir", &lf_str, "--json"],
    ));
    assert_eq!(err.code, Some(3));
    assert!(err.stdout.trim().is_empty());
    assert!(err.stderr.contains("CONFIG_INVALID_CRLF"));
    assert_eq!(fs::read(lf_dir.join("x64/default.archcfg")).unwrap(), lf);

    // SoW archive mode unavailable -> exit 3
    let sow_dir = testkit::make_sow_game(temp.path().join("games/sow"));
    let sow = sow_dir.to_string_lossy().into_owned();
    let err = run_cli(&with_flags(
        &flags,
        &[
            "install",
            "--game-id",
            SOW,
            "--game-dir",
            &sow,
            "--mode",
            "archive",
            "--json",
        ],
    ));
    assert_eq!(err.code, Some(3));
    assert!(err.stdout.trim().is_empty());
    assert!(err.stderr.contains("ARCHIVE_MODE_UNAVAILABLE"));

    // Missing catalog file: status still returns JSON with IO_ERROR, install exits 3.
    let missing_cat = temp.path().join("does-not-exist.json");
    let mut missing_flags = flags.clone();
    missing_flags[1] = missing_cat.to_string_lossy().into_owned();
    let status = run_cli(&with_flags(&missing_flags, &["status", "--json"]));
    assert_eq!(status.code, Some(0), "stderr: {}", status.stderr);
    let state: Value = serde_json::from_str(&status.stdout).unwrap();
    assert_eq!(state["catalog"]["source"], "none");
    assert_eq!(state["catalog"]["error"]["code"], "IO_ERROR");
    let install_missing_cat = run_cli(&with_flags(
        &missing_flags,
        &["install", "--game-id", SOM, "--game-dir", &som, "--json"],
    ));
    assert_eq!(install_missing_cat.code, Some(3));
    assert!(install_missing_cat.stdout.trim().is_empty());
    assert!(install_missing_cat.stderr.contains("IO_ERROR"));
}

#[test]
fn cli_relative_game_dir_is_resolved_to_absolute_path() {
    let temp = TempDir::new();
    let catalog = write_catalog(&temp.path().join("catalog"));
    let flags = flags(&catalog, &temp);
    let game_dir = testkit::make_som_game(temp.path().join("games/som"));
    let canonical = fs::canonicalize(&game_dir).unwrap();
    let canonical_text = canonical.to_string_lossy().into_owned();
    let expected = canonical_text
        .strip_prefix(r"\\?\")
        .unwrap_or(&canonical_text)
        .to_string();

    let run = run_cli_in(
        temp.path(),
        &with_flags(
            &flags,
            &[
                "check",
                "--game-id",
                SOM,
                "--game-dir",
                "./games/som",
                "--json",
            ],
        ),
    );
    assert_eq!(run.code, Some(0), "stderr: {}", run.stderr);
    let state: Value = serde_json::from_str(&run.stdout).unwrap();
    let manual = state["games"][0]["install"]["manualPath"]
        .as_str()
        .expect("manualPath present");
    assert_eq!(manual, expected);
    assert!(Path::new(manual).is_absolute());

    // Running from a different CWD still sees the stored absolute manual folder.
    let other = temp.path().join("elsewhere");
    fs::create_dir_all(&other).unwrap();
    let status = run_cli_in(&other, &with_flags(&flags, &["status", "--json"]));
    assert_eq!(status.code, Some(0), "stderr: {}", status.stderr);
    let status_state: Value = serde_json::from_str(&status.stdout).unwrap();
    assert_eq!(
        status_state["games"][0]["install"]["manualPath"].as_str(),
        Some(expected.as_str())
    );
}

#[cfg(unix)]
#[test]
fn cli_read_only_game_dir_refused_without_changes() {
    use std::os::unix::fs::PermissionsExt;

    let temp = TempDir::new();
    let catalog = write_catalog(&temp.path().join("catalog"));
    let flags = flags(&catalog, &temp);
    let game_dir = testkit::make_som_game(temp.path().join("games/ro"));
    let game_str = game_dir.to_string_lossy().into_owned();
    let before: Vec<_> = fs::read_dir(&game_dir)
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();

    fs::set_permissions(&game_dir, fs::Permissions::from_mode(0o555)).unwrap();
    let run = run_cli(&with_flags(
        &flags,
        &[
            "install",
            "--game-id",
            SOM,
            "--game-dir",
            &game_str,
            "--json",
        ],
    ));
    fs::set_permissions(&game_dir, fs::Permissions::from_mode(0o755)).unwrap();

    assert_eq!(run.code, Some(3), "stderr: {}", run.stderr);
    assert!(run.stdout.trim().is_empty());
    assert!(run.stderr.contains("GAME_DIR_NOT_WRITABLE"));
    let after: Vec<_> = fs::read_dir(&game_dir)
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert_eq!(
        after.len(),
        before.len(),
        "no files created in read-only dir"
    );
}
