use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use ellinify_core::payload::{extract_payload, MAX_UNCOMPRESSED_BYTES, MAX_ZIP_ENTRIES};
use ellinify_core::testkit::{build_payload_spec, payload_files_from, write_payload_zip};
use ellinify_core::types::PayloadSpec;
use tempfile::tempdir;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, DateTime as ZipDateTime, ZipWriter};

fn base_files() -> Vec<(String, Vec<u8>)> {
    vec![
        ("alpha.bin".to_string(), b"alpha payload content".to_vec()),
        (
            "beta.bin".to_string(),
            b"beta payload content longer".to_vec(),
        ),
    ]
}

fn zip_options(method: CompressionMethod) -> SimpleFileOptions {
    SimpleFileOptions::default()
        .compression_method(method)
        .last_modified_time(
            ZipDateTime::from_date_and_time(2026, 12, 29, 0, 0, 0).expect("fixed timestamp"),
        )
}

fn write_custom_zip(path: &Path, entries: &[(&str, &[u8])]) -> PathBuf {
    let file = fs::File::create(path).expect("create custom zip");
    let mut writer = ZipWriter::new(file);
    let options = zip_options(CompressionMethod::Deflated);
    for (name, bytes) in entries {
        writer.start_file(*name, options).expect("start zip file");
        writer.write_all(bytes).expect("write zip file");
    }
    writer.finish().expect("finish zip");
    path.to_path_buf()
}

fn valid_setup(dir: &Path) -> (PathBuf, PayloadSpec) {
    let files = base_files();
    let zip_path = write_payload_zip(dir.join("payload.zip"), &files);
    let spec = build_payload_spec("file:///unused.zip", &zip_path, &files);
    (zip_path, spec)
}

fn spec_for(files: &[(String, Vec<u8>)]) -> PayloadSpec {
    PayloadSpec {
        url: "file:///unused.zip".to_string(),
        sha256: "0".repeat(64),
        size: 0,
        files: payload_files_from(files),
    }
}

fn assert_staging_root_empty(root: &Path) {
    let entries: Vec<PathBuf> = match fs::read_dir(root) {
        Ok(reader) => reader
            .map(|entry| entry.expect("read staging entry").path())
            .collect(),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        Err(error) => panic!("failed to read staging root {}: {error}", root.display()),
    };
    assert!(
        entries.is_empty(),
        "staging root {} should be empty, found {entries:?}",
        root.display()
    );
}

#[test]
fn extracts_valid_payload_and_drop_cleans_staging_dir() {
    let workdir = tempdir().expect("tempdir");
    let (zip_path, spec) = valid_setup(workdir.path());
    let staging_root = workdir.path().join("staging");

    let staging = extract_payload(&zip_path, &spec, &staging_root).expect("extract succeeds");
    let staging_path = staging.path().to_path_buf();
    assert_eq!(staging_path.parent(), Some(staging_root.as_path()));
    assert!(staging_path
        .file_name()
        .expect("staging dir name")
        .to_string_lossy()
        .starts_with("staging-"));

    let expected = base_files();
    for (name, bytes) in &expected {
        assert_eq!(
            fs::read(staging_path.join(name)).expect("read extracted file"),
            *bytes
        );
    }
    let mut entries: Vec<String> = fs::read_dir(&staging_path)
        .expect("read staging dir")
        .map(|entry| {
            entry
                .expect("entry")
                .file_name()
                .to_string_lossy()
                .into_owned()
        })
        .collect();
    entries.sort();
    assert_eq!(entries, vec!["alpha.bin", "beta.bin"]);

    drop(staging);
    assert!(
        !staging_path.exists(),
        "staging dir must be removed on drop"
    );
    assert_staging_root_empty(&staging_root);
}

#[test]
fn explicit_cleanup_removes_staging_dir() {
    let workdir = tempdir().expect("tempdir");
    let (zip_path, spec) = valid_setup(workdir.path());
    let staging_root = workdir.path().join("staging");
    let staging = extract_payload(&zip_path, &spec, &staging_root).expect("extract succeeds");
    let staging_path = staging.path().to_path_buf();
    staging.cleanup().expect("cleanup succeeds");
    assert!(!staging_path.exists());
    assert_staging_root_empty(&staging_root);
}

#[test]
fn nested_files_listed_in_spec_and_directory_entries_are_allowed() {
    let workdir = tempdir().expect("tempdir");
    let nested = b"nested payload content".to_vec();
    let zip_path = workdir.path().join("nested.zip");
    {
        let file = fs::File::create(&zip_path).expect("create zip");
        let mut writer = ZipWriter::new(file);
        writer
            .add_directory("sub/", zip_options(CompressionMethod::Stored))
            .expect("add directory");
        writer
            .start_file("sub/nested.bin", zip_options(CompressionMethod::Deflated))
            .expect("start nested file");
        writer.write_all(&nested).expect("write nested file");
        writer.finish().expect("finish zip");
    }
    let files = vec![("sub/nested.bin".to_string(), nested.clone())];
    let spec = build_payload_spec("file:///unused.zip", &zip_path, &files);
    let staging_root = workdir.path().join("staging");
    let staging = extract_payload(&zip_path, &spec, &staging_root).expect("extract nested");
    assert_eq!(
        fs::read(staging.path().join("sub/nested.bin")).expect("read nested"),
        nested
    );
}

