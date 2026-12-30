use ellinify_core::catalog::{Catalog, CatalogOrigin};
use ellinify_core::error::{CoreError, CoreResult};
use ellinify_core::types::BuiltCatalog;
use serde_json::{json, Value};

fn sha(byte: char) -> String {
    std::iter::repeat_n(byte, 64).collect()
}

fn payload_files_som() -> Value {
    json!([
        { "name": "globalresources_en.embb", "sha256": sha('b'), "size": 500 },
        { "name": "globalresources_en.bndlxml05", "sha256": sha('c'), "size": 10 },
        { "name": "font_latin.embb", "sha256": sha('d'), "size": 400 },
        { "name": "font_latin.bndlxml05", "sha256": sha('e'), "size": 9 }
    ])
}

fn payload_files_sow() -> Value {
    json!([
        { "name": "string.strdb", "sha256": sha('b'), "size": 800 },
        { "name": "font_latin.embb", "sha256": sha('c'), "size": 400 },
        { "name": "font_latin.bndl", "sha256": sha('d'), "size": 84 },
        { "name": "fonts_latin.gfx", "sha256": sha('e'), "size": 400 }
    ])
}

fn som_mod() -> Value {
    json!({
        "schema_version": 1,
        "game_id": "shadow-of-mordor-goty",
        "id": "greek-el",
        "name_el": "Ελληνικά (Κείμενο)",
        "version": "0.1.0",
        "released_at": "2026-12-29",
        "summary_el": "Πλήρης ελληνική μετάφραση κειμένων. Η αγγλική φωνή παραμένει.",
        "payload": {
            "url": "https://ellinify.example/downloads/shadow-of-mordor-greek-0.1.0.zip",
            "sha256": sha('a'),
            "size": 1000,
            "files": payload_files_som()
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
                        {
                            "payload_file": "globalresources_en.embb",
                            "dest": "el_overlay/globalbundles/globalresources_en.embb"
                        },
                        {
                            "payload_file": "font_latin.embb",
                            "dest": "el_overlay/interface/bundles/gfx/font_latin.embb"
                        }
                    ],
                    "compat_archive_mode": {
                        "kind": "som-archive",
                        "required_payload_files": [
                            "globalresources_en.embb",
                            "globalresources_en.bndlxml05",
                            "font_latin.embb",
                            "font_latin.bndlxml05"
                        ]
                    }
                }
            ]
        },
        "backup": { "dir": "_ellinify_backup", "legacy_dirs": ["_greek_mod_backup"] },
        "notes_el": ["Σημείωση."],
        "changelog_el": [
            { "version": "0.1.0", "date": "2026-12-29", "items_el": ["Αρχική κυκλοφορία"] }
        ],
        "credits_ref": "catalog/credits/shadow-of-mordor-goty.md",
        "license": "Fan-made localization (see credits)"
    })
}

fn sow_mod() -> Value {
    json!({
        "schema_version": 1,
        "game_id": "shadow-of-war",
        "id": "greek-el",
        "name_el": "Ελληνικά (Κείμενο)",
        "version": "0.1.0",
        "released_at": "2026-12-29",
        "summary_el": "Πλήρης ελληνική μετάφραση κειμένων. Η αγγλική φωνή παραμένει.",
        "payload": {
            "url": "https://ellinify.example/downloads/shadow-of-war-greek-0.1.0.zip",
            "sha256": sha('f'),
            "size": 2000,
            "files": payload_files_sow()
        },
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
                        {
                            "payload_file": "string.strdb",
                            "dest": "el_overlay/database/string/enus/string.strdb"
                        },
                        {
                            "payload_file": "font_latin.embb",
                            "dest": "el_overlay/interface/bundles/gfx/font_latin.embb"
                        },
                        {
                            "payload_file": "font_latin.bndl",
                            "dest": "el_overlay/interface/bundles/gfx/font_latin.bndl"
                        },
                        {
                            "payload_file": "fonts_latin.gfx",
                            "dest": "el_overlay/interface/fonts/fonts_latin.gfx"
                        }
                    ]
                }
            ]
        },
        "backup": { "dir": "_ellinify_backup", "legacy_dirs": ["_greek_mod_backup"] },
        "notes_el": ["Σημείωση."],
        "changelog_el": [
            { "version": "0.1.0", "date": "2026-12-29", "items_el": ["Αρχική κυκλοφορία"] }
        ],
        "credits_ref": "catalog/credits/shadow-of-war.md",
        "license": "Fan-made localization (see credits)"
    })
}

