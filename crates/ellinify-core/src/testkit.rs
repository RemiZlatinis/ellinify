use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use chrono::{DateTime, NaiveDate, Utc};
use semver::Version;
use sha2::{Digest, Sha256};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, DateTime as ZipDateTime, ZipWriter};

use crate::config::{ARCHCFG_REL, BACKUP_DIR, LEGACY_BACKUP_DIR, LEGACY_TOOLS, OVERLAY_LINE};
use crate::types::{
    ArchCfgStrategy, BackupConfig, BuiltCatalog, BuiltGame, BuiltMod, ChangelogEntry,
    CompatArchiveKind, CompatArchiveMode, ConfigLine, GameStore, GameValidation, PayloadFile,
    PayloadIndex, PayloadIndexEntry, PayloadSpec, Platform, Recipe, RecipeFile, RecipeKind,
    RecipeStyle, SourceGame, SourceMod, SourcePayloadRef, StoreKind,
};

pub const SOM_GAME_ID: &str = "shadow-of-mordor-goty";
pub const SOW_GAME_ID: &str = "shadow-of-war";
pub const MOD_ID: &str = "greek-el";
pub const SOM_PAYLOAD_ID: &str = "shadow-of-mordor-greek";
pub const SOW_PAYLOAD_ID: &str = "shadow-of-war-greek";
pub const FIXTURE_TIMESTAMP: &str = "2026-12-29T00:00:00Z";

pub const SOM_OVERLAY_FILES: &[(&str, &str)] = &[
    (
        "globalresources_en.embb",
        "el_overlay/globalbundles/globalresources_en.embb",
    ),
    (
        "font_latin.embb",
        "el_overlay/interface/bundles/gfx/font_latin.embb",
    ),
];

pub const SOM_SUBTITLES_OVERLAY_FILES: &[(&str, &str)] = &[
    (
        "globalresources_en.subtitles.embb",
        "el_overlay/globalbundles/globalresources_en.embb",
    ),
    (
        "font_latin.embb",
        "el_overlay/interface/bundles/gfx/font_latin.embb",
    ),
];

pub const SOW_OVERLAY_FILES: &[(&str, &str)] = &[
    (
        "string.strdb",
        "el_overlay/database/string/enus/string.strdb",
    ),
    (
        "font_latin.embb",
        "el_overlay/interface/bundles/gfx/font_latin.embb",
    ),
    (
        "font_latin.bndl",
        "el_overlay/interface/bundles/gfx/font_latin.bndl",
    ),
    (
        "fonts_latin.gfx",
        "el_overlay/interface/fonts/fonts_latin.gfx",
    ),
];

pub const SOW_SUBTITLES_OVERLAY_FILES: &[(&str, &str)] = &[
    (
        "string.subtitles.strdb",
        "el_overlay/database/string/enus/string.strdb",
    ),
    (
        "font_latin.embb",
        "el_overlay/interface/bundles/gfx/font_latin.embb",
    ),
    (
        "font_latin.bndl",
        "el_overlay/interface/bundles/gfx/font_latin.bndl",
    ),
    (
        "fonts_latin.gfx",
        "el_overlay/interface/fonts/fonts_latin.gfx",
    ),
];

fn fixture_timestamp() -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(FIXTURE_TIMESTAMP)
        .map(|value| value.with_timezone(&Utc))
        .expect("fixed fixture timestamp is valid")
}

fn fixture_date() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 12, 29).expect("fixed fixture date is valid")
}

fn ensure_dir(path: &Path) {
    fs::create_dir_all(path).expect("create fixture directory");
}

fn write_fixture_file(path: &Path, bytes: &[u8]) {
    if let Some(parent) = path.parent() {
        ensure_dir(parent);
    }
    fs::write(path, bytes).expect("write fixture file");
}

pub fn sha256_hex(data: &[u8]) -> String {
    hex::encode(Sha256::digest(data))
}

pub fn som_stock_archcfg() -> Vec<u8> {
    concat!(
        "..\\global.arch05\r\n",
        "..\\ui_assets.arch05\r\n",
        "..\\ui_assets_patch.arch05\r\n",
        "..\\hotchunk.arch05\r\n",
        "..\\hotchunk_Patch.arch05\r\n",
        "..\\patch_1.arch05\r\n",
        "..\\Game\r\n",
    )
    .as_bytes()
    .to_vec()
}

pub fn sow_stock_archcfg() -> Vec<u8> {
    concat!(
        "..\\Game\r\n",
        "\r\n",
        "; needed to support DLC content\r\n",
        "Game\r\n",
        "\r\n",
        "; file search order is from the bottom up\r\n",
        "..\\UI_Assets.Arch06\r\n",
        "..\\Global.Arch06\r\n",
        "..\\HotChunk.Arch06\r\n",
        "; DLC archives. '../' needed for steam, flat needed for UWP\r\n",
        "..\\HighMip.Arch06\r\n",
        "HighMip.Arch06\r\n",
        "..\\uhdmip.Arch06\r\n",
        "uhdmip.Arch06\r\n",
        "\r\n",
        "\r\n",
    )
    .as_bytes()
    .to_vec()
}

