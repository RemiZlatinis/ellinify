use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;

use ellinify_core::catalog::{parse_source_game, parse_source_mod, Catalog};
use ellinify_core::types::{
    ArchCfgStrategy, CompatArchiveKind, PayloadIndex, PayloadIndexEntry, Platform, RecipeKind,
    SourceGame, SourceMod, StoreKind,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

const SOM_ID: &str = "shadow-of-mordor-goty";
const SOW_ID: &str = "shadow-of-war";
const PAYLOAD_SOM_ID: &str = "shadow-of-mordor-greek";
const PAYLOAD_SOW_ID: &str = "shadow-of-war-greek";

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn read_repo_text(relative: &str) -> String {
    let path = repo_root().join(relative);
    fs::read_to_string(&path).unwrap_or_else(|error| panic!("read {}: {error}", path.display()))
}

fn load_games() -> (SourceGame, SourceGame) {
    let som = parse_source_game(&read_repo_text("catalog/games/shadow-of-mordor-goty.json"))
        .expect("SoM source game validates");
    let sow = parse_source_game(&read_repo_text("catalog/games/shadow-of-war.json"))
        .expect("SoW source game validates");
    (som, sow)
}

fn load_mods() -> (SourceMod, SourceMod) {
    let som = parse_source_mod(&read_repo_text(
        "catalog/mods/shadow-of-mordor-goty/greek-el.json",
    ))
    .expect("SoM source mod validates");
    let sow = parse_source_mod(&read_repo_text("catalog/mods/shadow-of-war/greek-el.json"))
        .expect("SoW source mod validates");
    (som, sow)
}

fn load_payload_index() -> PayloadIndex {
    let index: PayloadIndex = serde_json::from_str(&read_repo_text("catalog/payloads/index.json"))
        .expect("payload index parses strictly");
    assert_eq!(index.schema_version, 1);
    index
}

fn payload_entry<'a>(index: &'a PayloadIndex, id: &str) -> &'a PayloadIndexEntry {
    index
        .payloads
        .iter()
        .find(|entry| entry.id == id)
        .unwrap_or_else(|| panic!("missing payload {id}"))
}

#[test]
fn real_source_games_match_the_contract() {
    let (som, sow) = load_games();

    assert_eq!(som.id, SOM_ID);
    assert_eq!(som.schema_version, 1);
    assert_eq!(som.title, "Middle-earth™: Shadow of Mordor™");
    assert_eq!(som.title_el, "Middle-earth: Shadow of Mordor");
    assert_eq!(
        som.summary_el,
        "Ελληνική μετάφραση κειμένων για το Shadow of Mordor (Steam)."
    );
    assert_eq!(som.stores.len(), 1);
    assert_eq!(som.stores[0].store, StoreKind::Steam);
    assert_eq!(som.stores[0].app_id.as_deref(), Some("241930"));
    assert_eq!(
        som.stores[0].steam_dir_hints,
        vec!["ShadowOfMordor", "Shadow of Mordor"]
    );
    assert_eq!(som.platforms, vec![Platform::Windows, Platform::Linux]);
    assert_eq!(
        som.validation.strong_markers,
        vec![
            "x64/default.archcfg",
            "x64/ShadowOfMordor.exe",
            "ShadowOfMordor.exe"
        ]
    );
    assert_eq!(som.validation.loose_globs, vec!["*.arch05"]);
    assert_eq!(som.mods, vec!["greek-el"]);

    assert_eq!(sow.id, SOW_ID);
    assert_eq!(sow.schema_version, 1);
    assert_eq!(sow.title, "Middle-earth™: Shadow of War™");
    assert_eq!(sow.title_el, "Middle-earth: Shadow of War");
    assert_eq!(
        sow.summary_el,
        "Ελληνική μετάφραση κειμένων για το Shadow of War (Steam)."
    );
    assert_eq!(sow.stores.len(), 1);
    assert_eq!(sow.stores[0].store, StoreKind::Steam);
    assert_eq!(sow.stores[0].app_id.as_deref(), Some("356190"));
    assert_eq!(
        sow.stores[0].steam_dir_hints,
        vec!["ShadowOfWar", "Shadow of War"]
    );
    assert_eq!(sow.platforms, vec![Platform::Windows, Platform::Linux]);
    assert_eq!(
        sow.validation.strong_markers,
        vec![
            "x64/default.archcfg",
            "x64/ShadowOfWar.exe",
            "ShadowOfWar.exe"
        ]
    );
    assert_eq!(sow.validation.loose_globs, vec!["*.arch06", "x64/*.arch06"]);
    assert_eq!(sow.mods, vec!["greek-el"]);

    for game in [&som, &sow] {
        assert!(!game.title.contains("Edition"), "title: {}", game.title);
        assert!(
            !game.title_el.contains("Edition"),
            "title_el: {}",
            game.title_el
        );
        assert!(
            !game.summary_el.contains("GOTY") && !game.summary_el.contains("Edition"),
            "summary_el: {}",
            game.summary_el
        );
    }
}

