use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use ellinify_core::archcfg::{archcfg_install_bytes, archcfg_state, strip_marker_lines};
use ellinify_core::archive::{check_archive, install_archive, restore_archive};
use ellinify_core::config::{ARCHCFG_REL, BACKUP_DIR, LEGACY_BACKUP_DIR};
use ellinify_core::legacy::{self, LegacyConfigAction};
use ellinify_core::ltar05::{
    self, decode_chunks, encode_stream, patch_archive_file, read_archive_bytes, read_tables_bytes,
    HEADER_SIZE,
};
use ellinify_core::testkit;
use ellinify_core::types::{ArchCfgStrategy, BuiltGame, BuiltMod, RestoreOutcome};
use flate2::write::ZlibEncoder;
use flate2::Compression;

fn build_archive(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let owned: Vec<(String, Vec<u8>)> = entries
        .iter()
        .map(|(path, data)| ((*path).to_string(), data.to_vec()))
        .collect();
    ltar05::build_archive_bytes(&owned).expect("build fixture archive")
}

fn compressed_chunk(expanded: &[u8], declared_size: usize) -> Vec<u8> {
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
    encoder.write_all(expanded).expect("compress fixture bytes");
    let compressed = encoder.finish().expect("finish fixture compression");
    assert!(compressed.len() < declared_size);

    let mut stream = Vec::new();
    stream.extend_from_slice(&(compressed.len() as i32).to_le_bytes());
    stream.extend_from_slice(&(declared_size as i32).to_le_bytes());
    stream.extend_from_slice(&compressed);
    let padding = (4 - (stream.len() % 4)) % 4;
    stream.extend(std::iter::repeat_n(0x58, padding));
    stream
}

struct ArchiveFixture {
    game_dir: PathBuf,
    game: BuiltGame,
    game_mod: BuiltMod,
    payload_dir: PathBuf,
    original_archive: Vec<u8>,
}

fn archive_fixture(root: &Path) -> ArchiveFixture {
    let game_dir = testkit::make_som_game(root.join("game"));
    let original_archive = build_archive(&[
        ("globalbundles/globalresources_en.embb", b"original strings"),
        (
            "globalbundles/globalresources_en.bndlxml05",
            b"original strings manifest",
        ),
        ("interface/bundles/gfx/font_latin.embb", b"original font"),
        (
            "interface/bundles/gfx/font_latin.bndlxml05",
            b"original font manifest",
        ),
        ("ui/untouched.bin", b"keep this entry"),
    ]);
    fs::write(game_dir.join("global.arch05"), &original_archive).expect("write fixture archive");
    fs::write(
        game_dir.join("ui_assets.arch05"),
        build_archive(&[("ui/other.bin", b"another archive")]),
    )
    .expect("write second fixture archive");

    let payload_files = testkit::fixture_payload_files_som();
    let payload_dir = testkit::write_fixture_payload_dir(root.join("payload"), &payload_files);
    let zip_path = testkit::write_payload_zip(root.join("payload.zip"), &payload_files);
    let game = testkit::som_built_game_with_zip("file:///payload.zip", &zip_path);
    let game_mod = game.mods[0].clone();

    ArchiveFixture {
        game_dir,
        game,
        game_mod,
        payload_dir,
        original_archive,
    }
}

fn write_legacy_manifest(game_dir: &Path, manifest: &serde_json::Value) {
    let backup_dir = game_dir.join(LEGACY_BACKUP_DIR);
    fs::create_dir_all(&backup_dir).expect("create legacy backup");
    fs::write(
        backup_dir.join("manifest.json"),
        serde_json::to_vec(manifest).expect("serialize legacy manifest"),
    )
    .expect("write legacy manifest");
}

#[test]
fn archcfg_keeps_crlf_bytes_when_stripping_final_markers() {
    for (strategy, original) in [
        (ArchCfgStrategy::AppendEnd, b"..\\Game\r\n".as_slice()),
        (
            ArchCfgStrategy::InsertAfterHotChunk,
            b"..\\Game\r\n..\\HotChunk.Arch06\r\n".as_slice(),
        ),
    ] {
        let installed = archcfg_install_bytes(original, strategy);
        assert_eq!(archcfg_install_bytes(&installed, strategy), installed);

        let mixed = archcfg_state(b"..\\Game\n..\\HotChunk.Arch06\r\n", strategy);
        assert!(!mixed.crlf_ok);
        assert_eq!(mixed.lf_only_lines, 1);
    }

    let current = b"..\\Game\r\n..\\el_overlay\r\n..\\UserEdit\r\n../EL_OVERLAY";
    let (stripped, removed) = strip_marker_lines(current);
    assert_eq!(removed, 2);
    assert_eq!(stripped, b"..\\Game\r\n..\\UserEdit\r\n");
}