fn insert_crlf_line_after(stock: &[u8], anchor: &[u8], line: &str) -> Vec<u8> {
    let mut output = Vec::with_capacity(stock.len() + line.len() + 2);
    let mut inserted = false;
    for chunk in stock.split_inclusive(|byte| *byte == b'\n') {
        output.extend_from_slice(chunk);
        if !inserted {
            let without_lf = chunk.strip_suffix(b"\n").unwrap_or(chunk);
            let without_cr = without_lf.strip_suffix(b"\r").unwrap_or(without_lf);
            if without_cr.trim_ascii().eq_ignore_ascii_case(anchor) {
                output.extend_from_slice(line.as_bytes());
                output.extend_from_slice(b"\r\n");
                inserted = true;
            }
        }
    }
    if !inserted {
        output.extend_from_slice(line.as_bytes());
        output.extend_from_slice(b"\r\n");
    }
    output
}

pub fn som_installed_archcfg() -> Vec<u8> {
    let mut bytes = som_stock_archcfg();
    bytes.extend_from_slice(OVERLAY_LINE.as_bytes());
    bytes.extend_from_slice(b"\r\n");
    bytes
}

pub fn sow_installed_archcfg() -> Vec<u8> {
    insert_crlf_line_after(&sow_stock_archcfg(), b"..\\HotChunk.Arch06", OVERLAY_LINE)
}

fn lf_only_config(stock: &[u8]) -> Vec<u8> {
    stock
        .iter()
        .copied()
        .filter(|byte| *byte != b'\r')
        .collect()
}

pub fn som_lf_archcfg() -> Vec<u8> {
    lf_only_config(&som_stock_archcfg())
}

pub fn sow_lf_archcfg() -> Vec<u8> {
    lf_only_config(&sow_stock_archcfg())
}

pub fn som_other_mod_archcfg() -> Vec<u8> {
    let mut bytes = som_stock_archcfg();
    bytes.extend_from_slice(b"..\\th\r\n");
    bytes
}

pub fn sow_other_mod_archcfg() -> Vec<u8> {
    insert_crlf_line_after(&sow_stock_archcfg(), b"..\\HotChunk.Arch06", "..\\th")
}

pub fn write_archcfg(game_dir: &Path, bytes: &[u8]) -> PathBuf {
    let path = game_dir.join(ARCHCFG_REL);
    write_fixture_file(&path, bytes);
    path
}

pub fn write_som_stock_config(game_dir: &Path) -> PathBuf {
    write_archcfg(game_dir, &som_stock_archcfg())
}

pub fn write_som_installed_config(game_dir: &Path) -> PathBuf {
    write_archcfg(game_dir, &som_installed_archcfg())
}

pub fn write_sow_stock_config(game_dir: &Path) -> PathBuf {
    write_archcfg(game_dir, &sow_stock_archcfg())
}

pub fn write_sow_installed_config(game_dir: &Path) -> PathBuf {
    write_archcfg(game_dir, &sow_installed_archcfg())
}

pub fn write_som_lf_config(game_dir: &Path) -> PathBuf {
    write_archcfg(game_dir, &som_lf_archcfg())
}

pub fn write_sow_lf_config(game_dir: &Path) -> PathBuf {
    write_archcfg(game_dir, &sow_lf_archcfg())
}

pub fn write_som_other_mod_config(game_dir: &Path) -> PathBuf {
    write_archcfg(game_dir, &som_other_mod_archcfg())
}

pub fn write_sow_other_mod_config(game_dir: &Path) -> PathBuf {
    write_archcfg(game_dir, &sow_other_mod_archcfg())
}

pub fn make_som_game(root: impl AsRef<Path>) -> PathBuf {
    let root = root.as_ref().to_path_buf();
    ensure_dir(&root);
    write_som_stock_config(&root);
    write_fixture_file(
        &root.join("x64/ShadowOfMordor.exe"),
        b"ELLINIFY-FIXTURE-SOM-EXE\n",
    );
    write_fixture_file(
        &root.join("ShadowOfMordor.exe"),
        b"ELLINIFY-FIXTURE-SOM-LAUNCHER\n",
    );
    write_fixture_file(&root.join("global.arch05"), b"ELLINIFY-FIXTURE-ARCH05\n");
    write_fixture_file(
        &root.join("ui_assets.arch05"),
        b"ELLINIFY-FIXTURE-ARCH05-UI\n",
    );
    root
}

