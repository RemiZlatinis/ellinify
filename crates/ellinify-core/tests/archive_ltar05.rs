use std::collections::BTreeMap;
use std::fs;

use ellinify_core::ltar05::{
    build_archive_bytes, decode_chunks, encode_stream, extract_table_entry_file, find_entries,
    patch_archive_file, read_archive_bytes, read_tables_bytes, read_tables_file, replace_entries,
    verify_patched_archive, write_archive_bytes, LtarArchive, LtarTableEntry, HEADER_SIZE,
    MAX_CHUNK,
};

const LEGACY_FIXTURE_HEX: &str = concat!(
    "4c544152030000008c0000000500000004000000010000000000000000000000",
    "0000000000000000000000000000000000000000656d7074792e62696e000000",
    "676c6f62616c62756e646c6573000000676c6f62616c7265736f75726365735f",
    "656e2e656d6262006f746865722e656d62620000696e74657266616365000000",
    "696e746572666163655c62756e646c6573000000696e746572666163655c6275",
    "6e646c65735c676678000000666f6e745f6c6174696e2e656d62620004000000",
    "8c01000000000000000000000000000000000000000000000900000020000000",
    "8c0100000000000028000000000000001d000000000000000900000038000000",
    "b40100000000000054000000000000000001000000000000090000007c000000",
    "080200000000000018000000000000000f000000000000000900000000000000",
    "01000000ffffffff0100000010000000ffffffff020000000200000044000000",
    "03000000ffffffff000000005000000004000000ffffffff0000000064000000",
    "ffffffffffffffff010000001d0000001d0000004c45474143592d4f4c442d53",
    "5452494e47532d303132333435363738395858584b0000000001000078da6360",
    "646266616563e7e0e4e2e6e1e5e3171014121611151397909492969195935750",
    "545256515553d7d0d4d2d6d1d5d33730343236313533b7b0b4b2b6b1b5b36718",
    "e2fa017c521f81580f0000000f0000004c45474143592d4f4c442d464f4e5458",
);

fn legacy_fixture() -> Vec<u8> {
    hex::decode(LEGACY_FIXTURE_HEX).unwrap()
}

fn build(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let owned: Vec<(String, Vec<u8>)> = entries
        .iter()
        .map(|(path, data)| (path.to_string(), data.to_vec()))
        .collect();
    build_archive_bytes(&owned).unwrap()
}

fn raw_of(bytes: &[u8], entry: &LtarTableEntry) -> Vec<u8> {
    bytes[entry.offset as usize..(entry.offset + entry.compressed_size) as usize].to_vec()
}

fn pseudo_random(len: usize, seed: u32) -> Vec<u8> {
    let mut state = seed;
    let mut out = Vec::with_capacity(len);
    for _ in 0..len {
        state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        out.push((state >> 24) as u8);
    }
    out
}

