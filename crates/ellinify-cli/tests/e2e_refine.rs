use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use ellinify_core::config::{ARCHCFG_REL, BACKUP_DIR, OVERLAY_DIR};
use ellinify_core::testkit;
use serde_json::Value;

const SOM: &str = testkit::SOM_GAME_ID;
const SOW: &str = testkit::SOW_GAME_ID;

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

struct TempDir {
    path: PathBuf,
}

impl TempDir {
    fn new() -> Self {
        let counter = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "ellinify-cli-e2e-p15-{}-{nanos}-{counter}",
            std::process::id()
        ));
        fs::create_dir_all(&path).expect("create test directory");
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

struct E2e {
    temp: TempDir,
    catalog_file: PathBuf,
}

impl E2e {
    fn new() -> Self {
        let temp = TempDir::new();
        let payload_dir = temp.path().join("payloads");
        let som_files = testkit::fixture_payload_files_som();
        let sow_files = testkit::fixture_payload_files_sow();
        let som_zip = testkit::write_payload_zip(payload_dir.join("som.zip"), &som_files);
        let sow_zip = testkit::write_payload_zip(payload_dir.join("sow.zip"), &sow_files);
        let catalog = testkit::built_catalog(
            "https://ellinify.example",
            vec![
                testkit::som_built_game_with_zip(file_url(&som_zip), &som_zip),
                testkit::sow_built_game_with_zip(file_url(&sow_zip), &sow_zip),
            ],
        );
        let catalog_file = temp.path().join("catalog/catalog.json");
        fs::create_dir_all(catalog_file.parent().expect("catalog parent"))
            .expect("create catalog directory");
        fs::write(
            &catalog_file,
            serde_json::to_vec_pretty(&catalog).expect("serialize test catalog"),
        )
        .expect("write test catalog");

        Self { temp, catalog_file }
    }

    fn base_args(&self) -> Vec<String> {
        vec![
            "--catalog-file".to_string(),
            self.catalog_file.to_string_lossy().into_owned(),
            "--config-dir".to_string(),
            self.temp
                .path()
                .join("config")
                .to_string_lossy()
                .into_owned(),
            "--cache-dir".to_string(),
            self.temp
                .path()
                .join("cache")
                .to_string_lossy()
                .into_owned(),
            "--log-dir".to_string(),
            self.temp.path().join("logs").to_string_lossy().into_owned(),
        ]
    }

    fn run_game(
        &self,
        command_name: &str,
        game_id: &str,
        game_dir: &Path,
        extra_args: &[&str],
    ) -> CliRun {
        let mut args = self.base_args();
        args.extend([
            command_name.to_string(),
            "--game-id".to_string(),
            game_id.to_string(),
            "--game-dir".to_string(),
            game_dir.to_string_lossy().into_owned(),
        ]);
        args.extend(extra_args.iter().map(|arg| (*arg).to_string()));
        args.push("--json".to_string());

        let home = self.temp.path().join("home");
        let output = Command::new(env!("CARGO_BIN_EXE_ellinify-cli"))
            .args(args)
            .env("HOME", &home)
            .env("USERPROFILE", &home)
            .env("XDG_DATA_HOME", self.temp.path().join("xdg-data"))
            .env_remove("ELLINIFY_CATALOG_URL")
            .env_remove("ELLINIFY_LEGACY_DIR")
            .output()
            .expect("run ellinify-cli");
        CliRun {
            code: output.status.code(),
            stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
        }
    }

    fn game_dir(&self, game_id: &str) -> PathBuf {
        let path = self.temp.path().join("games").join(game_id);
        match game_id {
            SOM => testkit::make_som_game(path),
            SOW => testkit::make_sow_game(path),
            _ => panic!("unsupported fixture game {game_id}"),
        }
    }
}

struct CliRun {
    code: Option<i32>,
    stdout: String,
    stderr: String,
}

impl CliRun {
    fn json(&self) -> Value {
        serde_json::from_str(&self.stdout)
            .unwrap_or_else(|error| panic!("stdout is not JSON ({error}): {}", self.stdout))
    }
}