fn write_ltar_fixture(root: &Path, file_name: &str, entries: &[(&str, &[u8])]) {
    let entries: Vec<(String, Vec<u8>)> = entries
        .iter()
        .map(|(path, bytes)| ((*path).to_string(), bytes.to_vec()))
        .collect();
    let archive =
        crate::ltar05::build_archive_bytes(&entries).expect("fixture LTAR archive is valid");
    write_fixture_file(&root.join(file_name), &archive);
}

fn write_som_archive_files(root: &Path) {
    write_ltar_fixture(
        root,
        "global.arch05",
        &[("globalbundles\\base_assets.embb", b"STOCK-BASE-ASSETS\n")],
    );
    write_ltar_fixture(
        root,
        "ui_assets_patch.arch05",
        &[("interface\\ui\\patch.gfx", b"STOCK-UI-PATCH\n")],
    );
    write_ltar_fixture(
        root,
        "hotchunk.arch05",
        &[("globalbundles\\hotchunk.embb", b"STOCK-HOTCHUNK\n")],
    );
    write_ltar_fixture(
        root,
        "hotchunk_Patch.arch05",
        &[
            (
                "globalbundles\\globalresources_en.embb",
                b"STOCK-GLOBAL-STRINGS\n",
            ),
            (
                "globalbundles\\globalresources_en.bndlxml05",
                b"STOCK-GLOBAL-MANIFEST\n",
            ),
            ("globalbundles\\other.embb", b"STOCK-OTHER-GLOBAL\n"),
        ],
    );
    write_ltar_fixture(
        root,
        "patch_1.arch05",
        &[("globalbundles\\patch_1.embb", b"STOCK-PATCH-1\n")],
    );
    write_ltar_fixture(
        root,
        "ui_assets.arch05",
        &[
            (
                "interface\\bundles\\gfx\\font_latin.embb",
                b"STOCK-LATIN-FONT\n",
            ),
            (
                "interface\\bundles\\gfx\\font_latin.bndlxml05",
                b"STOCK-LATIN-FONT-MANIFEST\n",
            ),
            ("interface\\ui\\mainmenu.gfx", b"STOCK-MAIN-MENU\n"),
        ],
    );
}

pub fn make_som_archive_game(root: impl AsRef<Path>) -> PathBuf {
    let root = make_som_game(root);
    write_som_archive_files(&root);
    for (path, bytes) in [
        (
            "game/globalbundles/globalresources_en.embb",
            b"STOCK-LOOSE-GLOBAL\n".as_slice(),
        ),
        (
            "game/globalbundles/globalresources_en.bndlxml05",
            b"STOCK-LOOSE-GLOBAL-MANIFEST\n".as_slice(),
        ),
        (
            "game/interface/bundles/gfx/font_latin.embb",
            b"STOCK-LOOSE-FONT\n".as_slice(),
        ),
        (
            "game/interface/bundles/gfx/font_latin.bndlxml05",
            b"STOCK-LOOSE-FONT-MANIFEST\n".as_slice(),
        ),
    ] {
        write_fixture_file(&root.join(path), bytes);
    }
    root
}

pub fn make_sow_game(root: impl AsRef<Path>) -> PathBuf {
    let root = root.as_ref().to_path_buf();
    ensure_dir(&root);
    write_sow_stock_config(&root);
    write_fixture_file(
        &root.join("x64/ShadowOfWar.exe"),
        b"ELLINIFY-FIXTURE-SOW-EXE\n",
    );
    write_fixture_file(
        &root.join("ShadowOfWar.exe"),
        b"ELLINIFY-FIXTURE-SOW-LAUNCHER\n",
    );
    for name in [
        "Game.arch06",
        "Global.Arch06",
        "UI_Assets.Arch06",
        "HotChunk.Arch06",
        "HighMip.Arch06",
        "uhdmip.Arch06",
    ] {
        write_fixture_file(&root.join(name), b"ELLINIFY-FIXTURE-ARCH06\n");
    }
    root
}

pub fn fixture_payload_files_som() -> Vec<(String, Vec<u8>)> {
    vec![
        (
            "globalresources_en.embb".to_string(),
            b"ELLINIFY-FIXTURE-SOM-globalresources_en.embb\n".to_vec(),
        ),
        (
            "globalresources_en.bndlxml05".to_string(),
            b"ELLINIFY-FIXTURE-SOM-globalresources_en.bndlxml05\n".to_vec(),
        ),
        (
            "font_latin.embb".to_string(),
            b"ELLINIFY-FIXTURE-SOM-font_latin.embb\n".to_vec(),
        ),
        (
            "font_latin.bndlxml05".to_string(),
            b"ELLINIFY-FIXTURE-SOM-font_latin.bndlxml05\n".to_vec(),
        ),
        (
            "globalresources_en.subtitles.bndlxml05".to_string(),
            b"ELLINIFY-FIXTURE-SOM-globalresources_en.subtitles.bndlxml05\n".to_vec(),
        ),
        (
            "globalresources_en.subtitles.embb".to_string(),
            b"ELLINIFY-FIXTURE-SOM-globalresources_en.subtitles.embb\n".to_vec(),
        ),
    ]
}

