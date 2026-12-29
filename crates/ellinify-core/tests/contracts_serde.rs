use std::fmt::Debug;

use ellinify_core::types::{
    ArchCfgStrategy, BackupManifest, BuiltCatalog, BuiltMod, CheckItemStatus, CheckReport,
    InstallStatus, ManifestStatus, PayloadIndex, Platform, ProgressPhase, ProgressUpdate,
    RecipeKind, Settings, SourceGame, SourceMod, StoreKind,
};
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::{json, Value};

const SHA_HEX: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

fn roundtrip<T>(value: &T)
where
    T: Serialize + DeserializeOwned + PartialEq + Debug,
{
    let encoded = serde_json::to_string(value).expect("serialize");
    let decoded: T = serde_json::from_str(&encoded).expect("deserialize");
    assert_eq!(&decoded, value);
}

fn assert_value_roundtrip<T>(input: Value)
where
    T: Serialize + DeserializeOwned + PartialEq + Debug,
{
    let parsed: T = serde_json::from_value(input.clone()).expect("deserialize contract example");
    let output = serde_json::to_value(&parsed).expect("serialize back to json");
    assert_eq!(output, input);
    roundtrip(&parsed);
}

fn som_source_game_example() -> Value {
    serde_json::from_str(
        r#"{
  "schema_version": 1,
  "id": "shadow-of-mordor-goty",
  "title": "Middle-earth™: Shadow of Mordor™ — Game of the Year Edition",
  "title_el": "Middle-earth: Shadow of Mordor — Game of the Year Edition",
  "summary_el": "Ελληνική μετάφραση κειμένων για το Shadow of Mordor (GOTY, Steam).",
  "stores": [{ "store": "steam", "app_id": "241930", "steam_dir_hints": ["ShadowOfMordor"] }],
  "platforms": ["windows", "linux"],
  "validation": {
    "strong_markers": ["x64/default.archcfg", "x64/ShadowOfMordor.exe", "ShadowOfMordor.exe"],
    "loose_globs": ["*.arch05"]
  },
  "mods": ["greek-el"]
}"#,
    )
    .expect("valid json")
}

fn sow_source_game_example() -> Value {
    serde_json::from_str(
        r#"{
  "schema_version": 1,
  "id": "shadow-of-war",
  "title": "Middle-earth™: Shadow of War™",
  "title_el": "Middle-earth: Shadow of War",
  "summary_el": "Ελληνική μετάφραση κειμένων για το Shadow of War (Steam).",
  "stores": [{ "store": "steam", "app_id": "356190", "steam_dir_hints": ["ShadowOfWar", "Shadow of War"] }],
  "platforms": ["windows", "linux"],
  "validation": {
    "strong_markers": ["x64/default.archcfg", "x64/ShadowOfWar.exe", "ShadowOfWar.exe"],
    "loose_globs": ["*.arch06", "x64/*.arch06"]
  },
  "mods": ["greek-el"]
}"#,
    )
    .expect("valid json")
}

fn som_source_mod_example() -> Value {
    serde_json::from_str(
        r#"{
  "schema_version": 1,
  "game_id": "shadow-of-mordor-goty",
  "id": "greek-el",
  "name_el": "Ελληνικά (Κείμενο)",
  "version": "0.1.0",
  "released_at": "2026-12-29",
  "summary_el": "Πλήρης ελληνική μετάφραση κειμένων. Η αγγλική φωνή παραμένει.",
  "payload": { "id": "shadow-of-mordor-greek", "archive": "shadow-of-mordor-greek-0.1.0.zip" },
  "recipe": {
    "kind": "overlay",
    "config_line": {
      "path": "x64/default.archcfg",
      "line": "..\\el_overlay",
      "strategy": "append_end",
      "require_crlf": true
    },
    "styles": [
      {
        "id": "full",
        "name_el": "Πλήρη ελληνικά",
        "description_el": "Όλα τα κείμενα στα ελληνικά.",
        "files": [
          { "payload_file": "globalresources_en.embb", "dest": "el_overlay/globalbundles/globalresources_en.embb" },
          { "payload_file": "font_latin.embb", "dest": "el_overlay/interface/bundles/gfx/font_latin.embb" }
        ],
        "compat_archive_mode": {
          "kind": "som-archive",
          "required_payload_files": ["globalresources_en.embb","globalresources_en.bndlxml05","font_latin.embb","font_latin.bndlxml05"]
        }
      }
    ]
  },
  "backup": { "dir": "_ellinify_backup", "legacy_dirs": ["_greek_mod_backup"] },
  "notes_el": ["Στο Steam: Ιδιότητες → Γλώσσα → English.", "Τα αγγλικά voice μένουν αγγλικά."],
  "changelog_el": [{ "version": "0.1.0", "date": "2026-12-29", "items_el": ["Αρχική κυκλοφορία"] }],
  "credits_ref": "catalog/credits/shadow-of-mordor-goty.md",
  "license": "Fan-made localization (see credits)"
}"#,
    )
    .expect("valid json")
}