#[test]
fn real_source_mods_match_the_contract_and_payload_files() {
    let (som, sow) = load_mods();
    let index = load_payload_index();

    assert_eq!(index.payloads.len(), 2);
    let mut payload_ids = BTreeSet::new();
    let mut payload_archives = BTreeSet::new();
    for entry in &index.payloads {
        assert!(payload_ids.insert(entry.id.as_str()));
        assert!(payload_archives.insert(entry.archive.as_str()));
        let zip_path = repo_root().join("catalog/payloads").join(&entry.archive);
        let bytes = fs::read(&zip_path)
            .unwrap_or_else(|error| panic!("read {}: {error}", zip_path.display()));
        assert_eq!(bytes.len() as u64, entry.size, "{} size", entry.archive);
        let digest = hex::encode(Sha256::digest(&bytes));
        assert_eq!(digest, entry.sha256, "{} sha256", entry.archive);
    }

    for (source_mod, expected_game, expected_payload_id) in [
        (&som, SOM_ID, PAYLOAD_SOM_ID),
        (&sow, SOW_ID, PAYLOAD_SOW_ID),
    ] {
        let expected_version = source_mod.version.to_string();
        let expected_archive = format!("{expected_payload_id}-{expected_version}.zip");
        assert_eq!(source_mod.schema_version, 1);
        assert_eq!(source_mod.game_id, expected_game);
        assert_eq!(source_mod.id, "greek-el");
        assert_eq!(source_mod.name_el, "Ελληνικά (Κείμενο)");
        assert!(source_mod.version.to_string().matches('.').count() >= 2);
        assert!(source_mod
            .payload
            .url
            .as_deref()
            .is_some_and(|url| url.starts_with("https://github.com/")
                && url.ends_with(&expected_archive)
                && url.contains(&format!("/releases/download/v{expected_version}/"))));
        assert_eq!(source_mod.released_at.to_string().len(), 10);
        assert_eq!(source_mod.payload.id, expected_payload_id);
        assert_eq!(source_mod.payload.archive, expected_archive);
        assert_eq!(source_mod.recipe.kind, RecipeKind::Overlay);
        assert_eq!(source_mod.recipe.config_line.path, "x64/default.archcfg");
        assert_eq!(source_mod.recipe.config_line.line, "..\\el_overlay");
        assert!(source_mod.recipe.config_line.require_crlf);
        assert_eq!(source_mod.backup.dir, "_ellinify_backup");
        assert_eq!(source_mod.backup.legacy_dirs, vec!["_greek_mod_backup"]);
        assert_eq!(
            source_mod.credits_ref,
            format!("catalog/credits/{expected_game}.md")
        );
        assert_eq!(source_mod.license, "Fan-made localization (see credits)");
        assert!(source_mod.changelog_el.len() >= 2);
        assert_eq!(source_mod.changelog_el[0].version, source_mod.version);
        assert_eq!(source_mod.changelog_el[0].date, source_mod.released_at);
        assert!(!source_mod.changelog_el[0].items_el.is_empty());
        assert!(source_mod
            .changelog_el
            .iter()
            .any(|entry| entry.version.to_string() == "0.1.0"));
        assert_eq!(source_mod.recipe.styles.len(), 2);
        assert_eq!(source_mod.recipe.styles[0].id, "full");
        assert_eq!(source_mod.recipe.styles[1].id, "subtitles");
        assert!(!source_mod.notes_el.is_empty());
        let notes = source_mod.notes_el.join("\n");
        assert!(notes.contains("English"), "notes: {notes}");
        assert!(notes.contains("φωνή"), "notes: {notes}");
        assert!(notes.contains("επιβεβαιωθεί"), "notes: {notes}");
        assert!(
            notes.contains("όλες τις εκδόσεις"),
            "mod notes must promise all game editions: {notes}"
        );
        assert!(
            !source_mod.summary_el.contains("GOTY") && !source_mod.summary_el.contains("Edition"),
            "mod summary must stay edition-neutral: {}",
            source_mod.summary_el
        );

        let entry = payload_entry(&index, &source_mod.payload.id);
        assert_eq!(entry.archive, source_mod.payload.archive);
        let payload_files: BTreeSet<&str> =
            entry.files.iter().map(|file| file.name.as_str()).collect();
        assert_eq!(payload_files.len(), entry.files.len());
        for style in &source_mod.recipe.styles {
            assert!(!style.name_el.trim().is_empty());
            assert!(!style.description_el.trim().is_empty());
            for recipe_file in &style.files {
                assert!(
                    payload_files.contains(recipe_file.payload_file.as_str()),
                    "recipe file {} missing from payload index",
                    recipe_file.payload_file
                );
            }
            if let Some(compat) = &style.compat_archive_mode {
                for required in &compat.required_payload_files {
                    assert!(
                        payload_files.contains(required.as_str()),
                        "compat file {required} missing from payload index"
                    );
                }
            }
        }
    }

    let som_files = |style_index: usize| {
        som.recipe.styles[style_index]
            .files
            .iter()
            .map(|file| (file.payload_file.as_str(), file.dest.as_str()))
            .collect::<Vec<_>>()
    };
    assert_eq!(
        som_files(0),
        vec![
            (
                "globalresources_en.embb",
                "el_overlay/globalbundles/globalresources_en.embb"
            ),
            (
                "font_latin.embb",
                "el_overlay/interface/bundles/gfx/font_latin.embb"
            )
        ]
    );
    assert_eq!(
        som_files(1),
        vec![
            (
                "globalresources_en.subtitles.embb",
                "el_overlay/globalbundles/globalresources_en.embb"
            ),
            (
                "font_latin.embb",
                "el_overlay/interface/bundles/gfx/font_latin.embb"
            )
        ]
    );
    assert_eq!(som.recipe.config_line.strategy, ArchCfgStrategy::AppendEnd);
    for (style_index, expected) in [
        (
            0,
            vec![
                "globalresources_en.embb",
                "globalresources_en.bndlxml05",
                "font_latin.embb",
                "font_latin.bndlxml05",
            ],
        ),
        (
            1,
            vec![
                "globalresources_en.subtitles.embb",
                "globalresources_en.subtitles.bndlxml05",
                "font_latin.embb",
                "font_latin.bndlxml05",
            ],
        ),
    ] {
        let compat = som.recipe.styles[style_index]
            .compat_archive_mode
            .as_ref()
            .expect("SoM compat archive mode");
        assert_eq!(compat.kind, CompatArchiveKind::SomArchive);
        assert_eq!(
            compat
                .required_payload_files
                .iter()
                .map(String::as_str)
                .collect::<Vec<_>>(),
            expected
        );
    }
    assert_eq!(som.notes_el.len(), 6);
    assert!(som.notes_el.join("\n").contains("27.863"));
    assert!(som.notes_el.join("\n").contains("υπότιτλοι"));

    let sow_files = |style_index: usize| {
        sow.recipe.styles[style_index]
            .files
            .iter()
            .map(|file| (file.payload_file.as_str(), file.dest.as_str()))
            .collect::<Vec<_>>()
    };
    assert_eq!(
        sow_files(0),
        vec![
            (
                "string.strdb",
                "el_overlay/database/string/enus/string.strdb"
            ),
            (
                "font_latin.embb",
                "el_overlay/interface/bundles/gfx/font_latin.embb"
            ),
            (
                "font_latin.bndl",
                "el_overlay/interface/bundles/gfx/font_latin.bndl"
            ),
            (
                "fonts_latin.gfx",
                "el_overlay/interface/fonts/fonts_latin.gfx"
            )
        ]
    );
    assert_eq!(
        sow_files(1),
        vec![
            (
                "string.subtitles.strdb",
                "el_overlay/database/string/enus/string.strdb"
            ),
            (
                "font_latin.embb",
                "el_overlay/interface/bundles/gfx/font_latin.embb"
            ),
            (
                "font_latin.bndl",
                "el_overlay/interface/bundles/gfx/font_latin.bndl"
            ),
            (
                "fonts_latin.gfx",
                "el_overlay/interface/fonts/fonts_latin.gfx"
            )
        ]
    );
    assert_eq!(
        sow.recipe.config_line.strategy,
        ArchCfgStrategy::InsertAfterHotChunk
    );
    assert!(sow
        .recipe
        .styles
        .iter()
        .all(|style| style.compat_archive_mode.is_none()));
    let sow_notes = sow.notes_el.join("\n");
    assert!(sow_notes.contains("68.547"));
    assert!(sow_notes.contains("59.968"));
    assert!(sow_notes.contains("5 γραμματοσειρές"));
    assert!(sow_notes.contains("CJK"));
    assert!(sow_notes.contains("Arial Unicode MS"));
}