pub fn fixture_payload_files_sow() -> Vec<(String, Vec<u8>)> {
    vec![
        (
            "string.strdb".to_string(),
            b"ELLINIFY-FIXTURE-SOW-string.strdb\n".to_vec(),
        ),
        (
            "font_latin.embb".to_string(),
            b"ELLINIFY-FIXTURE-SOW-font_latin.embb\n".to_vec(),
        ),
        (
            "font_latin.bndl".to_string(),
            b"ELLINIFY-FIXTURE-SOW-font_latin.bndl\n".to_vec(),
        ),
        (
            "fonts_latin.gfx".to_string(),
            b"ELLINIFY-FIXTURE-SOW-fonts_latin.gfx\n".to_vec(),
        ),
        (
            "string.subtitles.strdb".to_string(),
            b"ELLINIFY-FIXTURE-SOW-string.subtitles.strdb\n".to_vec(),
        ),
    ]
}

pub fn fixture_payload_files_for(game_id: &str) -> Vec<(String, Vec<u8>)> {
    if game_id == SOW_GAME_ID {
        fixture_payload_files_sow()
    } else {
        fixture_payload_files_som()
    }
}

pub fn write_fixture_payload_dir(dir: impl AsRef<Path>, files: &[(String, Vec<u8>)]) -> PathBuf {
    let dir = dir.as_ref().to_path_buf();
    ensure_dir(&dir);
    for (name, bytes) in files {
        write_fixture_file(&dir.join(name), bytes);
    }
    dir
}

pub fn write_payload_zip(path: impl AsRef<Path>, files: &[(String, Vec<u8>)]) -> PathBuf {
    let path = path.as_ref().to_path_buf();
    if let Some(parent) = path.parent() {
        ensure_dir(parent);
    }
    let file = fs::File::create(&path).expect("create fixture zip");
    let mut writer = ZipWriter::new(file);
    let timestamp = ZipDateTime::from_date_and_time(2026, 12, 29, 0, 0, 0)
        .expect("fixed zip timestamp is valid");
    let options = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Stored)
        .last_modified_time(timestamp);
    let mut sorted: Vec<&(String, Vec<u8>)> = files.iter().collect();
    sorted.sort_by(|left, right| left.0.cmp(&right.0));
    for (name, bytes) in sorted {
        writer
            .start_file(name.as_str(), options)
            .expect("start fixture zip entry");
        writer.write_all(bytes).expect("write fixture zip entry");
    }
    writer.finish().expect("finish fixture zip");
    path
}

pub fn payload_files_from(files: &[(String, Vec<u8>)]) -> Vec<PayloadFile> {
    files
        .iter()
        .map(|(name, bytes)| PayloadFile {
            name: name.clone(),
            sha256: sha256_hex(bytes),
            size: bytes.len() as u64,
        })
        .collect()
}

pub fn build_payload_spec(
    url: impl Into<String>,
    zip_path: &Path,
    files: &[(String, Vec<u8>)],
) -> PayloadSpec {
    let zip_bytes = fs::read(zip_path).expect("read fixture zip");
    PayloadSpec {
        url: url.into(),
        sha256: sha256_hex(&zip_bytes),
        size: zip_bytes.len() as u64,
        files: payload_files_from(files),
    }
}

pub fn payload_index_entry(
    id: impl Into<String>,
    archive: impl Into<String>,
    zip_path: &Path,
    files: &[(String, Vec<u8>)],
) -> PayloadIndexEntry {
    let spec = build_payload_spec("", zip_path, files);
    PayloadIndexEntry {
        id: id.into(),
        archive: archive.into(),
        sha256: spec.sha256,
        size: spec.size,
        files: spec.files,
    }
}

pub fn payload_index(entries: Vec<PayloadIndexEntry>) -> PayloadIndex {
    PayloadIndex {
        schema_version: 1,
        payloads: entries,
    }
}

fn overlay_files_from(pairs: &[(&str, &str)]) -> Vec<RecipeFile> {
    pairs
        .iter()
        .map(|(payload_file, dest)| RecipeFile {
            payload_file: (*payload_file).to_string(),
            dest: (*dest).to_string(),
        })
        .collect()
}

pub fn som_source_game() -> SourceGame {
    SourceGame {
        schema_version: 1,
        id: SOM_GAME_ID.to_string(),
        title: "Middle-earth™: Shadow of Mordor™".to_string(),
        title_el: "Middle-earth: Shadow of Mordor".to_string(),
        summary_el: "Ελληνική μετάφραση κειμένων για το Shadow of Mordor (Steam).".to_string(),
        stores: vec![GameStore {
            store: StoreKind::Steam,
            app_id: Some("241930".to_string()),
            steam_dir_hints: vec!["ShadowOfMordor".to_string(), "Shadow of Mordor".to_string()],
        }],
        platforms: vec![Platform::Windows, Platform::Linux],
        validation: GameValidation {
            strong_markers: vec![
                "x64/default.archcfg".to_string(),
                "x64/ShadowOfMordor.exe".to_string(),
                "ShadowOfMordor.exe".to_string(),
            ],
            loose_globs: vec!["*.arch05".to_string()],
        },
        mods: vec![MOD_ID.to_string()],
    }
}