fn sow_source_mod_example() -> Value {
    serde_json::from_str(
        r#"{
  "schema_version": 1,
  "game_id": "shadow-of-war",
  "id": "greek-el",
  "name_el": "Ελληνικά (Κείμενο)",
  "version": "0.1.0",
  "released_at": "2026-12-29",
  "summary_el": "Πλήρης ελληνική μετάφραση κειμένων. Η αγγλική φωνή παραμένει.",
  "payload": { "id": "shadow-of-war-greek", "archive": "shadow-of-war-greek-0.1.0.zip" },
  "recipe": {
    "kind": "overlay",
    "config_line": {
      "path": "x64/default.archcfg",
      "line": "..\\el_overlay",
      "strategy": "insert_after_hotchunk",
      "require_crlf": true
    },
    "styles": [
      {
        "id": "full",
        "name_el": "Πλήρη ελληνικά",
        "description_el": "Όλα τα κείμενα στα ελληνικά.",
        "files": [
          { "payload_file": "string.strdb", "dest": "el_overlay/database/string/enus/string.strdb" },
          { "payload_file": "font_latin.embb", "dest": "el_overlay/interface/bundles/gfx/font_latin.embb" },
          { "payload_file": "font_latin.bndl", "dest": "el_overlay/interface/bundles/gfx/font_latin.bndl" },
          { "payload_file": "fonts_latin.gfx", "dest": "el_overlay/interface/fonts/fonts_latin.gfx" }
        ]
      }
    ]
  },
  "backup": { "dir": "_ellinify_backup", "legacy_dirs": ["_greek_mod_backup"] },
  "notes_el": ["Στο Steam: Ιδιότητες → Γλώσσα → English.", "Τα αγγλικά voice μένουν αγγλικά."],
  "changelog_el": [{ "version": "0.1.0", "date": "2026-12-29", "items_el": ["Αρχική κυκλοφορία"] }],
  "credits_ref": "catalog/credits/shadow-of-war.md",
  "license": "Fan-made localization (see credits)"
}"#,
    )
    .expect("valid json")
}