fn game(id: &str, title: &str, mod_value: Value) -> Value {
    json!({
        "schema_version": 1,
        "id": id,
        "title": title,
        "title_el": title,
        "summary_el": "Ελληνική μετάφραση κειμένων.",
        "stores": [
            { "store": "steam", "app_id": "241930", "steam_dir_hints": ["ShadowOfMordor"] }
        ],
        "platforms": ["windows", "linux"],
        "validation": {
            "strong_markers": ["x64/default.archcfg", "x64/ShadowOfMordor.exe"],
            "loose_globs": ["*.arch05"]
        },
        "mods": [mod_value]
    })
}

fn valid_catalog() -> Value {
    json!({
        "schema_version": 1,
        "generated_at": "2026-12-29T00:00:00Z",
        "app_min_version": "0.1.0",
        "site_url": "https://ellinify.example",
        "games": [
            game(
                "shadow-of-mordor-goty",
                "Middle-earth™: Shadow of Mordor™",
                som_mod()
            )
        ]
    })
}

fn remote(value: &Value) -> CoreResult<Catalog> {
    Catalog::from_json_str_remote(&value.to_string())
}

fn local(value: &Value) -> CoreResult<Catalog> {
    Catalog::from_json_str(&value.to_string(), CatalogOrigin::LocalFile)
}

fn expect_error(result: CoreResult<Catalog>, code: &str) -> String {
    match result {
        Ok(_) => panic!("expected error {code}, but catalog parsed successfully"),
        Err(error) => {
            assert_eq!(error.code(), code);
            error.detail().to_string()
        }
    }
}

#[test]
fn valid_remote_catalog_parses_with_typed_models() {
    let value = valid_catalog();
    let catalog = remote(&value).expect("valid built catalog");
    assert_eq!(catalog.schema_version, 1);
    assert_eq!(catalog.site_url, "https://ellinify.example");
    assert_eq!(catalog.games.len(), 1);

    let game = catalog.game("shadow-of-mordor-goty").expect("game lookup");
    assert_eq!(game.mods.len(), 1);
    assert_eq!(game.mods[0].id, "greek-el");
    assert_eq!(game.mods[0].payload.files.len(), 4);
    assert_eq!(
        game.mods[0].recipe.config_line.strategy,
        ellinify_core::types::ArchCfgStrategy::AppendEnd
    );
    assert!(catalog.game("missing").is_none());

    let built = catalog.clone().into_built();
    let expected: BuiltCatalog = serde_json::from_value(value).expect("typed fixture parses");
    assert_eq!(built, expected);
    assert_eq!(catalog.as_ref(), &expected);
}

#[test]
fn local_origin_allows_file_urls_while_remote_rejects_them() {
    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["payload"]["url"] = json!("file:///tmp/fixture.zip");

    let detail = expect_error(remote(&value), "CATALOG_INVALID");
    assert!(detail.contains("file://"), "detail: {detail}");

    let parsed = local(&value).expect("local catalog may use file:// payload URLs");
    assert_eq!(
        parsed.games[0].mods[0].payload.url,
        "file:///tmp/fixture.zip"
    );

    let bytes = serde_json::to_vec(&value).expect("encode");
    let from_bytes = Catalog::from_bytes(&bytes, CatalogOrigin::LocalFile).expect("bytes");
    assert_eq!(from_bytes, parsed);
}

#[test]
fn catalog_loads_from_file_and_reports_io_and_utf8_errors() {
    let dir = tempfile::tempdir().expect("tempdir");
    let path = dir.path().join("catalog.json");
    std::fs::write(&path, serde_json::to_vec_pretty(&valid_catalog()).unwrap()).unwrap();
    let catalog = Catalog::from_file(&path).expect("valid local catalog file");
    assert_eq!(catalog.games.len(), 1);

    let missing = Catalog::from_file(dir.path().join("missing.json")).unwrap_err();
    assert_eq!(missing.code(), "IO_ERROR");

    let bad_utf8 = Catalog::from_bytes(&[0xff, 0xfe, 0x00], CatalogOrigin::LocalFile).unwrap_err();
    assert_eq!(bad_utf8.code(), "CATALOG_INVALID");

    let invalid_path = dir.path().join("invalid.json");
    std::fs::write(&invalid_path, b"{not json").unwrap();
    let invalid = Catalog::from_file(&invalid_path).unwrap_err();
    assert_eq!(invalid.code(), "CATALOG_INVALID");
}