#[test]
fn reads_legacy_python_fixture_and_patches_it() {
    let bytes = legacy_fixture();
    assert_eq!(bytes.len(), 544);
    let archive = read_archive_bytes(&bytes, true).unwrap();
    assert_eq!(archive.version, 3);
    assert!(!archive.big_endian);
    let paths: Vec<String> = archive.files.iter().map(|entry| entry.path()).collect();
    assert_eq!(
        paths,
        vec![
            "empty.bin",
            "globalbundles\\globalresources_en.embb",
            "globalbundles\\other.embb",
            "interface\\bundles\\gfx\\font_latin.embb",
        ]
    );
    assert_eq!(
        archive.files[1].data.as_deref(),
        Some(&b"LEGACY-OLD-STRINGS-0123456789"[..])
    );
    assert_eq!(archive.files[2].data.as_ref().unwrap().len(), 256);
    assert_eq!(
        archive.files[3].data.as_deref(),
        Some(&b"LEGACY-OLD-FONT"[..])
    );
    assert_eq!(archive.files[0].size, 0);
    assert_eq!(archive.files[0].compressed_size, 0);

    let tables = read_tables_bytes(&bytes).unwrap();
    assert_eq!(tables.entries.len(), 4);
    assert_eq!(
        tables.entries.len() * 32 + tables.folders.len() * 16,
        4 * 32 + 5 * 16
    );

    let new_strings = b"NEW-GREEK-STRINGS-PAYLOAD-EXAMPLE-BYTES-0123456789".to_vec();
    let new_font = pseudo_random(70_000, 7);
    let mut replacements = BTreeMap::new();
    let string_index = tables
        .entries
        .iter()
        .position(|entry| entry.path == "globalbundles\\globalresources_en.embb")
        .unwrap();
    let font_index = tables
        .entries
        .iter()
        .position(|entry| entry.path == "interface\\bundles\\gfx\\font_latin.embb")
        .unwrap();
    replacements.insert(string_index, new_strings.clone());
    replacements.insert(font_index, new_font.clone());

    let dir = tempfile::tempdir().unwrap();
    let src = dir.path().join("legacy.arch05");
    let dst = dir.path().join("patched.arch05");
    fs::write(&src, &bytes).unwrap();
    patch_archive_file(&src, &dst, &tables, &replacements).unwrap();
    verify_patched_archive(&src, &dst, &tables, &replacements).unwrap();

    let patched = read_tables_file(&dst).unwrap();
    for (index, old_entry) in tables.entries.iter().enumerate() {
        let new_entry = &patched.entries[index];
        assert_eq!(new_entry.path, old_entry.path);
        assert_eq!(new_entry.flags, old_entry.flags);
        if replacements.contains_key(&index) {
            let data = extract_table_entry_file(&dst, new_entry).unwrap();
            assert_eq!(data, *replacements.get(&index).unwrap());
        } else {
            assert_eq!(new_entry.size, old_entry.size);
            assert_eq!(new_entry.compressed_size, old_entry.compressed_size);
            let old_raw = raw_of(&bytes, old_entry);
            let patched_bytes = fs::read(&dst).unwrap();
            assert_eq!(raw_of(&patched_bytes, new_entry), old_raw);
        }
    }
    let patched_bytes = fs::read(&dst).unwrap();
    let re_read = read_archive_bytes(&patched_bytes, true).unwrap();
    let by_path: BTreeMap<String, Vec<u8>> = re_read
        .files
        .iter()
        .map(|entry| (entry.path(), entry.data.clone().unwrap()))
        .collect();
    assert_eq!(
        by_path["globalbundles\\globalresources_en.embb"],
        new_strings
    );
    assert_eq!(
        by_path["interface\\bundles\\gfx\\font_latin.embb"],
        new_font
    );
    let expected_other: Vec<u8> = (0..64_u8).cycle().take(256).collect();
    assert_eq!(by_path["globalbundles\\other.embb"], expected_other);
    assert!(by_path["empty.bin"].is_empty());
}

#[test]
fn full_model_replace_roundtrip_preserves_untouched_raw_streams() {
    let large = pseudo_random(150_000, 11);
    let other = pseudo_random(1_000, 13);
    let bytes = build(&[
        ("globalbundles/globalresources_en.embb", b"old strings"),
        ("globalbundles/other.embb", &other),
        ("ui/mainmenu.gfx", &large),
    ]);
    let tables_before = read_tables_bytes(&bytes).unwrap();
    let mut archive: LtarArchive = read_archive_bytes(&bytes, false).unwrap();
    let old_raw: Vec<Vec<u8>> = archive
        .files
        .iter()
        .map(|entry| entry.raw.clone().unwrap())
        .collect();
    let new_payload = pseudo_random(90_000, 17);
    let report = replace_entries(
        &mut archive,
        &[("globalresources_en.embb".to_string(), new_payload.clone())],
    )
    .unwrap();
    assert_eq!(report.len(), 1);
    assert_eq!(report[0].new_size, 90_000);

    let written = write_archive_bytes(&mut archive, false, 9).unwrap();
    let tables_after = read_tables_bytes(&written).unwrap();
    for (index, old_entry) in tables_before.entries.iter().enumerate() {
        let new_entry = &tables_after.entries[index];
        assert_eq!(new_entry.path, old_entry.path);
        assert_eq!(new_entry.flags, old_entry.flags);
        if old_entry.name == "globalresources_en.embb" {
            assert_eq!(new_entry.size, 90_000);
            assert_eq!(new_entry.size, new_payload.len() as u64);
        } else {
            assert_eq!(raw_of(&written, new_entry), old_raw[index]);
            assert_eq!(new_entry.size, old_entry.size);
            assert_eq!(new_entry.compressed_size, old_entry.compressed_size);
        }
    }
    let check = read_archive_bytes(&written, true).unwrap();
    assert_eq!(check.files[0].data.as_deref(), Some(new_payload.as_slice()));
    assert_eq!(check.files[1].data.as_deref(), Some(other.as_slice()));
    assert_eq!(check.files[2].data.as_deref(), Some(large.as_slice()));
    assert_eq!(
        find_entries(&check, "GLOBALRESOURCES_EN.EMBB", false).len(),
        1
    );
}