fn built_catalog_example() -> Value {
    serde_json::from_str(
        r#"{
  "schema_version": 1,
  "generated_at": "2026-12-29T00:00:00Z",
  "app_min_version": "0.1.0",
  "site_url": "https://ellinify.example",
  "games": [
    {
      "schema_version": 1,
      "id": "shadow-of-mordor-goty",
      "title": "Middle-earth™: Shadow of Mordor™ — Game of the Year Edition",
      "title_el": "Middle-earth: Shadow of Mordor — Game of the Year Edition",
      "summary_el": "Ελληνική μετάφραση κειμένων για το Shadow of Mordor (GOTY, Steam).",
      "stores": [{ "store": "steam", "app_id": "241930", "steam_dir_hints": ["ShadowOfMordor"] }],
      "platforms": ["windows", "linux"],
      "validation": {
        "strong_markers": ["x64/default.archcfg", "x64/ShadowOfMordor.exe", "ShadowOfMordor.exe"],
        "loose_globs": ["*.arch05"]
      },
      "mods": [
        {
          "schema_version": 1,
          "game_id": "shadow-of-mordor-goty",
          "id": "greek-el",
          "name_el": "Ελληνικά (Κείμενο)",
          "version": "0.1.0",
          "released_at": "2026-12-29",
          "summary_el": "Πλήρης ελληνική μετάφραση κειμένων. Η αγγλική φωνή παραμένει.",
          "payload": {
            "url": "https://ellinify.example/downloads/shadow-of-mordor-greek-0.1.0.zip",
            "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
            "size": 123,
            "files": [{ "name": "globalresources_en.embb", "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef", "size": 3951288 }]
          },
          "recipe": {
            "kind": "overlay",
            "config_line": {
              "path": "x64/default.archcfg",
              "line": "..\\el_overlay",
              "strategy": "append_end",
              "require_crlf": true
            },
            "styles": [
              {
                "id": "full",
                "name_el": "Πλήρη ελληνικά",
                "description_el": "Όλα τα κείμενα στα ελληνικά.",
                "files": [
                  { "payload_file": "globalresources_en.embb", "dest": "el_overlay/globalbundles/globalresources_en.embb" },
                  { "payload_file": "font_latin.embb", "dest": "el_overlay/interface/bundles/gfx/font_latin.embb" }
                ],
                "compat_archive_mode": {
                  "kind": "som-archive",
                  "required_payload_files": ["globalresources_en.embb","globalresources_en.bndlxml05","font_latin.embb","font_latin.bndlxml05"]
                }
              }
            ]
          },
          "backup": { "dir": "_ellinify_backup", "legacy_dirs": ["_greek_mod_backup"] },
          "notes_el": ["Στο Steam: Ιδιότητες → Γλώσσα → English.", "Τα αγγλικά voice μένουν αγγλικά."],
          "changelog_el": [{ "version": "0.1.0", "date": "2026-12-29", "items_el": ["Αρχική κυκλοφορία"] }],
          "credits_ref": "catalog/credits/shadow-of-mordor-goty.md",
          "license": "Fan-made localization (see credits)"
        }
      ]
    }
  ]
}"#,
    )
    .expect("valid json")
}

fn payload_index_example() -> Value {
    serde_json::from_str(
        r#"{
  "schema_version": 1,
  "payloads": [
    {
      "id": "shadow-of-mordor-greek",
      "archive": "shadow-of-mordor-greek-0.1.0.zip",
      "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      "size": 21635782,
      "files": [
        { "name": "font_latin.embb", "sha256": "1fd80117bbca2a6c1e0822dca87929f46d194f4a6da9f2fe495d3b2d02cf08ac", "size": 2793349 }
      ]
    }
  ]
}"#,
    )
    .expect("valid json")
}

fn backup_manifest_example() -> Value {
    json!({
      "manifest_version": 1,
      "tool": "ellinify",
      "app_version": "0.1.0",
      "game_id": "shadow-of-mordor-goty",
      "mod_id": "greek-el",
      "mod_version": "0.1.0",
      "recipe_kind": "overlay",
      "style": "full",
      "status": "installing",
      "created_at": "2026-12-29T00:00:00Z",
      "updated_at": "2026-12-29T00:00:00Z",
      "game_dir": "/abs/path/to/game",
      "archcfg": {
        "path": "x64/default.archcfg",
        "line": "..\\el_overlay",
        "original_sha256": SHA_HEX,
        "original_size": 140,
        "installed_sha256": SHA_HEX,
        "installed_size": 158,
        "strategy": "append_end"
      },
      "backed_up": [
        {
          "path": "x64/default.archcfg",
          "backup": "files/x64/default.archcfg",
          "sha256": SHA_HEX,
          "size": 140
        }
      ],
      "payloads": {
        "globalresources_en.embb": { "sha256": SHA_HEX, "size": 3951288 }
      },
      "created": [
        {
          "path": "el_overlay/globalbundles/globalresources_en.embb",
          "payload": "globalresources_en.embb",
          "sha256": SHA_HEX,
          "size": 3951288
        }
      ],
      "archives": [],
      "loose": []
    })
}