#[test]
fn malformed_json_and_root_schema_errors_are_reported() {
    assert_eq!(
        Catalog::from_json_str_remote("{not json")
            .unwrap_err()
            .code(),
        "CATALOG_INVALID"
    );
    assert_eq!(
        Catalog::from_json_str_remote("[]").unwrap_err().code(),
        "CATALOG_INVALID"
    );

    let mut value = valid_catalog();
    value.as_object_mut().unwrap().remove("schema_version");
    expect_error(remote(&value), "CATALOG_INVALID");

    let mut value = valid_catalog();
    value["schema_version"] = json!("1");
    expect_error(remote(&value), "CATALOG_INVALID");

    let mut value = valid_catalog();
    value["schema_version"] = json!(2);
    expect_error(remote(&value), "CATALOG_UNSUPPORTED_VERSION");

    let mut value = valid_catalog();
    value["schema_version"] = json!(0);
    expect_error(remote(&value), "CATALOG_UNSUPPORTED_VERSION");

    let mut value = valid_catalog();
    value["unexpected_field"] = json!(true);
    expect_error(remote(&value), "CATALOG_INVALID");

    let mut value = valid_catalog();
    value["games"][0]["schema_version"] = json!(2);
    expect_error(remote(&value), "CATALOG_INVALID");

    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["schema_version"] = json!(2);
    expect_error(remote(&value), "CATALOG_INVALID");
}

#[test]
fn app_min_version_must_be_semver_and_not_newer_than_app() {
    for accepted in [
        "0.1.0",
        "0.1.1",
        "0.1.2",
        "0.1.3",
        "0.1.4",
        "0.1.7",
        "0.0.9",
        "0.0.1-alpha.1",
    ] {
        let mut value = valid_catalog();
        value["app_min_version"] = json!(accepted);
        remote(&value).unwrap_or_else(|error| panic!("{accepted} should be accepted: {error}"));
    }
    for rejected in ["0.1.8", "0.2.0", "1.0.0"] {
        let mut value = valid_catalog();
        value["app_min_version"] = json!(rejected);
        expect_error(remote(&value), "CATALOG_UNSUPPORTED_VERSION");
    }
    let mut value = valid_catalog();
    value["app_min_version"] = json!("not-semver");
    expect_error(remote(&value), "CATALOG_INVALID");
}

#[test]
fn duplicate_game_and_mod_ids_and_mod_ownership_are_rejected() {
    let mut value = valid_catalog();
    let duplicate = value["games"][0].clone();
    value["games"].as_array_mut().unwrap().push(duplicate);
    let detail = expect_error(remote(&value), "CATALOG_INVALID");
    assert!(detail.contains("duplicate game id"), "detail: {detail}");

    let mut value = valid_catalog();
    let duplicate_mod = value["games"][0]["mods"][0].clone();
    value["games"][0]["mods"]
        .as_array_mut()
        .unwrap()
        .push(duplicate_mod);
    let detail = expect_error(remote(&value), "CATALOG_INVALID");
    assert!(detail.contains("duplicate mod id"), "detail: {detail}");

    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["game_id"] = json!("shadow-of-war");
    let detail = expect_error(remote(&value), "CATALOG_INVALID");
    assert!(detail.contains("game_id"), "detail: {detail}");

    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["id"] = json!("Greek_El");
    expect_error(remote(&value), "CATALOG_INVALID");

    let mut value = valid_catalog();
    value["games"][0]["id"] = json!("Shadow-Of-Mordor");
    expect_error(remote(&value), "CATALOG_INVALID");

    // A second distinct game with a valid mod still parses.
    let mut value = valid_catalog();
    value["games"].as_array_mut().unwrap().push(game(
        "shadow-of-war",
        "Middle-earth™: Shadow of War™",
        sow_mod(),
    ));
    let catalog = remote(&value).expect("two valid games");
    assert_eq!(catalog.games.len(), 2);
    assert_eq!(
        catalog.game("shadow-of-war").unwrap().mods[0]
            .recipe
            .config_line
            .strategy,
        ellinify_core::types::ArchCfgStrategy::InsertAfterHotChunk
    );
}