pub fn sow_source_game() -> SourceGame {
    SourceGame {
        schema_version: 1,
        id: SOW_GAME_ID.to_string(),
        title: "Middle-earth™: Shadow of War™".to_string(),
        title_el: "Middle-earth: Shadow of War".to_string(),
        summary_el: "Ελληνική μετάφραση κειμένων για το Shadow of War (Steam).".to_string(),
        stores: vec![GameStore {
            store: StoreKind::Steam,
            app_id: Some("356190".to_string()),
            steam_dir_hints: vec!["ShadowOfWar".to_string(), "Shadow of War".to_string()],
        }],
        platforms: vec![Platform::Windows, Platform::Linux],
        validation: GameValidation {
            strong_markers: vec![
                "x64/default.archcfg".to_string(),
                "x64/ShadowOfWar.exe".to_string(),
                "ShadowOfWar.exe".to_string(),
            ],
            loose_globs: vec!["*.arch06".to_string(), "x64/*.arch06".to_string()],
        },
        mods: vec![MOD_ID.to_string()],
    }
}

pub fn som_source_mod() -> SourceMod {
    SourceMod {
        schema_version: 1,
        game_id: SOM_GAME_ID.to_string(),
        id: MOD_ID.to_string(),
        name_el: "Ελληνικά (Κείμενο)".to_string(),
        version: Version::new(0, 1, 0),
        released_at: fixture_date(),
        summary_el: "Πλήρης ελληνική μετάφραση κειμένων. Η αγγλική φωνή παραμένει.".to_string(),
        payload: SourcePayloadRef {
            id: SOM_PAYLOAD_ID.to_string(),
            archive: "shadow-of-mordor-greek-0.1.0.zip".to_string(),
            url: None,
        },
        recipe: Recipe {
            kind: RecipeKind::Overlay,
            config_line: ConfigLine {
                path: ARCHCFG_REL.to_string(),
                line: OVERLAY_LINE.to_string(),
                strategy: ArchCfgStrategy::AppendEnd,
                require_crlf: true,
            },
            styles: vec![
                RecipeStyle {
                    id: "full".to_string(),
                    name_el: "Πλήρη ελληνικά".to_string(),
                    description_el: "Όλα τα κείμενα στα ελληνικά.".to_string(),
                    files: overlay_files_from(SOM_OVERLAY_FILES),
                    compat_archive_mode: Some(CompatArchiveMode {
                        kind: CompatArchiveKind::SomArchive,
                        required_payload_files: [
                            "globalresources_en.embb",
                            "globalresources_en.bndlxml05",
                            "font_latin.embb",
                            "font_latin.bndlxml05",
                        ]
                        .into_iter()
                        .map(str::to_string)
                        .collect(),
                    }),
                },
                RecipeStyle {
                    id: "subtitles".to_string(),
                    name_el: "Μόνο υπότιτλοι & διάλογοι".to_string(),
                    description_el: "Μόνο οι διάλογοι στα ελληνικά.".to_string(),
                    files: overlay_files_from(SOM_SUBTITLES_OVERLAY_FILES),
                    compat_archive_mode: Some(CompatArchiveMode {
                        kind: CompatArchiveKind::SomArchive,
                        required_payload_files: [
                            "globalresources_en.subtitles.embb",
                            "globalresources_en.subtitles.bndlxml05",
                            "font_latin.embb",
                            "font_latin.bndlxml05",
                        ]
                        .into_iter()
                        .map(str::to_string)
                        .collect(),
                    }),
                },
            ],
        },
        backup: BackupConfig {
            dir: BACKUP_DIR.to_string(),
            legacy_dirs: vec![LEGACY_BACKUP_DIR.to_string()],
        },
        notes_el: vec![
            "Στο Steam: Ιδιότητες → Γλώσσα → English.".to_string(),
            "Τα αγγλικά voice μένουν αγγλικά.".to_string(),
        ],
        changelog_el: vec![ChangelogEntry {
            version: Version::new(0, 1, 0),
            date: fixture_date(),
            items_el: vec!["Αρχική κυκλοφορία".to_string()],
        }],
        credits_ref: "catalog/credits/shadow-of-mordor-goty.md".to_string(),
        license: "Fan-made localization (see credits)".to_string(),
    }
}