fn archive_manifest_example() -> Value {
    json!({
      "manifest_version": 1,
      "tool": "ellinify",
      "app_version": "0.1.0",
      "game_id": "shadow-of-mordor-goty",
      "mod_id": "greek-el",
      "mod_version": "0.1.0",
      "recipe_kind": "archive",
      "style": "subtitles",
      "status": "installed",
      "created_at": "2026-12-29T00:00:00Z",
      "updated_at": "2026-12-29T00:00:00Z",
      "game_dir": "/abs/path/to/game",
      "backed_up": [
        {
          "path": "global.arch05",
          "backup": "files/global.arch05",
          "sha256": SHA_HEX,
          "size": 1024
        }
      ],
      "payloads": {
        "globalresources_en.embb": { "sha256": SHA_HEX, "size": 3951288 }
      },
      "created": [],
      "archives": [
        {
          "path": "global.arch05",
          "backup": "files/global.arch05",
          "original_sha256": SHA_HEX,
          "original_size": 1024,
          "installed_sha256": SHA_HEX,
          "installed_size": 2048,
          "backend": "builtin-stream",
          "entries": [
            {
              "path": "globalbundles\\globalresources_en.embb",
              "payload": "globalresources_en.embb",
              "original_size": 100,
              "original_sha256": SHA_HEX,
              "installed_sha256": SHA_HEX,
              "installed_size": 3951288
            }
          ]
        }
      ],
      "loose": [
        {
          "path": "game/globalbundles/globalresources_en.embb",
          "payload": "globalresources_en.embb",
          "backup": "files/game/globalbundles/globalresources_en.embb",
          "original_sha256": SHA_HEX,
          "original_size": 100,
          "installed_sha256": SHA_HEX,
          "installed_size": 3951288
        }
      ]
    })
}

#[test]
fn source_game_examples_deserialize_and_roundtrip() {
    let som = som_source_game_example();
    assert_value_roundtrip::<SourceGame>(som.clone());
    let parsed: SourceGame = serde_json::from_value(som).expect("parse som game");
    assert_eq!(parsed.id, "shadow-of-mordor-goty");
    assert_eq!(parsed.platforms, vec![Platform::Windows, Platform::Linux]);
    assert_eq!(parsed.stores[0].store, StoreKind::Steam);
    assert_eq!(parsed.stores[0].app_id.as_deref(), Some("241930"));
    assert_eq!(parsed.validation.strong_markers.len(), 3);

    let sow = sow_source_game_example();
    assert_value_roundtrip::<SourceGame>(sow.clone());
    let parsed: SourceGame = serde_json::from_value(sow).expect("parse sow game");
    assert_eq!(parsed.id, "shadow-of-war");
    assert_eq!(parsed.stores[0].app_id.as_deref(), Some("356190"));
    assert_eq!(
        parsed.validation.loose_globs,
        vec!["*.arch06", "x64/*.arch06"]
    );
}

#[test]
fn source_mod_examples_deserialize_and_roundtrip() {
    let som = som_source_mod_example();
    assert_value_roundtrip::<SourceMod>(som.clone());
    let parsed: SourceMod = serde_json::from_value(som).expect("parse som mod");
    assert_eq!(parsed.game_id, "shadow-of-mordor-goty");
    assert_eq!(parsed.version.to_string(), "0.1.0");
    assert_eq!(parsed.released_at.to_string(), "2026-12-29");
    assert_eq!(parsed.recipe.kind, RecipeKind::Overlay);
    assert_eq!(
        parsed.recipe.config_line.strategy,
        ArchCfgStrategy::AppendEnd
    );
    assert_eq!(parsed.recipe.config_line.line, "..\\el_overlay");
    assert_eq!(parsed.recipe.styles.len(), 1);
    assert_eq!(parsed.recipe.styles[0].files.len(), 2);
    assert!(parsed.recipe.styles[0].compat_archive_mode.is_some());
    assert_eq!(parsed.changelog_el[0].items_el, vec!["Αρχική κυκλοφορία"]);

    let sow = sow_source_mod_example();
    assert_value_roundtrip::<SourceMod>(sow.clone());
    let parsed: SourceMod = serde_json::from_value(sow).expect("parse sow mod");
    assert_eq!(parsed.game_id, "shadow-of-war");
    assert_eq!(parsed.recipe.styles[0].files.len(), 4);
    assert_eq!(
        parsed.recipe.config_line.strategy,
        ArchCfgStrategy::InsertAfterHotChunk
    );
    assert!(parsed.recipe.styles[0].compat_archive_mode.is_none());
}

