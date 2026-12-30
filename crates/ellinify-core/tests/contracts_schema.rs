use serde_json::Value;

const SOURCE_SCHEMA: &str = include_str!("../../../catalog/schema/source.schema.json");
const CATALOG_SCHEMA: &str = include_str!("../../../catalog/schema/catalog.schema.json");
const PAYLOADS_SCHEMA: &str = include_str!("../../../catalog/schema/payloads.schema.json");

fn parse_schema(text: &str) -> Value {
    serde_json::from_str(text).expect("schema is valid json")
}

fn assert_strict_objects(value: &Value, path: &str) {
    match value {
        Value::Object(object) => {
            if object.get("type").and_then(Value::as_str) == Some("object") {
                let has_properties = object.contains_key("properties");
                match object.get("additionalProperties") {
                    Some(Value::Bool(false)) => {}
                    Some(Value::Object(_)) if !has_properties => {}
                    _ => panic!("{path}: object schema must set additionalProperties: false"),
                }
            }
            for (key, child) in object {
                assert_strict_objects(child, &format!("{path}.{key}"));
            }
        }
        Value::Array(items) => {
            for (index, child) in items.iter().enumerate() {
                assert_strict_objects(child, &format!("{path}[{index}]"));
            }
        }
        _ => {}
    }
}

fn pattern_of<'a>(schema: &'a Value, name: &str) -> &'a str {
    schema["$defs"][name]["pattern"]
        .as_str()
        .unwrap_or_else(|| panic!("missing pattern in $defs.{name}"))
}

fn enum_of(schema: &Value, defs_path: &[&str]) -> Vec<String> {
    let mut current = &schema["$defs"];
    for key in defs_path {
        current = &current[key];
    }
    current["enum"]
        .as_array()
        .unwrap_or_else(|| panic!("missing enum at {defs_path:?}"))
        .iter()
        .map(|value| value.as_str().expect("enum is string").to_string())
        .collect()
}

#[test]
fn schemas_are_draft_2020_12_and_strict() {
    for (name, text) in [
        ("source", SOURCE_SCHEMA),
        ("catalog", CATALOG_SCHEMA),
        ("payloads", PAYLOADS_SCHEMA),
    ] {
        let schema = parse_schema(text);
        assert_eq!(
            schema["$schema"], "https://json-schema.org/draft/2020-12/schema",
            "{name} must use JSON Schema 2020-12"
        );
        assert!(schema["$id"]
            .as_str()
            .unwrap()
            .starts_with("https://ellinify.remiservices.uk/schema/"));
        assert!(schema.get("$defs").is_some(), "{name} must define $defs");
        assert_strict_objects(&schema, name);
    }
}

#[test]
fn source_schema_covers_game_and_mod_contracts() {
    let schema = parse_schema(SOURCE_SCHEMA);

    let game_props = schema["$defs"]["game"]["properties"].as_object().unwrap();
    for field in [
        "schema_version",
        "id",
        "title",
        "title_el",
        "summary_el",
        "stores",
        "platforms",
        "validation",
        "mods",
    ] {
        assert!(game_props.contains_key(field), "game missing {field}");
    }
    assert_eq!(
        schema["$defs"]["game"]["properties"]["mods"]["items"]["$ref"],
        "#/$defs/id"
    );

    let mod_props = schema["$defs"]["mod"]["properties"].as_object().unwrap();
    for field in [
        "schema_version",
        "game_id",
        "id",
        "name_el",
        "version",
        "released_at",
        "summary_el",
        "payload",
        "recipe",
        "backup",
        "notes_el",
        "changelog_el",
        "credits_ref",
        "license",
    ] {
        assert!(mod_props.contains_key(field), "mod missing {field}");
    }
    assert_eq!(
        schema["$defs"]["mod"]["properties"]["payload"]["$ref"],
        "#/$defs/payloadRef"
    );
    assert_eq!(schema["$defs"]["payloadRef"]["required"][0], "id");
    assert_eq!(schema["$defs"]["payloadRef"]["required"][1], "archive");
    assert!(schema["$defs"]["payloadRef"]["properties"]
        .as_object()
        .unwrap()
        .contains_key("url"));
    assert!(!schema["$defs"]["payloadRef"]["required"]
        .as_array()
        .unwrap()
        .iter()
        .any(|value| value == "url"));

    assert_eq!(enum_of(&schema, &["platform"]), vec!["windows", "linux"]);
    assert_eq!(enum_of(&schema, &["storeKind"]), vec!["steam", "gog"]);
    assert_eq!(
        schema["$defs"]["configLine"]["properties"]["strategy"]["enum"],
        serde_json::json!(["append_end", "insert_after_hotchunk"])
    );
    assert_eq!(
        schema["$defs"]["recipe"]["properties"]["kind"]["enum"],
        serde_json::json!(["overlay", "archive"])
    );
    assert_eq!(
        schema["$defs"]["recipe"]["required"],
        serde_json::json!(["kind", "config_line", "styles"])
    );
    let recipe_style = &schema["$defs"]["recipeStyle"];
    for field in ["id", "name_el", "description_el", "files"] {
        assert!(recipe_style["properties"]
            .as_object()
            .unwrap()
            .contains_key(field));
    }
    assert_eq!(
        recipe_style["properties"]["files"]["items"]["$ref"],
        "#/$defs/recipeFile"
    );
    assert!(recipe_style["properties"]
        .as_object()
        .unwrap()
        .contains_key("compat_archive_mode"));
    assert!(schema["$defs"]["recipe"]["properties"]
        .as_object()
        .unwrap()
        .contains_key("styles"));

    assert_eq!(pattern_of(&schema, "sha256"), "^[0-9a-f]{64}$");
    assert_eq!(pattern_of(&schema, "id"), "^[a-z0-9]+(-[a-z0-9]+)*$");
    assert!(pattern_of(&schema, "semver").starts_with("^(0|[1-9][0-9]*)\\."));
    assert!(schema["$defs"]["date"]["format"] == "date");
    let safe_path = pattern_of(&schema, "safeRelativePath");
    assert!(safe_path.starts_with("^(?!/)"), "rejects absolute paths");
    assert!(safe_path.contains(r"\\"), "rejects backslashes");
    assert!(
        !safe_path.contains(".."),
        "safe path pattern forbids dot segments"
    );
}