#[test]
fn legacy_manifest_accepts_old_optional_fields_and_ignores_extensions() {
    let temp = tempfile::tempdir().expect("create temp directory");
    let game_dir = temp.path().join("game");
    let digest = "0".repeat(64);
    write_legacy_manifest(
        &game_dir,
        &serde_json::json!({
            "tool": "shadow-of-mordor-greek",
            "mode": "overlay",
            "legacy_note": "v0.1",
            "archcfg": {
                "path": ARCHCFG_REL,
                "original_sha256": digest.clone(),
                "line_added": true
            },
            "backed_up": [{
                "path": ARCHCFG_REL,
                "backup": format!("files/{ARCHCFG_REL}"),
                "sha256": digest.clone(),
                "source_version": 1
            }],
            "created": [{
                "path": "el_overlay/example.bin",
                "sha256": digest,
                "created_by_old_installer": true
            }]
        }),
    );

    let manifest = legacy::load_legacy_manifest(&game_dir)
        .expect("load legacy manifest")
        .expect("manifest exists");
    assert_eq!(manifest.manifest_version, None);
    assert_eq!(manifest.status, None);
    assert_eq!(manifest.style, None);
    assert_eq!(manifest.style_id(), "full");
    assert_eq!(manifest.payloads.len(), 0);
    assert!(manifest.archives.is_empty());
    assert!(manifest.loose.is_empty());
    assert_eq!(manifest.archcfg.as_ref().unwrap().line, None);
    assert_eq!(manifest.archcfg.as_ref().unwrap().original_size, None);
    assert_eq!(manifest.backed_up[0].size, None);
    assert_eq!(manifest.created[0].payload, None);
    assert_eq!(manifest.created[0].size, None);

    let info = legacy::detect_legacy(&game_dir)
        .expect("detect legacy install")
        .expect("legacy install exists");
    assert_eq!(info.style.as_deref(), Some("full"));
}

#[test]
fn legacy_manifest_rejects_future_versions_and_unsafe_backup_paths() {
    let temp = tempfile::tempdir().expect("create temp directory");
    let cases = [
        (
            "future-version",
            serde_json::json!({
                "manifest_version": 2,
                "tool": "shadow-of-mordor-greek",
                "mode": "overlay"
            }),
        ),
        (
            "unsafe-path",
            serde_json::json!({
                "tool": "shadow-of-mordor-greek",
                "mode": "overlay",
                "backed_up": [{
                    "path": ARCHCFG_REL,
                    "backup": "../outside",
                    "sha256": "0000000000000000000000000000000000000000000000000000000000000000"
                }]
            }),
        ),
    ];

    for (name, value) in cases {
        let game_dir = temp.path().join(name);
        write_legacy_manifest(&game_dir, &value);
        let error = legacy::load_legacy_manifest(&game_dir).unwrap_err();
        assert_eq!(error.code(), "BACKUP_DAMAGED", "{name}");
    }
}

#[test]
fn legacy_partial_restore_preserves_crlf_before_unterminated_marker() {
    let temp = tempfile::tempdir().expect("create temp directory");
    let game_dir = testkit::make_som_legacy_installed(temp.path().join("game"));
    let original = testkit::som_stock_archcfg();
    let mut edited = original.clone();
    edited.extend_from_slice(b"..\\UserEdit\r\n..\\el_overlay");
    fs::write(game_dir.join(ARCHCFG_REL), &edited).expect("write edited config");

    let report = legacy::restore_legacy_overlay(&game_dir).expect("restore legacy overlay");
    assert_eq!(report.outcome, RestoreOutcome::Partial);
    assert!(report.kept_backup);
    assert_eq!(
        report.config_action,
        LegacyConfigAction::StrippedMarker { removed: 1 }
    );

    let mut expected = original;
    expected.extend_from_slice(b"..\\UserEdit\r\n");
    assert_eq!(
        fs::read(game_dir.join(ARCHCFG_REL)).expect("read restored config"),
        expected
    );
    assert!(game_dir.join(LEGACY_BACKUP_DIR).is_dir());
}