#[test]
fn payload_hashes_sizes_files_and_urls_are_validated() {
    let mutations: Vec<fn(&mut Value)> = vec![
        |v| v["games"][0]["mods"][0]["payload"]["sha256"] = json!("short"),
        |v| v["games"][0]["mods"][0]["payload"]["sha256"] = json!("A".repeat(64)),
        |v| v["games"][0]["mods"][0]["payload"]["size"] = json!(0),
        |v| v["games"][0]["mods"][0]["payload"]["files"] = json!([]),
        |v| {
            v["games"][0]["mods"][0]["payload"]["files"][1]["name"] =
                json!("globalresources_en.embb")
        },
        |v| v["games"][0]["mods"][0]["payload"]["files"][0]["name"] = json!("../escape.embb"),
        |v| v["games"][0]["mods"][0]["payload"]["files"][0]["sha256"] = json!("xyz"),
        |v| v["games"][0]["mods"][0]["payload"]["files"][0]["size"] = json!(0),
        |v| v["games"][0]["mods"][0]["payload"]["url"] = json!("ftp://example.com/payload.zip"),
        |v| v["games"][0]["mods"][0]["payload"]["url"] = json!("not-a-url"),
        |v| v["games"][0]["mods"][0]["payload"]["url"] = json!("file:///tmp/payload.zip"),
        |v| {
            v["games"][0]["mods"][0]["recipe"]["styles"][0]["files"][0]["payload_file"] =
                json!("missing.embb")
        },
        |v| {
            v["games"][0]["mods"][0]["recipe"]["styles"][0]["compat_archive_mode"]
                ["required_payload_files"] = json!(["globalresources_en.embb", "missing.bndlxml05"])
        },
        |v| {
            v["games"][0]["mods"][0]["recipe"]["styles"][0]["compat_archive_mode"]
                ["required_payload_files"] = json!([])
        },
    ];
    for (index, mutate) in mutations.iter().enumerate() {
        let mut value = valid_catalog();
        mutate(&mut value);
        let detail = expect_error(remote(&value), "CATALOG_INVALID");
        assert!(
            !detail.is_empty(),
            "mutation {index} must explain the error"
        );
    }

    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["payload"]["url"] =
        json!("http://127.0.0.1:8787/downloads/payload.zip");
    remote(&value).expect("http payload URL is allowed");
}

#[test]
fn recipe_paths_config_line_and_backup_are_validated() {
    let bad_dests = [
        "../escape.embb",
        "/abs/path.embb",
        "el_overlay\\bad.embb",
        "el_overlay//bad.embb",
        "",
        "el_overlay/../bad.embb",
        "./el_overlay/bad.embb",
        "el_overlay/bad/",
        "el_overlay/bad name.embb",
    ];
    for dest in bad_dests {
        let mut value = valid_catalog();
        value["games"][0]["mods"][0]["recipe"]["styles"][0]["files"][0]["dest"] = json!(dest);
        expect_error(remote(&value), "CATALOG_INVALID");
    }

    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["recipe"]["styles"][0]["files"][1]["dest"] =
        json!("el_overlay/globalbundles/globalresources_en.embb");
    expect_error(remote(&value), "CATALOG_INVALID");

    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["recipe"]["styles"][0]["files"][0]["payload_file"] =
        json!("dir/file.embb");
    expect_error(remote(&value), "CATALOG_INVALID");

    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["recipe"]["styles"][0]["files"] = json!([]);
    expect_error(remote(&value), "CATALOG_INVALID");

    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["recipe"]["styles"][0]["files"][0]["dest"] =
        json!("x64/other.bin");
    // Still a safe relative path; ensure config/recipe mismatch checks do not falsely depend on prefixes.
    remote(&value).expect("safe relative destination paths are accepted");

    let bad_config_paths = [
        "../default.archcfg",
        "x64/other.archcfg",
        "x64\\default.archcfg",
    ];
    for path in bad_config_paths {
        let mut value = valid_catalog();
        value["games"][0]["mods"][0]["recipe"]["config_line"]["path"] = json!(path);
        expect_error(remote(&value), "CATALOG_INVALID");
    }

    let lines = [
        ("", false),
        ("..\\evil", false),
        ("..\\el_overlay\r\n", false),
        ("el_overlay", false),
        ("  ..\\el_overlay  ", true),
        ("../el_overlay", true),
    ];
    for (line, accepted) in lines {
        let mut value = valid_catalog();
        value["games"][0]["mods"][0]["recipe"]["config_line"]["line"] = json!(line);
        if accepted {
            remote(&value).expect("overlay line is accepted");
        } else {
            expect_error(remote(&value), "CATALOG_INVALID");
        }
    }

    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["recipe"]["config_line"]["require_crlf"] = json!(false);
    expect_error(remote(&value), "CATALOG_INVALID");

    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["recipe"]["config_line"]["strategy"] = json!("unknown");
    expect_error(remote(&value), "CATALOG_INVALID");

    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["recipe"]["kind"] = json!("patch");
    expect_error(remote(&value), "CATALOG_INVALID");

    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["backup"]["dir"] = json!("dir/escape");
    expect_error(remote(&value), "CATALOG_INVALID");

    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["backup"]["legacy_dirs"] = json!(["a", "a"]);
    expect_error(remote(&value), "CATALOG_INVALID");
}

