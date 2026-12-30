#![allow(dead_code)]

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use ellinify_api::service::AppService;
use ellinify_core::detect::DetectEnv;
use ellinify_core::paths::AppPaths;
use ellinify_core::types::Platform;
use serde_json::{json, Value};

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

pub struct TempDir {
    path: PathBuf,
}

impl TempDir {
    pub fn new() -> Self {
        let counter = TEMP_COUNTER.fetch_add(1, Ordering::SeqCst);
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        let path = std::env::temp_dir().join(format!(
            "ellinify-api-test-{}-{}-{}",
            std::process::id(),
            counter,
            nanos
        ));
        fs::create_dir_all(&path).expect("create temp dir");
        Self { path }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

pub fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .expect("resolve repo root")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PayloadUrlMode {
    LocalFile,
    Https,
}

pub fn file_url(path: &Path) -> String {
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

pub fn payloads_dir() -> PathBuf {
    repo_root().join("catalog/payloads")
}

/// Source mod JSON from the committed catalog for the given game id.
pub fn repo_mod_json(game_id: &str) -> Value {
    let path = repo_root()
        .join("catalog/mods")
        .join(game_id)
        .join("greek-el.json");
    serde_json::from_str(&fs::read_to_string(&path).expect("read catalog mod"))
        .expect("parse catalog mod")
}

pub fn repo_mod_version(game_id: &str) -> String {
    repo_mod_json(game_id)["version"]
        .as_str()
        .expect("mod version")
        .to_string()
}

pub fn repo_mod_released_at(game_id: &str) -> String {
    repo_mod_json(game_id)["released_at"]
        .as_str()
        .expect("mod released_at")
        .to_string()
}

pub fn repo_payload_size(game_id: &str) -> u64 {
    let mod_json = repo_mod_json(game_id);
    let payload_id = mod_json["payload"]["id"].as_str().expect("payload id");
    let archive = mod_json["payload"]["archive"]
        .as_str()
        .expect("payload archive");
    let index: Value = serde_json::from_str(
        &fs::read_to_string(repo_root().join("catalog/payloads/index.json"))
            .expect("read payload index"),
    )
    .expect("parse payload index");
    index["payloads"]
        .as_array()
        .expect("payloads")
        .iter()
        .find(|entry| {
            entry["id"].as_str() == Some(payload_id) && entry["archive"].as_str() == Some(archive)
        })
        .and_then(|entry| entry["size"].as_u64())
        .expect("payload size")
}

pub fn build_catalog_json(mode: PayloadUrlMode) -> String {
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
            let url = match mode {
                PayloadUrlMode::LocalFile => file_url(&payloads_dir().join(archive)),
                PayloadUrlMode::Https => {
                    format!("https://ellinify.example/downloads/{archive}")
                }
            };
            let payload = json!({
                "url": url,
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

pub fn write_catalog_file(dir: &Path, mode: PayloadUrlMode) -> PathBuf {
    fs::create_dir_all(dir).expect("create catalog dir");
    let path = dir.join("catalog.json");
    fs::write(&path, build_catalog_json(mode)).expect("write catalog");
    path
}

pub fn temp_paths(root: &Path) -> AppPaths {
    AppPaths {
        config_dir: root.join("config"),
        cache_dir: root.join("cache"),
        log_dir: root.join("logs"),
    }
}

pub fn empty_detect_env(root: &Path) -> DetectEnv {
    DetectEnv {
        home: Some(root.join("no-home")),
        xdg_data_home: None,
        steam_roots: Vec::new(),
        platform: Platform::current().unwrap_or(Platform::Linux),
        registry: None,
    }
}

pub fn test_service(paths: AppPaths, root: &Path, catalog_file: &Path) -> AppService {
    AppService::new(paths)
        .with_detect_env(empty_detect_env(root))
        .with_catalog_file(catalog_file)
}

pub fn game<'a>(
    state: &'a ellinify_api::dto::AppStateView,
    id: &str,
) -> &'a ellinify_api::dto::GameView {
    state
        .games
        .iter()
        .find(|game| game.id == id)
        .unwrap_or_else(|| panic!("game {id} missing"))
}

pub fn som_ltar_archives(game_dir: &Path) -> Vec<(String, Vec<u8>)> {
    use ellinify_core::ltar05;

    let global = ltar05::build_archive_bytes(&[
        (
            "globalbundles\\globalresources_en.embb".to_string(),
            b"STOCK-GLOBAL-EMBB".to_vec(),
        ),
        (
            "globalbundles\\globalresources_en.bndlxml05".to_string(),
            b"STOCK-GLOBAL-MANIFEST".to_vec(),
        ),
        (
            "globalbundles\\other.embb".to_string(),
            (0..1024u32).map(|index| (index % 251) as u8).collect(),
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
        (
            "interface\\ui\\mainmenu.gfx".to_string(),
            b"STOCK-MAINMENU".to_vec(),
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