fn file_url(path: &Path) -> String {
    let absolute = fs::canonicalize(path).expect("canonicalize fixture payload");
    let mut path = absolute.to_string_lossy().replace('\\', "/");
    if let Some(stripped) = path.strip_prefix("//?/") {
        path = stripped.to_string();
    }

    let mut encoded = String::new();
    for byte in path.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'/' | b'-' | b'_' | b'.' | b'~' | b':') {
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

fn mod_state<'a>(state: &'a Value, game_id: &str) -> &'a Value {
    state["games"]
        .as_array()
        .expect("games array")
        .iter()
        .find(|game| game["id"].as_str() == Some(game_id))
        .unwrap_or_else(|| panic!("game {game_id} missing"))
        .get("mods")
        .and_then(Value::as_array)
        .and_then(|mods| mods.first())
        .and_then(|game_mod| game_mod.get("installState"))
        .unwrap_or_else(|| panic!("mod state for {game_id} missing"))
}

fn assert_overlay_matches(game_dir: &Path, game_id: &str, style: &str) {
    let mappings = match (game_id, style) {
        (SOM, "full") => testkit::SOM_OVERLAY_FILES,
        (SOM, "subtitles") => testkit::SOM_SUBTITLES_OVERLAY_FILES,
        (SOW, "full") => testkit::SOW_OVERLAY_FILES,
        (SOW, "subtitles") => testkit::SOW_SUBTITLES_OVERLAY_FILES,
        _ => panic!("unsupported fixture {game_id}/{style}"),
    };
    let payload_files = testkit::fixture_payload_files_for(game_id);
    for (payload_name, destination) in mappings {
        let expected = payload_files
            .iter()
            .find(|(name, _)| name == payload_name)
            .unwrap_or_else(|| panic!("payload fixture {payload_name} missing"));
        assert_eq!(
            fs::read(game_dir.join(destination)).expect("read installed overlay"),
            expected.1,
            "wrong payload installed at {destination} for {game_id}/{style}"
        );
    }
}

fn assert_cli_error(run: &CliRun, code: i32, error_code: &str) {
    assert_eq!(run.code, Some(code), "stderr: {}", run.stderr);
    assert!(run.stdout.trim().is_empty(), "stdout: {}", run.stdout);
    assert!(
        run.stderr.contains(error_code),
        "expected {error_code} in stderr: {}",
        run.stderr
    );
}