#[test]
fn game_fields_platforms_validation_markers_and_metadata_are_validated() {
    let mutations: Vec<fn(&mut Value)> = vec![
        |v| v["games"][0]["platforms"] = json!([]),
        |v| v["games"][0]["platforms"] = json!(["windows", "windows"]),
        |v| v["games"][0]["platforms"] = json!(["macos"]),
        |v| v["games"][0]["validation"]["strong_markers"] = json!([]),
        |v| v["games"][0]["validation"]["strong_markers"] = json!(["../escape"]),
        |v| v["games"][0]["validation"]["strong_markers"] = json!(["a", "a"]),
        |v| v["games"][0]["validation"]["loose_globs"] = json!(["x\\y"]),
        |v| v["games"][0]["validation"]["loose_globs"] = json!([""]),
        |v| v["games"][0]["validation"]["loose_globs"] = json!(["a", "a"]),
        |v| v["games"][0]["title"] = json!(""),
        |v| v["games"][0]["summary_el"] = json!("   "),
        |v| v["games"][0]["stores"] = json!([]),
        |v| v["games"][0]["stores"][0]["app_id"] = json!("24a930"),
        |v| v["games"][0]["stores"][0]["steam_dir_hints"] = json!(["x", "x"]),
        |v| v["games"][0]["stores"][0]["steam_dir_hints"] = json!([""]),
        |v| v["site_url"] = json!("not a url"),
        |v| v["site_url"] = json!("ftp://ellinify.example"),
        |v| v["generated_at"] = json!("yesterday"),
        |v| v["games"][0]["mods"][0]["notes_el"] = json!([""]),
        |v| v["games"][0]["mods"][0]["changelog_el"][0]["items_el"] = json!([]),
        |v| v["games"][0]["mods"][0]["changelog_el"][0]["items_el"] = json!([""]),
        |v| v["games"][0]["mods"][0]["credits_ref"] = json!("../credits.md"),
        |v| v["games"][0]["mods"][0]["license"] = json!(""),
        |v| v["games"][0]["mods"][0]["version"] = json!("1.0"),
        |v| v["games"][0]["mods"][0]["released_at"] = json!("29-12-2026"),
    ];
    for (index, mutate) in mutations.iter().enumerate() {
        let mut value = valid_catalog();
        mutate(&mut value);
        let detail = expect_error(remote(&value), "CATALOG_INVALID");
        assert!(
            !detail.is_empty(),
            "mutation {index} must explain the error"
        );
    }
}

