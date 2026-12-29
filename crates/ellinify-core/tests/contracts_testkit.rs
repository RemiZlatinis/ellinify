use std::fs;

use ellinify_core::config::{ARCHCFG_REL, BACKUP_DIR, LEGACY_BACKUP_DIR};
use ellinify_core::testkit::{
    build_payload_spec, built_catalog, fixture_payload_files_som, fixture_payload_files_sow,
    make_som_game, make_som_legacy_installed, make_sow_game, make_sow_legacy_installed,
    payload_index, payload_index_entry, sha256_hex, som_built_game_with_zip,
    som_built_mod_with_zip, som_installed_archcfg, som_source_game, som_source_mod,
    som_stock_archcfg, sow_built_mod_with_zip, sow_installed_archcfg, sow_other_mod_archcfg,
    sow_source_game, sow_source_mod, sow_stock_archcfg, write_fixture_payload_dir,
    write_payload_zip, SOM_GAME_ID, SOW_GAME_ID,
};
use ellinify_core::types::{ArchCfgStrategy, RecipeKind};
use serde_json::Value;

fn assert_all_lines_crlf(bytes: &[u8]) {
    assert!(bytes.ends_with(b"\r\n"), "config must end with CRLF");
    for line in bytes.split_inclusive(|byte| *byte == b'\n') {
        assert!(
            line.ends_with(b"\r\n"),
            "line without CRLF: {:?}",
            String::from_utf8_lossy(line)
        );
    }
}

fn read_json(path: &std::path::Path) -> Value {
    serde_json::from_str(&fs::read_to_string(path).expect("read manifest")).expect("parse manifest")
}

#[test]
fn som_game_fixture_has_stock_config_and_markers() {
    let temp = tempfile::tempdir().unwrap();
    let root = make_som_game(temp.path());
    let archcfg = fs::read(root.join(ARCHCFG_REL)).unwrap();
    assert_eq!(archcfg, som_stock_archcfg());
    assert_all_lines_crlf(&archcfg);
    assert!(!archcfg
        .windows(13)
        .any(|window| window == b"..\\el_overlay"));
    assert!(root.join("x64/ShadowOfMordor.exe").is_file());
    assert!(root.join("ShadowOfMordor.exe").is_file());
    assert!(root.join("global.arch05").is_file());

    let installed = som_installed_archcfg();
    assert_all_lines_crlf(&installed);
    assert!(installed.starts_with(&som_stock_archcfg()));
    assert!(installed.ends_with(b"..\\el_overlay\r\n"));
}

#[test]
fn sow_game_fixture_inserts_after_hotchunk_and_other_mod_variant() {
    let temp = tempfile::tempdir().unwrap();
    let root = make_sow_game(temp.path());
    let archcfg = fs::read(root.join(ARCHCFG_REL)).unwrap();
    assert_eq!(archcfg, sow_stock_archcfg());
    assert_all_lines_crlf(&archcfg);
    assert!(String::from_utf8_lossy(&archcfg).contains("..\\HotChunk.Arch06\r\n"));
    assert!(root.join("x64/ShadowOfWar.exe").is_file());
    assert!(root.join("HotChunk.Arch06").is_file());
    assert!(root.join("Game.arch06").is_file());

    let installed = String::from_utf8(sow_installed_archcfg()).unwrap();
    assert!(installed.contains("..\\HotChunk.Arch06\r\n..\\el_overlay\r\n"));
    assert_all_lines_crlf(installed.as_bytes());

    let other = String::from_utf8(sow_other_mod_archcfg()).unwrap();
    assert!(other.contains("..\\HotChunk.Arch06\r\n..\\th\r\n"));
    assert!(!other.contains("..\\el_overlay"));
}