#[test]
fn built_catalog_example_deserializes_and_roundtrips() {
    let value = built_catalog_example();
    assert_value_roundtrip::<BuiltCatalog>(value.clone());
    let catalog: BuiltCatalog = serde_json::from_value(value).expect("parse built catalog");
    assert_eq!(catalog.schema_version, 1);
    assert_eq!(catalog.site_url, "https://ellinify.example");
    assert_eq!(catalog.app_min_version.to_string(), "0.1.0");
    assert_eq!(catalog.games.len(), 1);
    let built_mod: &BuiltMod = &catalog.games[0].mods[0];
    assert_eq!(built_mod.id, "greek-el");
    assert_eq!(
        built_mod.payload.url,
        "https://ellinify.example/downloads/shadow-of-mordor-greek-0.1.0.zip"
    );
    assert_eq!(built_mod.payload.files[0].name, "globalresources_en.embb");
    assert_eq!(built_mod.payload.files[0].size, 3951288);

    let encoded = serde_json::to_value(&catalog).expect("serialize catalog");
    let payload = &encoded["games"][0]["mods"][0]["payload"];
    assert!(payload.get("id").is_none());
    assert!(payload.get("archive").is_none());
    assert!(payload.get("url").is_some());
}

#[test]
fn payload_index_example_deserializes_and_roundtrips() {
    let value = payload_index_example();
    assert_value_roundtrip::<PayloadIndex>(value.clone());
    let index: PayloadIndex = serde_json::from_value(value).expect("parse payload index");
    assert_eq!(index.payloads.len(), 1);
    assert_eq!(index.payloads[0].id, "shadow-of-mordor-greek");
    assert_eq!(index.payloads[0].files[0].size, 2793349);
}

#[test]
fn backup_manifest_examples_deserialize_and_roundtrip() {
    let overlay = backup_manifest_example();
    assert_value_roundtrip::<BackupManifest>(overlay.clone());
    let manifest: BackupManifest = serde_json::from_value(overlay).expect("parse overlay manifest");
    assert_eq!(manifest.tool, "ellinify");
    assert_eq!(manifest.status, ManifestStatus::Installing);
    assert_eq!(manifest.recipe_kind, RecipeKind::Overlay);
    assert_eq!(
        manifest.archcfg.as_ref().expect("archcfg").strategy,
        ArchCfgStrategy::AppendEnd
    );
    assert_eq!(manifest.payloads["globalresources_en.embb"].size, 3951288);
    assert_eq!(manifest.style.as_deref(), Some("full"));

    let archive = archive_manifest_example();
    assert_value_roundtrip::<BackupManifest>(archive.clone());
    let manifest: BackupManifest = serde_json::from_value(archive).expect("parse archive manifest");
    assert_eq!(manifest.recipe_kind, RecipeKind::Archive);
    assert_eq!(manifest.status, ManifestStatus::Installed);
    assert!(manifest.archcfg.is_none());
    assert_eq!(manifest.archives.len(), 1);
    assert_eq!(manifest.archives[0].entries.len(), 1);
    assert_eq!(manifest.loose.len(), 1);
    assert_eq!(manifest.style.as_deref(), Some("subtitles"));
    let encoded = serde_json::to_value(&manifest).expect("serialize archive manifest");
    assert!(encoded.get("archcfg").is_none());
    assert_eq!(encoded["style"], "subtitles");
}