#[test]
fn built_catalog_schema_replaces_source_payload_with_resolved_payload() {
    let schema = parse_schema(CATALOG_SCHEMA);
    let root_props = schema["properties"].as_object().unwrap();
    for field in [
        "schema_version",
        "generated_at",
        "app_min_version",
        "site_url",
        "games",
    ] {
        assert!(root_props.contains_key(field), "catalog missing {field}");
    }
    assert_eq!(root_props["schema_version"]["const"], 1);

    let built_mod = &schema["$defs"]["builtMod"];
    assert_eq!(
        built_mod["properties"]["payload"]["$ref"],
        "#/$defs/payloadSpec"
    );
    let payload = &schema["$defs"]["payloadSpec"];
    for field in ["url", "sha256", "size", "files"] {
        assert!(payload["properties"]
            .as_object()
            .unwrap()
            .contains_key(field));
    }
    assert!(!payload["properties"]
        .as_object()
        .unwrap()
        .contains_key("id"));
    assert!(!payload["properties"]
        .as_object()
        .unwrap()
        .contains_key("archive"));
    for field in [
        "schema_version",
        "game_id",
        "id",
        "name_el",
        "version",
        "released_at",
        "summary_el",
        "payload",
        "recipe",
        "backup",
        "notes_el",
        "changelog_el",
        "credits_ref",
        "license",
    ] {
        assert!(built_mod["properties"]
            .as_object()
            .unwrap()
            .contains_key(field));
    }
    let built_game = &schema["$defs"]["builtGame"];
    assert_eq!(
        built_game["properties"]["mods"]["items"]["$ref"],
        "#/$defs/builtMod"
    );
    assert_eq!(
        schema["$defs"]["payloadFile"]["required"],
        serde_json::json!(["name", "sha256", "size"])
    );

    let manifest = &schema["$defs"]["backup_manifest"];
    for field in [
        "manifest_version",
        "tool",
        "app_version",
        "game_id",
        "mod_id",
        "mod_version",
        "recipe_kind",
        "status",
        "created_at",
        "updated_at",
        "game_dir",
        "archcfg",
        "style",
        "backed_up",
        "payloads",
        "created",
        "archives",
        "loose",
    ] {
        assert!(manifest["properties"]
            .as_object()
            .unwrap()
            .contains_key(field));
    }
    assert_eq!(
        manifest["properties"]["status"]["enum"],
        serde_json::json!(["installing", "installed"])
    );
    assert!(!manifest["required"]
        .as_array()
        .unwrap()
        .iter()
        .any(|value| value == "style"));
    let settings = &schema["$defs"]["settings"];
    for field in ["schema_version", "manual_game_dirs", "catalog_url_override"] {
        assert!(settings["properties"]
            .as_object()
            .unwrap()
            .contains_key(field));
    }
}

#[test]
fn payloads_schema_covers_payload_index_contract() {
    let schema = parse_schema(PAYLOADS_SCHEMA);
    let entry = &schema["$defs"]["payloadIndexEntry"];
    for field in ["id", "archive", "sha256", "size", "files"] {
        assert!(entry["properties"].as_object().unwrap().contains_key(field));
    }
    assert_eq!(
        entry["properties"]["archive"]["$ref"],
        "#/$defs/archiveName"
    );
    assert_eq!(
        entry["properties"]["files"]["items"]["$ref"],
        "#/$defs/payloadFile"
    );
    let archive_pattern = pattern_of(&schema, "archiveName");
    assert!(archive_pattern.ends_with("\\.zip$"));
    assert!(archive_pattern.starts_with("^[A-Za-z0-9]"));
    assert_eq!(
        pattern_of(&schema, "fileName"),
        "^[A-Za-z0-9_+-][A-Za-z0-9._+-]*$"
    );
}