#[test]
fn streaming_patch_handles_multi_chunk_and_raw_fallback_chunks() {
    let incompressible = pseudo_random(140_000, 23);
    let bytes = build(&[
        ("globalbundles/globalresources_en.embb", b"old"),
        ("globalbundles/other.embb", &incompressible),
        ("empty.bin", b""),
    ]);
    let tables = read_tables_bytes(&bytes).unwrap();
    let other_index = tables
        .entries
        .iter()
        .position(|entry| entry.name == "other.embb")
        .unwrap();
    let stream = encode_stream(&incompressible).unwrap();
    assert!(stream.len() > incompressible.len());
    assert_eq!(
        decode_chunks(&stream, incompressible.len() as u64, false).unwrap(),
        incompressible
    );

    let target_index = tables
        .entries
        .iter()
        .position(|entry| entry.name == "globalresources_en.embb")
        .unwrap();
    let new_payload = pseudo_random(70_000, 29);
    let mut replacements = BTreeMap::new();
    replacements.insert(target_index, new_payload.clone());
    let dir = tempfile::tempdir().unwrap();
    let src = dir.path().join("in.arch05");
    let dst = dir.path().join("out.arch05");
    fs::write(&src, &bytes).unwrap();
    let layout = patch_archive_file(&src, &dst, &tables, &replacements).unwrap();
    assert_eq!(layout[&target_index].compressed_size % 4, 0);
    assert!(layout[&target_index].size == new_payload.len() as u64);
    verify_patched_archive(&src, &dst, &tables, &replacements).unwrap();
    let patched = read_tables_file(&dst).unwrap();
    let patched_bytes = fs::read(&dst).unwrap();
    for (index, old_entry) in tables.entries.iter().enumerate() {
        if index == target_index {
            continue;
        }
        let new_entry = &patched.entries[index];
        assert_eq!(raw_of(&patched_bytes, new_entry), raw_of(&bytes, old_entry));
    }
    assert_eq!(
        extract_table_entry_file(&dst, &patched.entries[target_index]).unwrap(),
        new_payload
    );
    assert_eq!(
        extract_table_entry_file(&dst, &patched.entries[other_index]).unwrap(),
        incompressible
    );
}

#[test]
fn built_archive_layout_matches_format_constants() {
    let data = pseudo_random(MAX_CHUNK + 100, 31);
    let bytes = build(&[
        ("globalbundles/globalresources_en.embb", b"strings"),
        ("ui/mainmenu.gfx", &data),
    ]);
    let archive = read_archive_bytes(&bytes, false).unwrap();
    assert_eq!(archive.version, 3);
    assert_eq!(archive.unk14, 1);
    assert_eq!(archive.reserved24.len(), 24);
    let header = &bytes[..HEADER_SIZE];
    assert_eq!(&header[..4], b"LTAR");
    assert_eq!(i32::from_le_bytes(header[4..8].try_into().unwrap()), 3);
    let tables = read_tables_bytes(&bytes).unwrap();
    assert_eq!(tables.entries.len(), 2);
    let large_entry = tables
        .entries
        .iter()
        .find(|entry| entry.name == "mainmenu.gfx")
        .unwrap();
    assert_eq!(large_entry.size, data.len() as u64);
    let stream = &bytes
        [large_entry.offset as usize..(large_entry.offset + large_entry.compressed_size) as usize];
    assert_eq!(
        decode_chunks(stream, large_entry.size, false).unwrap(),
        data
    );
    assert_eq!(stream.len() % 4, 0);
    let first_csize = i32::from_le_bytes(stream[..4].try_into().unwrap()) as usize;
    assert!(first_csize <= MAX_CHUNK);
    assert_eq!(stream[0..4].len(), 4);
}

#[test]
fn malformed_archives_are_rejected() {
    let good = build(&[("a.bin", b"x")]);

    assert!(read_tables_bytes(&good[..47]).is_err());
    let mut bad_magic = good.clone();
    bad_magic[..4].copy_from_slice(b"XXXX");
    assert!(read_tables_bytes(&bad_magic)
        .unwrap_err()
        .to_string()
        .contains("bad magic"));
    let mut bad_version = good.clone();
    bad_version[4..8].copy_from_slice(&3_u32.wrapping_add(1).to_le_bytes());
    assert!(read_tables_bytes(&bad_version)
        .unwrap_err()
        .to_string()
        .contains("version"));
    let mut big_endian = good.clone();
    big_endian[..4].copy_from_slice(b"RATL");
    assert!(read_tables_bytes(&big_endian)
        .unwrap_err()
        .to_string()
        .contains("big-endian"));
    let mut bad_offset = good.clone();
    let tables = read_tables_bytes(&good).unwrap();
    let file_table_start = HEADER_SIZE + tables.paths.len();
    let offset_pos = file_table_start + 4;
    bad_offset[offset_pos..offset_pos + 8].copy_from_slice(&999_999_u64.to_le_bytes());
    assert!(read_tables_bytes(&bad_offset)
        .unwrap_err()
        .to_string()
        .contains("outside file"));

    let truncated_tables = &good[..HEADER_SIZE + tables.paths.len()];
    assert!(read_tables_bytes(truncated_tables)
        .unwrap_err()
        .to_string()
        .contains("truncated"));
}