#[test]
fn rejects_unsafe_entry_paths_and_cleans_up() {
    for (index, entry_name) in [
        "../alpha.bin",
        "/alpha.bin",
        "sub\\alpha.bin",
        "C:/alpha.bin",
        "C:alpha.bin",
        "dir/../alpha.bin",
        "dir/./alpha.bin",
    ]
    .into_iter()
    .enumerate()
    {
        let workdir = tempdir().expect("tempdir");
        let (_, spec) = valid_setup(workdir.path());
        let evil_zip = write_custom_zip(
            &workdir.path().join(format!("evil-{index}.zip")),
            &[(entry_name, b"evil content".as_slice())],
        );
        let staging_root = workdir.path().join("staging");
        let error = extract_payload(&evil_zip, &spec, &staging_root).unwrap_err();
        assert_eq!(
            error.code(),
            "PAYLOAD_UNSAFE_PATH",
            "entry {entry_name:?}: {}",
            error.detail()
        );
        assert_staging_root_empty(&staging_root);
    }
}

#[test]
fn rejects_symlink_entry() {
    let workdir = tempdir().expect("tempdir");
    let (_, spec) = valid_setup(workdir.path());
    let zip_path = workdir.path().join("symlink.zip");
    {
        let file = fs::File::create(&zip_path).expect("create zip");
        let mut writer = ZipWriter::new(file);
        writer
            .add_symlink(
                "alpha.bin",
                "/etc/passwd",
                zip_options(CompressionMethod::Stored),
            )
            .expect("add symlink");
        writer
            .start_file("beta.bin", zip_options(CompressionMethod::Deflated))
            .expect("start beta");
        writer
            .write_all(b"beta payload content longer")
            .expect("write beta");
        writer.finish().expect("finish zip");
    }
    let staging_root = workdir.path().join("staging");
    let error = extract_payload(&zip_path, &spec, &staging_root).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_UNSAFE_PATH");
    assert!(
        error.detail().contains("file type"),
        "detail: {}",
        error.detail()
    );
    assert_staging_root_empty(&staging_root);
}

#[test]
fn rejects_too_many_entries() {
    let workdir = tempdir().expect("tempdir");
    let (_, spec) = valid_setup(workdir.path());
    let zip_path = workdir.path().join("many.zip");
    {
        let file = fs::File::create(&zip_path).expect("create zip");
        let mut writer = ZipWriter::new(file);
        let options = zip_options(CompressionMethod::Stored);
        for index in 0..=MAX_ZIP_ENTRIES {
            writer
                .start_file(format!("f{index}.txt"), options)
                .expect("start file");
            writer.write_all(b"x").expect("write file");
        }
        writer.finish().expect("finish zip");
    }
    let staging_root = workdir.path().join("staging");
    let error = extract_payload(&zip_path, &spec, &staging_root).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_EXTRACT_FAILED");
    assert!(
        error.detail().contains("entries"),
        "detail: {}",
        error.detail()
    );
    assert_staging_root_empty(&staging_root);
}

fn patch_uncompressed_size(zip_path: &Path, huge_size: u32) {
    let mut bytes = fs::read(zip_path).expect("read zip bytes");
    let local = bytes
        .windows(4)
        .position(|window| window == b"PK\x03\x04")
        .expect("local file header");
    bytes[local + 22..local + 26].copy_from_slice(&huge_size.to_le_bytes());
    let central = bytes
        .windows(4)
        .position(|window| window == b"PK\x01\x02")
        .expect("central directory header");
    bytes[central + 24..central + 28].copy_from_slice(&huge_size.to_le_bytes());
    fs::write(zip_path, bytes).expect("write patched zip");
}

#[test]
fn rejects_zip_bomb_declared_size_over_limit() {
    let workdir = tempdir().expect("tempdir");
    let zip_path = write_custom_zip(
        &workdir.path().join("bomb.zip"),
        &[("huge.bin", b"tiny payload bytes".as_slice())],
    );
    let huge_size = u32::try_from(MAX_UNCOMPRESSED_BYTES + 1).expect("limit fits u32");
    patch_uncompressed_size(&zip_path, huge_size);
    let spec = spec_for(&[("huge.bin".to_string(), b"tiny payload bytes".to_vec())]);
    let staging_root = workdir.path().join("staging");
    let error = extract_payload(&zip_path, &spec, &staging_root).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_EXTRACT_FAILED");
    assert!(
        error.detail().contains("limit"),
        "detail: {}",
        error.detail()
    );
    assert_staging_root_empty(&staging_root);
}