#[test]
fn malformed_ltar_entry_offsets_cannot_overlap_metadata() {
    let good = build_archive(&[("a.bin", b"payload")]);
    let tables = read_tables_bytes(&good).expect("parse fixture tables");
    let mut malformed = good.clone();
    let offset_position = HEADER_SIZE + tables.paths.len() + 4;
    malformed[offset_position..offset_position + 8]
        .copy_from_slice(&(HEADER_SIZE as u64).to_le_bytes());

    let table_error = read_tables_bytes(&malformed).unwrap_err();
    assert!(table_error.to_string().contains("overlaps archive tables"));
    let archive_error = read_archive_bytes(&malformed, false).unwrap_err();
    assert!(archive_error
        .to_string()
        .contains("overlaps archive tables"));
}

#[test]
fn ltar_chunk_decoder_bounds_output_and_rejects_bad_padding_or_trailing_bytes() {
    let expanded = vec![b'a'; 256 * 1024];
    let bomb = compressed_chunk(&expanded, 512);
    let error = decode_chunks(&bomb, 512, false).unwrap_err();
    assert!(error.to_string().contains("beyond declared size"));

    let mut trailing = encode_stream(b"x").expect("encode valid chunk");
    trailing.extend_from_slice(b"junk");
    assert!(decode_chunks(&trailing, 1, false)
        .unwrap_err()
        .to_string()
        .contains("trailing bytes"));

    let mut missing_padding = encode_stream(b"x").expect("encode valid chunk");
    missing_padding.pop();
    assert!(decode_chunks(&missing_padding, 1, false)
        .unwrap_err()
        .to_string()
        .contains("truncated chunk padding"));
}

#[test]
fn ltar_patcher_rejects_out_of_range_indices_and_source_aliases() {
    let bytes = build_archive(&[("target.bin", b"original")]);
    let tables = read_tables_bytes(&bytes).expect("parse fixture tables");

    let temp = tempfile::tempdir().expect("create temp directory");
    let src = temp.path().join("source.arch05");
    let dst = temp.path().join("patched.arch05");
    fs::write(&src, &bytes).expect("write source archive");

    let mut out_of_range = BTreeMap::new();
    out_of_range.insert(tables.entries.len(), b"replacement".to_vec());
    let error = patch_archive_file(&src, &dst, &tables, &out_of_range).unwrap_err();
    assert!(error.to_string().contains("out of range"));
    assert!(!dst.exists());
    assert_eq!(fs::read(&src).expect("read source archive"), bytes);

    let mut replacement = BTreeMap::new();
    replacement.insert(0, b"replacement".to_vec());
    let error = patch_archive_file(&src, &src, &tables, &replacement).unwrap_err();
    assert!(error.to_string().contains("same file"));
    assert_eq!(fs::read(&src).expect("read source archive"), bytes);

    #[cfg(unix)]
    {
        let alias = temp.path().join("source-link.arch05");
        std::os::unix::fs::symlink(&src, &alias).expect("create source alias");
        let error = patch_archive_file(&src, &alias, &tables, &replacement).unwrap_err();
        assert!(error.to_string().contains("same file"));
        assert_eq!(fs::read(&src).expect("read source archive"), bytes);
    }
}

#[test]
fn archive_restore_returns_original_bytes_and_is_repeatable() {
    let temp = tempfile::tempdir().expect("create temp directory");
    let fixture = archive_fixture(temp.path());
    let report = install_archive(
        &fixture.game_dir,
        &fixture.game,
        &fixture.game_mod,
        &fixture.payload_dir,
    )
    .expect("install archive mode");
    assert_eq!(report.patched_archives.len(), 1);
    assert!(check_archive(&fixture.game_dir, &fixture.game, &fixture.game_mod).ok);

    let restore = restore_archive(&fixture.game_dir, &fixture.game).expect("restore archive mode");
    assert_eq!(restore.outcome, RestoreOutcome::Restored);
    assert_eq!(
        fs::read(fixture.game_dir.join("global.arch05")).expect("read restored archive"),
        fixture.original_archive
    );
    assert!(!fixture.game_dir.join(BACKUP_DIR).exists());

    let again = restore_archive(&fixture.game_dir, &fixture.game).expect("repeat restore");
    assert_eq!(again.outcome, RestoreOutcome::NothingToRestore);
}