pub fn sow_source_mod() -> SourceMod {
    SourceMod {
        schema_version: 1,
        game_id: SOW_GAME_ID.to_string(),
        id: MOD_ID.to_string(),
        name_el: "Ελληνικά (Κείμενο)".to_string(),
        version: Version::new(0, 1, 0),
        released_at: fixture_date(),
        summary_el: "Πλήρης ελληνική μετάφραση κειμένων. Η αγγλική φωνή παραμένει.".to_string(),
        payload: SourcePayloadRef {
            id: SOW_PAYLOAD_ID.to_string(),
            archive: "shadow-of-war-greek-0.1.0.zip".to_string(),
            url: None,
        },
        recipe: Recipe {
            kind: RecipeKind::Overlay,
            config_line: ConfigLine {
                path: ARCHCFG_REL.to_string(),
                line: OVERLAY_LINE.to_string(),
                strategy: ArchCfgStrategy::InsertAfterHotChunk,
                require_crlf: true,
            },
            styles: vec![
                RecipeStyle {
                    id: "full".to_string(),
                    name_el: "Πλήρη ελληνικά".to_string(),
                    description_el: "Όλα τα κείμενα στα ελληνικά.".to_string(),
                    files: overlay_files_from(SOW_OVERLAY_FILES),
                    compat_archive_mode: None,
                },
                RecipeStyle {
                    id: "subtitles".to_string(),
                    name_el: "Μόνο υπότιτλοι & διάλογοι".to_string(),
                    description_el: "Μόνο οι διάλογοι στα ελληνικά.".to_string(),
                    files: overlay_files_from(SOW_SUBTITLES_OVERLAY_FILES),
                    compat_archive_mode: None,
                },
            ],
        },
        backup: BackupConfig {
            dir: BACKUP_DIR.to_string(),
            legacy_dirs: vec![LEGACY_BACKUP_DIR.to_string()],
        },
        notes_el: vec![
            "Στο Steam: Ιδιότητες → Γλώσσα → English.".to_string(),
            "Τα αγγλικά voice μένουν αγγλικά.".to_string(),
        ],
        changelog_el: vec![ChangelogEntry {
            version: Version::new(0, 1, 0),
            date: fixture_date(),
            items_el: vec!["Αρχική κυκλοφορία".to_string()],
        }],
        credits_ref: "catalog/credits/shadow-of-war.md".to_string(),
        license: "Fan-made localization (see credits)".to_string(),
    }
}

pub fn built_mod_from_source(source: &SourceMod, payload: PayloadSpec) -> BuiltMod {
    BuiltMod {
        schema_version: source.schema_version,
        game_id: source.game_id.clone(),
        id: source.id.clone(),
        name_el: source.name_el.clone(),
        version: source.version.clone(),
        released_at: source.released_at,
        summary_el: source.summary_el.clone(),
        payload,
        recipe: source.recipe.clone(),
        backup: source.backup.clone(),
        notes_el: source.notes_el.clone(),
        changelog_el: source.changelog_el.clone(),
        credits_ref: source.credits_ref.clone(),
        license: source.license.clone(),
    }
}

pub fn built_game_from_source(game: &SourceGame, mods: Vec<BuiltMod>) -> BuiltGame {
    BuiltGame {
        schema_version: game.schema_version,
        id: game.id.clone(),
        title: game.title.clone(),
        title_el: game.title_el.clone(),
        summary_el: game.summary_el.clone(),
        stores: game.stores.clone(),
        platforms: game.platforms.clone(),
        validation: game.validation.clone(),
        mods,
    }
}

pub fn som_built_mod_with_zip(url: impl Into<String>, zip_path: &Path) -> BuiltMod {
    let files = fixture_payload_files_som();
    let spec = build_payload_spec(url, zip_path, &files);
    built_mod_from_source(&som_source_mod(), spec)
}

pub fn sow_built_mod_with_zip(url: impl Into<String>, zip_path: &Path) -> BuiltMod {
    let files = fixture_payload_files_sow();
    let spec = build_payload_spec(url, zip_path, &files);
    built_mod_from_source(&sow_source_mod(), spec)
}

pub fn som_built_game_with_zip(url: impl Into<String>, zip_path: &Path) -> BuiltGame {
    let built_mod = som_built_mod_with_zip(url, zip_path);
    built_game_from_source(&som_source_game(), vec![built_mod])
}

pub fn sow_built_game_with_zip(url: impl Into<String>, zip_path: &Path) -> BuiltGame {
    let built_mod = sow_built_mod_with_zip(url, zip_path);
    built_game_from_source(&sow_source_game(), vec![built_mod])
}

pub fn built_catalog(site_url: impl Into<String>, games: Vec<BuiltGame>) -> BuiltCatalog {
    BuiltCatalog {
        schema_version: 1,
        generated_at: fixture_timestamp(),
        app_min_version: Version::new(0, 1, 0),
        site_url: site_url.into(),
        games,
    }
}

fn write_legacy_manifest(backup_dir: &Path, manifest: &serde_json::Value) {
    let text = format!(
        "{}\n",
        serde_json::to_string_pretty(manifest).expect("serialize legacy fixture manifest")
    );
    write_fixture_file(&backup_dir.join("manifest.json"), text.as_bytes());
}