#[test]
fn local_fixture_catalog_drives_both_games_through_install_check_style_switch_and_restore() {
    let e2e = E2e::new();

    for game_id in [SOM, SOW] {
        let game_dir = e2e.game_dir(game_id);
        let stock_archcfg = if game_id == SOM {
            testkit::som_stock_archcfg()
        } else {
            testkit::sow_stock_archcfg()
        };
        let installed_archcfg = if game_id == SOM {
            testkit::som_installed_archcfg()
        } else {
            testkit::sow_installed_archcfg()
        };

        let install = e2e.run_game("install", game_id, &game_dir, &[]);
        assert_eq!(
            install.code,
            Some(0),
            "{game_id} install stderr: {}",
            install.stderr
        );
        assert!(install.stderr.contains('%'), "progress belongs on stderr");
        let installed = install.json();
        assert_eq!(installed["gameId"], game_id);
        assert_eq!(installed["check"]["ok"], true);
        assert_eq!(
            mod_state(&installed["state"], game_id)["status"],
            "installed"
        );
        assert_eq!(
            mod_state(&installed["state"], game_id)["installedStyle"],
            "full"
        );
        assert_eq!(
            fs::read(game_dir.join(ARCHCFG_REL)).expect("read installed config"),
            installed_archcfg
        );
        assert_overlay_matches(&game_dir, game_id, "full");

        let backup_dir = game_dir.join(BACKUP_DIR);
        let manifest_path = backup_dir.join("manifest.json");
        let manifest_before: Value =
            serde_json::from_slice(&fs::read(&manifest_path).expect("read backup manifest"))
                .expect("parse backup manifest");
        assert_eq!(manifest_before["style"], "full");
        let backed_up_config = manifest_before["backed_up"]
            .as_array()
            .expect("backed_up array")
            .iter()
            .find(|entry| entry["path"].as_str() == Some(ARCHCFG_REL))
            .and_then(|entry| entry["backup"].as_str())
            .expect("archcfg backup entry");
        assert_eq!(
            fs::read(backup_dir.join(backed_up_config)).expect("read original config backup"),
            stock_archcfg
        );

        let check = e2e.run_game("check", game_id, &game_dir, &[]);
        assert_eq!(
            check.code,
            Some(0),
            "{game_id} check stderr: {}",
            check.stderr
        );
        let checked = check.json();
        assert_eq!(mod_state(&checked, game_id)["status"], "installed");
        assert_eq!(mod_state(&checked, game_id)["installedStyle"], "full");
        assert_eq!(mod_state(&checked, game_id)["check"]["ok"], true);

        let switch = e2e.run_game("install", game_id, &game_dir, &["--style", "subtitles"]);
        assert_eq!(
            switch.code,
            Some(0),
            "{game_id} style switch stderr: {}",
            switch.stderr
        );
        let switched = switch.json();
        assert_eq!(switched["check"]["ok"], true);
        assert_eq!(
            mod_state(&switched["state"], game_id)["installedStyle"],
            "subtitles"
        );
        assert_overlay_matches(&game_dir, game_id, "subtitles");
        assert_eq!(
            fs::read(game_dir.join(ARCHCFG_REL)).expect("read switched config"),
            installed_archcfg
        );

        let manifest_after_switch: Value = serde_json::from_slice(
            &fs::read(&manifest_path).expect("read switched backup manifest"),
        )
        .expect("parse switched backup manifest");
        assert_eq!(manifest_after_switch["style"], "subtitles");
        assert_eq!(
            manifest_after_switch["created_at"], manifest_before["created_at"],
            "style switch must keep the original backup"
        );

        let switched_check = e2e.run_game("check", game_id, &game_dir, &[]);
        assert_eq!(
            switched_check.code,
            Some(0),
            "{game_id} switched check stderr: {}",
            switched_check.stderr
        );
        let switched_state = switched_check.json();
        assert_eq!(
            mod_state(&switched_state, game_id)["installedStyle"],
            "subtitles"
        );
        assert_eq!(mod_state(&switched_state, game_id)["check"]["ok"], true);

        let reinstall = e2e.run_game("install", game_id, &game_dir, &[]);
        assert_eq!(
            reinstall.code,
            Some(0),
            "{game_id} reinstall stderr: {}",
            reinstall.stderr
        );
        assert_eq!(
            mod_state(&reinstall.json()["state"], game_id)["installedStyle"],
            "subtitles",
            "install without --style must preserve the selected style"
        );
        assert_overlay_matches(&game_dir, game_id, "subtitles");

        let restore = e2e.run_game("restore", game_id, &game_dir, &[]);
        assert_eq!(
            restore.code,
            Some(0),
            "{game_id} restore stderr: {}",
            restore.stderr
        );
        let restored = restore.json();
        assert_eq!(restored["kind"], "app");
        assert_eq!(restored["outcome"], "restored");
        assert_eq!(
            mod_state(&restored["state"], game_id)["status"],
            "not_installed"
        );
        assert_eq!(
            fs::read(game_dir.join(ARCHCFG_REL)).expect("read restored config"),
            stock_archcfg,
            "restore must put the original config bytes back"
        );
        assert!(!game_dir.join(OVERLAY_DIR).exists());
        assert!(!backup_dir.exists());
    }
}

#[test]
fn local_fixture_catalog_errors_have_exit_codes_and_do_not_modify_fake_games() {
    let e2e = E2e::new();

    let unknown_game_dir = e2e.game_dir(SOM);
    let unknown = e2e.run_game("install", "unknown-game", &unknown_game_dir, &[]);
    assert_cli_error(&unknown, 3, "GAME_UNKNOWN");
    assert_eq!(
        fs::read(unknown_game_dir.join(ARCHCFG_REL)).expect("read untouched config"),
        testkit::som_stock_archcfg()
    );
    assert!(!unknown_game_dir.join(BACKUP_DIR).exists());
    assert!(!unknown_game_dir.join(OVERLAY_DIR).exists());

    let missing_config_dir = e2e.game_dir(SOM);
    fs::remove_file(missing_config_dir.join(ARCHCFG_REL)).expect("remove fake config");
    let missing_config = e2e.run_game("install", SOM, &missing_config_dir, &[]);
    assert_cli_error(&missing_config, 3, "CONFIG_ARCHCFG_MISSING");
    assert!(!missing_config_dir.join(BACKUP_DIR).exists());
    assert!(!missing_config_dir.join(OVERLAY_DIR).exists());

    let unknown_style_dir = e2e.game_dir(SOW);
    let unknown_style = e2e.run_game(
        "install",
        SOW,
        &unknown_style_dir,
        &["--style", "not-a-style"],
    );
    assert_cli_error(&unknown_style, 3, "MOD_STYLE_UNKNOWN");
    assert_eq!(
        fs::read(unknown_style_dir.join(ARCHCFG_REL)).expect("read untouched config"),
        testkit::sow_stock_archcfg()
    );
    assert!(!unknown_style_dir.join(BACKUP_DIR).exists());
    assert!(!unknown_style_dir.join(OVERLAY_DIR).exists());
}