#[test]
fn ignores_extra_package_files_and_extracts_payload_dir_layout() {
    let workdir = tempdir().expect("tempdir");
    let (_, spec) = valid_setup(workdir.path());
    let base = base_files();
    let mut entries: Vec<(String, Vec<u8>)> = vec![
        ("README.md".to_string(), b"package readme".to_vec()),
        ("tools/install.py".to_string(), b"print('install')".to_vec()),
        ("payload/SHA256SUMS".to_string(), b"checksums".to_vec()),
    ];
    for (name, bytes) in &base {
        entries.push((format!("payload/{name}"), bytes.clone()));
    }
    // Extra files outside the spec are ignored, never extracted.
    entries.push(("gamma.bin".to_string(), b"extra content".to_vec()));
    let zip_path = write_payload_zip(workdir.path().join("package.zip"), &entries);
    let staging_root = workdir.path().join("staging");
    let staging =
        extract_payload(&zip_path, &spec, &staging_root).expect("package layout extracts");
    for (name, bytes) in &base {
        assert_eq!(
            fs::read(staging.path().join(name)).expect("read payload"),
            *bytes
        );
    }
    assert!(!staging.path().join("gamma.bin").exists());
    assert!(!staging.path().join("payload").exists());
    drop(staging);
    assert_staging_root_empty(&staging_root);
}

#[test]
fn rejects_missing_file() {
    let workdir = tempdir().expect("tempdir");
    let (_, spec) = valid_setup(workdir.path());
    let files = vec![base_files()[0].clone()];
    let zip_path = write_payload_zip(workdir.path().join("missing.zip"), &files);
    let staging_root = workdir.path().join("staging");
    let error = extract_payload(&zip_path, &spec, &staging_root).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_EXTRACT_FAILED");
    assert!(
        error.detail().contains("beta.bin"),
        "detail: {}",
        error.detail()
    );
    assert_staging_root_empty(&staging_root);
}

#[test]
fn rejects_per_file_hash_mismatch() {
    let workdir = tempdir().expect("tempdir");
    let (_, spec) = valid_setup(workdir.path());
    let mut files = base_files();
    files[0].1[0] ^= 0xff;
    let zip_path = write_payload_zip(workdir.path().join("tampered.zip"), &files);
    let staging_root = workdir.path().join("staging");
    let error = extract_payload(&zip_path, &spec, &staging_root).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_HASH_MISMATCH");
    assert!(
        error.detail().contains("sha256"),
        "detail: {}",
        error.detail()
    );
    assert_staging_root_empty(&staging_root);
}

#[test]
fn rejects_per_file_size_mismatch() {
    let workdir = tempdir().expect("tempdir");
    let (_, spec) = valid_setup(workdir.path());
    let mut files = base_files();
    files[1].1 = b"short".to_vec();
    let zip_path = write_payload_zip(workdir.path().join("short.zip"), &files);
    let staging_root = workdir.path().join("staging");
    let error = extract_payload(&zip_path, &spec, &staging_root).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_HASH_MISMATCH");
    assert!(
        error.detail().contains("size"),
        "detail: {}",
        error.detail()
    );
    assert_staging_root_empty(&staging_root);
}

#[test]
fn rejects_duplicate_normalized_names() {
    let workdir = tempdir().expect("tempdir");
    let (_, spec) = valid_setup(workdir.path());
    let dup_zip = workdir.path().join("duplicate.zip");
    {
        let file = fs::File::create(&dup_zip).expect("create zip");
        let mut writer = ZipWriter::new(file);
        let options = zip_options(CompressionMethod::Deflated);
        writer
            .add_directory("alpha.bin", zip_options(CompressionMethod::Stored))
            .expect("add directory entry");
        for (name, bytes) in base_files() {
            writer.start_file(name, options).expect("start file");
            writer.write_all(&bytes).expect("write file");
        }
        writer.finish().expect("finish zip");
    }
    let staging_root = workdir.path().join("staging");
    let error = extract_payload(&dup_zip, &spec, &staging_root).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_EXTRACT_FAILED");
    assert!(
        error.detail().contains("duplicate"),
        "detail: {}",
        error.detail()
    );
    assert_staging_root_empty(&staging_root);
}

#[test]
fn rejects_invalid_zip_bytes() {
    let workdir = tempdir().expect("tempdir");
    let (_, spec) = valid_setup(workdir.path());
    let bad_zip = workdir.path().join("not-a-zip.zip");
    fs::write(&bad_zip, b"this is not a zip archive").expect("write bad zip");
    let staging_root = workdir.path().join("staging");
    let error = extract_payload(&bad_zip, &spec, &staging_root).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_EXTRACT_FAILED");
    assert_staging_root_empty(&staging_root);
}