fn make_legacy_installed(
    root: &Path,
    game_id: &str,
    stock: &[u8],
    installed: &[u8],
    overlay_files: &[(&str, &str)],
    payloads_for_manifest: &[&str],
    after_hotchunk: bool,
) -> PathBuf {
    let files = fixture_payload_files_for(game_id);
    let mut created = Vec::new();
    for (payload_name, dest) in overlay_files {
        let (_, bytes) = files
            .iter()
            .find(|(name, _)| name == payload_name)
            .expect("fixture payload exists");
        write_fixture_file(&root.join(dest), bytes);
        created.push(serde_json::json!({
            "path": dest,
            "sha256": sha256_hex(bytes),
            "size": bytes.len(),
            "payload": payload_name,
        }));
    }

    let mut payload_map = serde_json::Map::new();
    for payload_name in payloads_for_manifest {
        let (_, bytes) = files
            .iter()
            .find(|(name, _)| name == payload_name)
            .expect("fixture payload exists");
        payload_map.insert(
            (*payload_name).to_string(),
            serde_json::json!({
                "sha256": sha256_hex(bytes),
                "size": bytes.len(),
            }),
        );
    }

    let backup_dir = root.join(LEGACY_BACKUP_DIR);
    write_fixture_file(&backup_dir.join("files").join(ARCHCFG_REL), stock);

    let tool = if game_id == SOW_GAME_ID {
        LEGACY_TOOLS[1]
    } else {
        LEGACY_TOOLS[0]
    };
    let mut archcfg = serde_json::json!({
        "path": ARCHCFG_REL,
        "line": OVERLAY_LINE,
        "original_sha256": sha256_hex(stock),
        "original_size": stock.len(),
        "installed_sha256": sha256_hex(installed),
        "installed_size": installed.len(),
        "line_added": true,
    });
    if after_hotchunk {
        archcfg["after_hotchunk"] = serde_json::json!(true);
    }
    let mut manifest = serde_json::json!({
        "manifest_version": 1,
        "tool": tool,
        "package_version": "0.1.0",
        "mode": "overlay",
        "style": "full",
        "status": "installed",
        "created_at": FIXTURE_TIMESTAMP,
        "updated_at": FIXTURE_TIMESTAMP,
        "game_dir": root.to_string_lossy(),
        "archcfg": archcfg,
        "backed_up": [{
            "path": ARCHCFG_REL,
            "backup": format!("files/{ARCHCFG_REL}"),
            "sha256": sha256_hex(stock),
            "size": stock.len(),
        }],
        "payloads": serde_json::Value::Object(payload_map),
        "created": created,
    });
    if after_hotchunk {
        let font_rel = "el_overlay/interface/bundles/gfx/font_latin.embb";
        manifest["font_overlay_rels"] = serde_json::json!([font_rel]);
        let mut overlay_map = serde_json::Map::new();
        for (payload_name, dest) in overlay_files {
            overlay_map.insert(
                (*dest).to_string(),
                serde_json::Value::String((*payload_name).to_string()),
            );
        }
        manifest["overlay_files"] = serde_json::Value::Object(overlay_map);
    }
    write_legacy_manifest(&backup_dir, &manifest);
    root.to_path_buf()
}

pub fn make_som_legacy_installed(root: impl AsRef<Path>) -> PathBuf {
    let root = make_som_game(root);
    let stock = som_stock_archcfg();
    let installed = som_installed_archcfg();
    write_fixture_file(&root.join(ARCHCFG_REL), &installed);
    make_legacy_installed(
        &root,
        SOM_GAME_ID,
        &stock,
        &installed,
        SOM_OVERLAY_FILES,
        &["globalresources_en.embb", "font_latin.embb"],
        false,
    )
}