#[test]
fn real_source_entries_compile_to_a_valid_remote_catalog() {
    let (som_game, sow_game) = load_games();
    let (som_mod, sow_mod) = load_mods();
    let index = load_payload_index();
    let site_url = "https://ellinify.example";

    let mut built_games = Vec::new();
    for (game, source_mod, payload_id) in [
        (&som_game, &som_mod, PAYLOAD_SOM_ID),
        (&sow_game, &sow_mod, PAYLOAD_SOW_ID),
    ] {
        let entry = payload_entry(&index, payload_id);
        let mut game_value = serde_json::to_value(game).expect("serialize game");
        let mut mod_value = serde_json::to_value(source_mod).expect("serialize mod");
        mod_value["payload"] = json!({
            "url": format!("{site_url}/downloads/{}", entry.archive),
            "sha256": entry.sha256,
            "size": entry.size,
            "files": entry.files,
        });
        game_value["mods"] = json!([mod_value]);
        built_games.push(game_value);
    }
    let catalog_value = json!({
        "schema_version": 1,
        "generated_at": "2026-12-29T00:00:00Z",
        "app_min_version": "0.1.0",
        "site_url": site_url,
        "games": built_games
    });

    let catalog = Catalog::from_json_str_remote(&catalog_value.to_string())
        .expect("resolved catalog validates as remote");
    assert_eq!(catalog.games.len(), 2);
    assert_eq!(catalog.games[0].id, SOM_ID);
    assert_eq!(catalog.games[1].id, SOW_ID);

    let built_som = &catalog.games[0].mods[0];
    assert_eq!(
        built_som.payload.url,
        format!(
            "{site_url}/downloads/{PAYLOAD_SOM_ID}-{}.zip",
            som_mod.version
        )
    );
    assert_eq!(built_som.payload.files.len(), 6);
    assert_eq!(
        built_som.recipe.styles[0]
            .compat_archive_mode
            .as_ref()
            .unwrap()
            .kind,
        CompatArchiveKind::SomArchive
    );
    let built_sow = &catalog.games[1].mods[0];
    assert_eq!(
        built_sow.payload.url,
        format!(
            "{site_url}/downloads/{PAYLOAD_SOW_ID}-{}.zip",
            sow_mod.version
        )
    );
    assert_eq!(built_sow.payload.files.len(), 5);

    // The resolved JSON is also valid when serialized/parsed through serde again.
    let roundtrip = serde_json::to_value(catalog.built()).expect("serialize built catalog");
    assert_eq!(roundtrip, catalog_value);
}