#[test]
fn legacy_som_fixture_manifest_and_backup_are_consistent() {
    let temp = tempfile::tempdir().unwrap();
    let root = make_som_legacy_installed(temp.path());
    assert!(!root.join(BACKUP_DIR).exists());
    let backup_dir = root.join(LEGACY_BACKUP_DIR);
    let manifest = read_json(&backup_dir.join("manifest.json"));
    assert_eq!(manifest["tool"], "shadow-of-mordor-greek");
    assert_eq!(manifest["mode"], "overlay");
    assert_eq!(manifest["status"], "installed");
    assert_eq!(manifest["archcfg"]["path"], ARCHCFG_REL);
    assert_eq!(manifest["archcfg"]["line"], "..\\el_overlay");

    let stock = som_stock_archcfg();
    let backup_bytes = fs::read(backup_dir.join("files").join(ARCHCFG_REL)).unwrap();
    assert_eq!(backup_bytes, stock);
    assert_eq!(manifest["archcfg"]["original_sha256"], sha256_hex(&stock));
    assert_eq!(
        manifest["archcfg"]["installed_sha256"],
        sha256_hex(&som_installed_archcfg())
    );
    assert_eq!(manifest["backed_up"][0]["sha256"], sha256_hex(&stock));

    let config = fs::read(root.join(ARCHCFG_REL)).unwrap();
    assert_eq!(config, som_installed_archcfg());

    let created = manifest["created"].as_array().unwrap();
    assert_eq!(created.len(), 2);
    for entry in created {
        let rel = entry["path"].as_str().unwrap();
        let bytes = fs::read(root.join(rel)).unwrap();
        assert_eq!(entry["sha256"], sha256_hex(&bytes));
        assert_eq!(entry["size"], bytes.len() as u64);
    }
}

#[test]
fn legacy_sow_fixture_manifest_and_backup_are_consistent() {
    let temp = tempfile::tempdir().unwrap();
    let root = make_sow_legacy_installed(temp.path());
    let backup_dir = root.join(LEGACY_BACKUP_DIR);
    let manifest = read_json(&backup_dir.join("manifest.json"));
    assert_eq!(manifest["tool"], "shadow-of-war-greek");
    assert_eq!(manifest["mode"], "overlay");
    assert_eq!(manifest["archcfg"]["after_hotchunk"], true);
    assert_eq!(manifest["created"].as_array().unwrap().len(), 4);

    let stock = sow_stock_archcfg();
    let backup_bytes = fs::read(backup_dir.join("files").join(ARCHCFG_REL)).unwrap();
    assert_eq!(backup_bytes, stock);
    let config = fs::read(root.join(ARCHCFG_REL)).unwrap();
    assert_eq!(config, sow_installed_archcfg());
    let config_text = String::from_utf8(config).unwrap();
    assert!(config_text.contains("..\\HotChunk.Arch06\r\n..\\el_overlay\r\n"));

    let created = manifest["created"].as_array().unwrap();
    for entry in created {
        let rel = entry["path"].as_str().unwrap();
        let bytes = fs::read(root.join(rel)).unwrap();
        assert_eq!(entry["sha256"], sha256_hex(&bytes));
        assert_eq!(entry["size"], bytes.len() as u64);
    }
    assert!(manifest.get("font_overlay_rels").is_some());
    assert!(manifest.get("overlay_files").is_some());
}

#[test]
fn fixture_payload_dir_and_zip_are_deterministic() {
    let temp = tempfile::tempdir().unwrap();
    let files = fixture_payload_files_som();
    assert_eq!(files.len(), 6);
    let dir = write_fixture_payload_dir(temp.path().join("payload"), &files);
    for (name, bytes) in &files {
        assert_eq!(&fs::read(dir.join(name)).unwrap(), bytes);
    }

    let zip_a = write_payload_zip(temp.path().join("a.zip"), &files);
    let zip_b = write_payload_zip(temp.path().join("b.zip"), &files);
    let bytes_a = fs::read(&zip_a).unwrap();
    let bytes_b = fs::read(&zip_b).unwrap();
    assert_eq!(bytes_a, bytes_b);

    let archive = zip::ZipArchive::new(fs::File::open(&zip_a).unwrap()).unwrap();
    let mut names: Vec<String> = archive
        .file_names()
        .map(|name| name.unwrap().into_owned())
        .collect();
    names.sort();
    let mut expected: Vec<String> = files.iter().map(|(name, _)| name.clone()).collect();
    expected.sort();
    assert_eq!(names, expected);

    let spec = build_payload_spec("https://example.test/downloads/som.zip", &zip_a, &files);
    assert_eq!(spec.sha256, sha256_hex(&bytes_a));
    assert_eq!(spec.size, bytes_a.len() as u64);
    assert_eq!(spec.files.len(), 6);
    for file in &spec.files {
        let (_, bytes) = files
            .iter()
            .find(|(name, _)| name == &file.name)
            .expect("payload file exists");
        assert_eq!(file.sha256, sha256_hex(bytes));
        assert_eq!(file.size, bytes.len() as u64);
    }

    let entry = payload_index_entry(
        "shadow-of-mordor-greek",
        "shadow-of-mordor-greek-0.1.0.zip",
        &zip_a,
        &files,
    );
    assert_eq!(entry.sha256, spec.sha256);
    assert_eq!(entry.files, spec.files);
    let index = payload_index(vec![entry]);
    assert_eq!(index.schema_version, 1);
    assert_eq!(index.payloads.len(), 1);
}

