use std::path::PathBuf;

use ellinify_core::detect::{
    parse_appmanifest_installdir, parse_library_folders_vdf, parse_vdf, VdfValue,
};

#[test]
fn parses_linux_libraryfolders_with_nested_braces() {
    let input = r#"
        "libraryfolders"
        {
            "TimeNextStatsReport" "1700000000"
            "0"
            {
                "path" "/home/user/.local/share/Steam"
                "label" ""
                "apps"
                {
                    "241930" "123456789"
                    "356190" "987654321"
                }
            }
            "1"
            {
                "path" "/mnt/games/SteamLibrary"
                "label" "games"
                "apps"
                {
                    "356190" "123456"
                }
            }
        }
    "#;
    let paths = parse_library_folders_vdf(input).unwrap();
    assert_eq!(
        paths,
        vec![
            PathBuf::from("/home/user/.local/share/Steam"),
            PathBuf::from("/mnt/games/SteamLibrary"),
        ]
    );
}

#[test]
fn parses_legacy_numeric_libraryfolders_entries() {
    let input = r#"
        "LibraryFolders"
        {
            "TimeNextStatsReport" "1700000000"
            "ContentStatsID" "42"
            "1" "D:\\SteamLibrary"
            "2" "E:\\Games\\Steam"
            "3" "/opt/steam"
        }
    "#;
    let paths = parse_library_folders_vdf(input).unwrap();
    assert_eq!(
        paths,
        vec![
            PathBuf::from(r"D:\SteamLibrary"),
            PathBuf::from(r"E:\Games\Steam"),
            PathBuf::from("/opt/steam"),
        ]
    );
}

#[test]
fn parses_windows_escaped_paths_and_quotes() {
    let input = r#"
        "libraryfolders" {
            "0" { "path" "D:\\Steam Library\\Steam" }
            "1" { "path" "E:/Games/Steam" }
            "2" { "path" "F:\\Steam \"Quoted\"\\Steam" }
        }
    "#;
    let paths = parse_library_folders_vdf(input).unwrap();
    assert_eq!(
        paths,
        vec![
            PathBuf::from(r"D:\Steam Library\Steam"),
            PathBuf::from("E:/Games/Steam"),
            PathBuf::from(r#"F:\Steam "Quoted"\Steam"#),
        ]
    );
}

#[test]
fn parses_appmanifest_installdir() {
    let input = r#"
        "AppState"
        {
            "appid" "241930"
            "Universe" "1"
            "name" "Middle-earth: Shadow of Mordor"
            "installdir" "ShadowOfMordor"
            "InstalledDepots"
            {
                "241930"
                {
                    "manifest" "123"
                    "size" "456"
                }
            }
        }
    "#;
    assert_eq!(
        parse_appmanifest_installdir(input).unwrap(),
        Some("ShadowOfMordor".to_string())
    );
}

#[test]
fn parses_appmanifest_with_spaces_and_empty_or_missing_installdir() {
    let spaced = r#""AppState" { "installdir" "Shadow of War" }"#;
    assert_eq!(
        parse_appmanifest_installdir(spaced).unwrap(),
        Some("Shadow of War".to_string())
    );

    let empty = r#""AppState" { "installdir" "" }"#;
    assert_eq!(parse_appmanifest_installdir(empty).unwrap(), None);

    let no_key = r#""AppState" { "appid" "356190" }"#;
    assert_eq!(parse_appmanifest_installdir(no_key).unwrap(), None);

    let no_state = r#""SomethingElse" { "installdir" "ShadowOfMordor" }"#;
    assert_eq!(parse_appmanifest_installdir(no_state).unwrap(), None);
}

#[test]
fn parses_bare_tokens_comments_and_bom() {
    let input = "\u{feff}// comment\n\"libraryfolders\" {\n  \"1\" \"D:\\\\Steam\"\n}\n";
    let root = parse_vdf(input).unwrap();
    let folders = root.get_object("libraryfolders").unwrap();
    assert_eq!(
        folders.get("1"),
        Some(&VdfValue::String(r"D:\Steam".to_string()))
    );
}

#[test]
fn malformed_vdf_returns_error_instead_of_panicking() {
    assert!(parse_vdf("\"libraryfolders\" { \"0\" { \"path\" \"/x\" }").is_err());
    assert!(parse_vdf("\"key\" \"unterminated").is_err());
    assert!(parse_vdf("\"key\"").is_err());
    assert!(parse_vdf("}").is_err());
    assert_eq!(
        parse_library_folders_vdf("").unwrap(),
        Vec::<PathBuf>::new()
    );
    assert_eq!(
        parse_library_folders_vdf("\"other\" { \"path\" \"/x\" }").unwrap(),
        Vec::<PathBuf>::new()
    );
}

#[test]
fn vdf_keys_are_case_insensitive_but_values_preserve_case() {
    let input = r#""libraryfolders" { "0" { "PATH" "/Data/SteamLibrary" } }"#;
    assert_eq!(
        parse_library_folders_vdf(input).unwrap(),
        vec![PathBuf::from("/Data/SteamLibrary")]
    );
}