pub fn make_sow_legacy_installed(root: impl AsRef<Path>) -> PathBuf {
    let root = make_sow_game(root);
    let stock = sow_stock_archcfg();
    let installed = sow_installed_archcfg();
    write_fixture_file(&root.join(ARCHCFG_REL), &installed);
    make_legacy_installed(
        &root,
        SOW_GAME_ID,
        &stock,
        &installed,
        SOW_OVERLAY_FILES,
        &[
            "string.strdb",
            "font_latin.embb",
            "font_latin.bndl",
            "fonts_latin.gfx",
        ],
        true,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_crlf(bytes: &[u8]) {
        assert!(bytes.ends_with(b"\r\n"));
        for line in bytes.split_inclusive(|byte| *byte == b'\n') {
            assert!(line.ends_with(b"\r\n"));
        }
    }

    fn assert_lf_only(bytes: &[u8]) {
        assert!(bytes.ends_with(b"\n"));
        assert!(!bytes.contains(&b'\r'));
        for line in bytes.split_inclusive(|byte| *byte == b'\n') {
            assert!(line.ends_with(b"\n"));
        }
    }

    #[test]
    fn config_fixtures_cover_crlf_lf_only_and_other_mod_lines() {
        for bytes in [som_stock_archcfg(), sow_stock_archcfg()] {
            assert_crlf(&bytes);
        }
        for bytes in [som_lf_archcfg(), sow_lf_archcfg()] {
            assert_lf_only(&bytes);
        }
        assert_crlf(&som_other_mod_archcfg());
        assert_crlf(&sow_other_mod_archcfg());
        assert!(som_other_mod_archcfg().ends_with(b"..\\th\r\n"));
        assert!(sow_other_mod_archcfg()
            .windows(b"..\\HotChunk.Arch06\r\n..\\th\r\n".len())
            .any(|window| window == b"..\\HotChunk.Arch06\r\n..\\th\r\n"));
    }

    #[test]
    fn som_archive_fixture_has_valid_repeatable_archives_and_loose_assets() {
        let first = tempfile::tempdir().expect("create first fixture temp dir");
        let second = tempfile::tempdir().expect("create second fixture temp dir");
        let first_root = make_som_archive_game(first.path().join("game"));
        let second_root = make_som_archive_game(second.path().join("game"));
        let archive_names = [
            "global.arch05",
            "ui_assets_patch.arch05",
            "hotchunk.arch05",
            "hotchunk_Patch.arch05",
            "patch_1.arch05",
            "ui_assets.arch05",
        ];

        for name in archive_names {
            let first_bytes = fs::read(first_root.join(name)).expect("read first fake archive");
            let second_bytes = fs::read(second_root.join(name)).expect("read second fake archive");
            assert_eq!(first_bytes, second_bytes);
            let archive = crate::ltar05::read_archive_bytes(&first_bytes, true)
                .expect("parse fake LTAR archive");
            assert_eq!(archive.version, crate::ltar05::SUPPORTED_VERSION);
            assert!(!archive.files.is_empty());
        }

        for (archive_name, target_name) in [
            (
                "hotchunk_Patch.arch05",
                "globalbundles\\globalresources_en.embb",
            ),
            (
                "hotchunk_Patch.arch05",
                "globalbundles\\globalresources_en.bndlxml05",
            ),
            (
                "ui_assets.arch05",
                "interface\\bundles\\gfx\\font_latin.embb",
            ),
            (
                "ui_assets.arch05",
                "interface\\bundles\\gfx\\font_latin.bndlxml05",
            ),
        ] {
            let archive = crate::ltar05::read_archive_file(first_root.join(archive_name), true)
                .expect("read target archive");
            assert!(archive
                .files
                .iter()
                .any(|entry| entry.path() == target_name));
        }

        for path in [
            "game/globalbundles/globalresources_en.embb",
            "game/globalbundles/globalresources_en.bndlxml05",
            "game/interface/bundles/gfx/font_latin.embb",
            "game/interface/bundles/gfx/font_latin.bndlxml05",
        ] {
            assert!(first_root.join(path).is_file());
        }
        assert_crlf(&fs::read(first_root.join(ARCHCFG_REL)).expect("read stock archcfg"));
    }

    #[test]
    fn legacy_fixture_backup_and_created_file_hashes_match() {
        let temp = tempfile::tempdir().expect("create fixture temp dir");
        for (root, stock, installed) in [
            (
                make_som_legacy_installed(temp.path().join("som")),
                som_stock_archcfg(),
                som_installed_archcfg(),
            ),
            (
                make_sow_legacy_installed(temp.path().join("sow")),
                sow_stock_archcfg(),
                sow_installed_archcfg(),
            ),
        ] {
            let manifest_path = root.join(LEGACY_BACKUP_DIR).join("manifest.json");
            let manifest: serde_json::Value =
                serde_json::from_slice(&fs::read(manifest_path).expect("read legacy manifest"))
                    .expect("parse legacy manifest");
            let backup = fs::read(root.join(LEGACY_BACKUP_DIR).join("files").join(ARCHCFG_REL))
                .expect("read legacy config backup");
            assert_eq!(backup, stock);
            assert_eq!(manifest["archcfg"]["original_sha256"], sha256_hex(&stock));
            assert_eq!(
                manifest["archcfg"]["installed_sha256"],
                sha256_hex(&installed)
            );
            assert_eq!(manifest["backed_up"][0]["sha256"], sha256_hex(&stock));
            assert_eq!(
                fs::read(root.join(ARCHCFG_REL)).expect("read installed archcfg"),
                installed
            );

            for file in manifest["created"].as_array().expect("created array") {
                let path = file["path"].as_str().expect("created path");
                let bytes = fs::read(root.join(path)).expect("read created overlay file");
                assert_eq!(file["sha256"], sha256_hex(&bytes));
                assert_eq!(file["size"], bytes.len() as u64);
            }
        }
    }
}