#[test]
fn recipe_styles_are_validated() {
    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["recipe"]["styles"] = json!([]);
    expect_error(remote(&value), "CATALOG_INVALID");

    let mut value = valid_catalog();
    let duplicate = value["games"][0]["mods"][0]["recipe"]["styles"][0].clone();
    value["games"][0]["mods"][0]["recipe"]["styles"]
        .as_array_mut()
        .unwrap()
        .push(duplicate);
    let detail = expect_error(remote(&value), "CATALOG_INVALID");
    assert!(detail.contains("duplicate style id"), "detail: {detail}");

    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["recipe"]["styles"][0]["id"] = json!("Full_Style");
    expect_error(remote(&value), "CATALOG_INVALID");

    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["recipe"]["styles"][0]["name_el"] = json!("   ");
    expect_error(remote(&value), "CATALOG_INVALID");

    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["recipe"]["styles"][0]["description_el"] = json!("");
    expect_error(remote(&value), "CATALOG_INVALID");

    let mut value = valid_catalog();
    value["games"][0]["mods"][0]["recipe"]["styles"][0]["files"] = json!([]);
    expect_error(remote(&value), "CATALOG_INVALID");

    let mut value = valid_catalog();
    let duplicate_file = value["games"][0]["mods"][0]["recipe"]["styles"][0]["files"][0].clone();
    value["games"][0]["mods"][0]["recipe"]["styles"][0]["files"]
        .as_array_mut()
        .unwrap()
        .push(duplicate_file);
    let detail = expect_error(remote(&value), "CATALOG_INVALID");
    assert!(detail.contains("duplicate destination"), "detail: {detail}");

    // Two styles may share destinations (full vs subtitles string bundle slot).
    let mut value = valid_catalog();
    let mut subtitle_style = value["games"][0]["mods"][0]["recipe"]["styles"][0].clone();
    subtitle_style["id"] = json!("subtitles");
    value["games"][0]["mods"][0]["recipe"]["styles"]
        .as_array_mut()
        .unwrap()
        .push(subtitle_style);
    remote(&value).expect("two styles with shared destinations are valid");
}

#[test]
fn source_helpers_parse_and_validate_source_documents() {
    let source_game = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../catalog/games/shadow-of-mordor-goty.json"),
    )
    .expect("repo source game readable");
    let parsed =
        ellinify_core::catalog::parse_source_game(&source_game).expect("valid source game");
    assert_eq!(parsed.id, "shadow-of-mordor-goty");

    let mut value: Value = serde_json::from_str(&source_game).unwrap();
    value["mods"] = json!(["greek-el", "greek-el"]);
    let error = ellinify_core::catalog::parse_source_game(&value.to_string()).unwrap_err();
    assert_eq!(error.code(), "CATALOG_INVALID");

    let mut value: Value = serde_json::from_str(&source_game).unwrap();
    value["extra"] = json!(true);
    let error = ellinify_core::catalog::parse_source_game(&value.to_string()).unwrap_err();
    assert_eq!(error.code(), "CATALOG_INVALID");

    let source_mod = std::fs::read_to_string(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../catalog/mods/shadow-of-mordor-goty/greek-el.json"),
    )
    .expect("repo source mod readable");
    let parsed_mod =
        ellinify_core::catalog::parse_source_mod(&source_mod).expect("valid source mod");
    assert_eq!(parsed_mod.id, "greek-el");
    assert_eq!(parsed_mod.payload.id, "shadow-of-mordor-greek");

    let mut value: Value = serde_json::from_str(&source_mod).unwrap();
    value["recipe"]["styles"][0]["files"][0]["dest"] = json!("../escape.embb");
    let error = ellinify_core::catalog::parse_source_mod(&value.to_string()).unwrap_err();
    assert_eq!(error.code(), "CATALOG_INVALID");

    let mut value: Value = serde_json::from_str(&source_mod).unwrap();
    value["payload"]["archive"] = json!("shadow-of-mordor-greek.tar.gz");
    let error = ellinify_core::catalog::parse_source_mod(&value.to_string()).unwrap_err();
    assert_eq!(error.code(), "CATALOG_INVALID");

    let error = ellinify_core::catalog::parse_source_mod("{bad").unwrap_err();
    assert_eq!(error.code(), "CATALOG_INVALID");
}

#[test]
fn internal_error_code_is_not_confused_with_catalog_errors() {
    let error = CoreError::catalog_invalid("unit check");
    assert_eq!(error.code(), "CATALOG_INVALID");
}