#[test]
fn settings_example_roundtrips_and_defaults_are_valid() {
    let value = json!({
      "schema_version": 1,
      "manual_game_dirs": { "shadow-of-mordor-goty": "/games/som" },
      "catalog_url_override": "https://example.test/catalog.json"
    });
    assert_value_roundtrip::<Settings>(value);

    let default = Settings::default();
    assert_eq!(default.schema_version, 1);
    assert!(default.manual_game_dirs.is_empty());
    assert!(default.catalog_url_override.is_none());
    let encoded = serde_json::to_value(&default).expect("serialize default settings");
    assert_eq!(
        encoded,
        json!({ "schema_version": 1, "manual_game_dirs": {} })
    );
    let reparsed: Settings = serde_json::from_value(encoded).expect("parse default settings");
    assert_eq!(reparsed, default);
}

#[test]
fn strict_models_reject_unknown_fields_and_invalid_values() {
    let mut game = som_source_game_example();
    game["extra"] = json!(true);
    assert!(serde_json::from_value::<SourceGame>(game).is_err());

    let mut game = som_source_game_example();
    game["platforms"] = json!(["macos"]);
    assert!(serde_json::from_value::<SourceGame>(game).is_err());

    let mut game = som_source_game_example();
    game["validation"]["strong_markers"] = json!(["../escape"]);
    // Structure-only deserialization accepts strings; semantic path checks live in catalog.rs.
    assert!(serde_json::from_value::<SourceGame>(game).is_ok());

    let mut mod_value = som_source_mod_example();
    mod_value["extra"] = json!("nope");
    assert!(serde_json::from_value::<SourceMod>(mod_value).is_err());

    let mut mod_value = som_source_mod_example();
    mod_value["version"] = json!("not-semver");
    assert!(serde_json::from_value::<SourceMod>(mod_value).is_err());

    let mut mod_value = som_source_mod_example();
    mod_value["released_at"] = json!("29/12/2026");
    assert!(serde_json::from_value::<SourceMod>(mod_value).is_err());

    let mut mod_value = som_source_mod_example();
    mod_value["recipe"]["config_line"]["strategy"] = json!("bogus");
    assert!(serde_json::from_value::<SourceMod>(mod_value).is_err());

    let mut built = built_catalog_example();
    built["games"][0]["mods"][0]["recipe"]["styles"][0]["files"][0]["dest"] = json!("../escape");
    assert!(serde_json::from_value::<BuiltCatalog>(built).is_ok()); // semantic checks live in catalog.rs
    let mut built = built_catalog_example();
    built["games"][0]["mods"][0]["payload"]["id"] = json!("shadow-of-mordor-greek");
    assert!(serde_json::from_value::<BuiltCatalog>(built).is_err());

    let mut manifest = backup_manifest_example();
    manifest["extra"] = json!(1);
    assert!(serde_json::from_value::<BackupManifest>(manifest).is_err());

    let mut settings = json!({ "schema_version": 1, "manual_game_dirs": {}, "extra": 1 });
    assert!(serde_json::from_value::<Settings>(settings.clone()).is_err());
    settings = json!({ "schema_version": 1, "manual_game_dirs": {} });
    assert!(serde_json::from_value::<Settings>(settings).is_ok());
}

#[test]
fn report_and_progress_types_serialize_contract_strings() {
    assert_eq!(
        serde_json::to_string(&InstallStatus::LegacyInstalled).unwrap(),
        "\"legacy_installed\""
    );
    assert_eq!(
        serde_json::to_string(&CheckItemStatus::Warn).unwrap(),
        "\"warn\""
    );
    assert_eq!(
        serde_json::to_string(&ProgressPhase::Finalizing).unwrap(),
        "\"finalizing\""
    );
    assert_eq!(
        serde_json::to_string(&RecipeKind::Archive).unwrap(),
        "\"archive\""
    );

    let report = CheckReport::from_items(vec![
        ellinify_core::types::CheckItem::ok("manifest", None),
        ellinify_core::types::CheckItem::fail("overlay_files", Some("hash mismatch".into())),
    ]);
    assert!(!report.ok);
    roundtrip(&report);

    let update = ProgressUpdate::new(ProgressPhase::Downloading, Some(10), Some(100));
    roundtrip(&update);
}