#[test]
fn metadata_builders_produce_contract_shaped_models() {
    let som_game = som_source_game();
    assert_eq!(som_game.id, SOM_GAME_ID);
    let sow_game = sow_source_game();
    assert_eq!(sow_game.id, SOW_GAME_ID);

    let som_mod = som_source_mod();
    assert_eq!(som_mod.game_id, SOM_GAME_ID);
    assert_eq!(som_mod.version.to_string(), "0.1.0");
    assert_eq!(som_mod.released_at.to_string(), "2026-12-29");
    assert_eq!(som_mod.recipe.kind, RecipeKind::Overlay);
    assert_eq!(
        som_mod.recipe.config_line.strategy,
        ArchCfgStrategy::AppendEnd
    );
    assert_eq!(som_mod.recipe.styles.len(), 2);
    assert_eq!(som_mod.recipe.styles[0].id, "full");
    assert_eq!(som_mod.recipe.styles[0].files.len(), 2);
    assert!(som_mod.recipe.styles[0].compat_archive_mode.is_some());
    assert_eq!(som_mod.recipe.styles[1].id, "subtitles");
    assert_eq!(som_mod.recipe.styles[1].files.len(), 2);
    serde_json::from_value::<Value>(serde_json::to_value(&som_mod).unwrap())
        .expect("source mod serializes to json");

    let sow_mod = sow_source_mod();
    assert_eq!(sow_mod.game_id, SOW_GAME_ID);
    assert_eq!(
        sow_mod.recipe.config_line.strategy,
        ArchCfgStrategy::InsertAfterHotChunk
    );
    assert_eq!(sow_mod.recipe.styles.len(), 2);
    assert_eq!(sow_mod.recipe.styles[0].id, "full");
    assert_eq!(sow_mod.recipe.styles[0].files.len(), 4);
    assert!(sow_mod.recipe.styles[0].compat_archive_mode.is_none());
    assert_eq!(sow_mod.recipe.styles[1].id, "subtitles");
    assert_eq!(sow_mod.recipe.styles[1].files.len(), 4);

    let temp = tempfile::tempdir().unwrap();
    let som_zip = write_payload_zip(
        temp.path().join("shadow-of-mordor-greek-0.1.0.zip"),
        &fixture_payload_files_som(),
    );
    let sow_zip = write_payload_zip(
        temp.path().join("shadow-of-war-greek-0.1.0.zip"),
        &fixture_payload_files_sow(),
    );
    let som_built = som_built_mod_with_zip(
        "https://ellinify.example/downloads/shadow-of-mordor-greek-0.1.0.zip",
        &som_zip,
    );
    assert_eq!(som_built.payload.files.len(), 6);
    assert_eq!(som_built.game_id, SOM_GAME_ID);
    let sow_built = sow_built_mod_with_zip(
        "https://ellinify.example/downloads/shadow-of-war-greek-0.1.0.zip",
        &sow_zip,
    );
    assert_eq!(sow_built.payload.files.len(), 5);

    let som_built_game = som_built_game_with_zip(
        "https://ellinify.example/downloads/shadow-of-mordor-greek-0.1.0.zip",
        &som_zip,
    );
    let catalog = built_catalog("https://ellinify.example", vec![som_built_game]);
    assert_eq!(catalog.schema_version, 1);
    assert_eq!(catalog.games[0].mods[0].payload.files.len(), 6);
    let json = serde_json::to_value(&catalog).unwrap();
    assert!(json["games"][0]["mods"][0]["payload"]["url"]
        .as_str()
        .unwrap()
        .starts_with("https://ellinify.example/downloads/"));
}