#[test]
fn credits_files_cover_required_attributions_and_license_notice() {
    let som = read_repo_text("catalog/credits/shadow-of-mordor-goty.md");
    let sow = read_repo_text("catalog/credits/shadow-of-war.md");

    for text in [&som, &sow] {
        assert!(text.to_lowercase().contains("not affiliated"));
        assert!(text.contains("Monolith Productions"));
        assert!(text.contains("Warner Bros."));
        assert!(text.contains("Middle-earth Enterprises"));
        assert!(text.contains("Valve"));
        assert!(text.contains("DejaVu"));
        assert!(text.contains("Bitstream Vera"));
        assert!(text.contains("Permission is hereby granted"));
        assert!(text.contains("MIT"));
        assert!(text.contains("No game files are included"));
    }

    for needle in [
        "27,863",
        "Team Waldo",
        "MordorPacker",
        "Ubuntu Mono",
        "FrizQuadrataTT",
        "MS PGothic",
        "WarpZephyr/MordorFormats",
        "awgs Foundry",
        "Hebrew",
    ] {
        assert!(som.contains(needle), "SoM credits missing {needle}");
    }
    for needle in [
        "68,547",
        "59089",
        "ImHex-Patterns",
        "xNightswitch",
        "hieutran018",
        "MiddleEarthShadowofWar_VIETHOA",
        "AstoriaRoman",
        "Arial Unicode MS",
        "Persian",
        "Thai",
        "awgs Foundry",
    ] {
        assert!(sow.contains(needle), "SoW credits missing {needle}");
    }
    assert!(som.len() > 1000);
    assert!(sow.len() > 1000);

    // credits_ref in the source mods points at existing files.
    let (som_mod, sow_mod) = load_mods();
    assert!(repo_root().join(&som_mod.credits_ref).is_file());
    assert!(repo_root().join(&sow_mod.credits_ref).is_file());
}

#[test]
fn source_files_are_valid_json_for_external_schema_validation() {
    for path in [
        "catalog/games/shadow-of-mordor-goty.json",
        "catalog/games/shadow-of-war.json",
        "catalog/mods/shadow-of-mordor-goty/greek-el.json",
        "catalog/mods/shadow-of-war/greek-el.json",
    ] {
        let text = read_repo_text(path);
        let value: Value = serde_json::from_str(&text).expect("valid JSON");
        assert!(value.is_object(), "{path} root object");
    }
}
