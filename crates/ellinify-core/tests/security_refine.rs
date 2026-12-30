//! Refinement P01: core path, filesystem, and payload security edge cases.

use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use ellinify_core::fsutil::{atomic_write_bytes, safe_join};
#[cfg(unix)]
use ellinify_core::fsutil::{path_is_within, safe_game_file_path};
use ellinify_core::paths::{AppEnv, AppPaths};
#[cfg(unix)]
use ellinify_core::payload::acquire_payload;
use ellinify_core::payload::{extract_payload, MAX_ZIP_ENTRIES};
use ellinify_core::testkit::{build_payload_spec, payload_files_from, write_payload_zip};
use ellinify_core::types::{PayloadSpec, Platform};
use tempfile::tempdir;
#[cfg(unix)]
use url::Url;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, DateTime as ZipDateTime, ZipWriter};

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
    let options = zip_options(CompressionMethod::Stored);
    for (name, bytes) in entries {
        writer.start_file(*name, options).expect("start zip file");
        writer.write_all(bytes).expect("write zip file");
    }
    writer.finish().expect("finish zip");
    path.to_path_buf()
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

fn base_files() -> Vec<(String, Vec<u8>)> {
    vec![
        ("alpha.bin".to_string(), b"alpha payload content".to_vec()),
        (
            "beta.bin".to_string(),
            b"beta payload content longer".to_vec(),
        ),
    ]
}

fn valid_setup(dir: &Path) -> (PathBuf, PayloadSpec) {
    let files = base_files();
    let zip_path = write_payload_zip(dir.join("payload.zip"), &files);
    let spec = build_payload_spec("file:///unused.zip", &zip_path, &files);
    (zip_path, spec)
}

#[test]
fn safe_join_rejects_extended_unsafe_components() {
    let root = Path::new("/games/sample");
    let unsafe_paths = [
        "",
        "/",
        "//server/share",
        "///escape",
        "\\rooted",
        "\\\\server\\share",
        "C:/evil",
        "c:evil",
        "dir/C:evil",
        "dir/D:escape.bin",
        "a/b/c:",
        "file:stream",
        "dir/file::$DATA",
        ":leading",
        "..",
        "../escape",
        "a/../b",
        ".",
        "a/./b",
        "a//b",
        "a/",
        "a/.../b",
        "trailing.",
        "dir/file.",
        "trailing ",
        "dir/file ",
        ".. ",
        "nul\0byte",
        "dir/\0byte",
        "control\tchar",
        "control\nchar",
        "control\x1fchar",
        "CON",
        "con",
        "NUL",
        "dir/nul.txt",
        "dir/AUX",
        "dir/prn.foo",
        "COM1",
        "dir/com9.log",
        "LPT1",
        "dir/lpt9.bin",
        "CONIN$",
        "CONOUT$",
        "invalid<name",
        "invalid>name",
        "invalid\"name",
        "invalid|name",
        "invalid?name",
        "invalid*name",
    ];
    for rel in unsafe_paths {
        let error = safe_join(root, rel).unwrap_err();
        assert_eq!(error.code(), "PAYLOAD_UNSAFE_PATH", "rel={rel:?}");
        assert!(!error.detail().is_empty(), "rel={rel:?}");
    }
}

#[test]
fn safe_join_accepts_safe_paths_including_unicode_and_similar_names() {
    let root = Path::new("/games/sample");
    let safe_paths = [
        "x64/default.archcfg",
        "file with space.txt",
        "ελληνικά.txt",
        "console.txt",
        "com10.bin",
        "null.txt",
        "aux-file.txt",
        "dir.with.dots/file",
        "sub/file+name_v1.bin",
    ];
    for rel in safe_paths {
        let joined = safe_join(root, rel).expect("safe path should be accepted");
        assert!(joined.starts_with(root), "rel={rel:?}");
        let expected = rel
            .split('/')
            .fold(root.to_path_buf(), |path, part| path.join(part));
        assert_eq!(joined, expected, "rel={rel:?}");
    }
}

#[cfg(unix)]
#[test]
fn safe_game_file_path_rejects_symlinked_parents_and_non_directories() {
    use std::os::unix::fs::symlink;

    let tmp = tempdir().unwrap();
    let root = tmp.path().join("game");
    fs::create_dir_all(root.join("x64")).unwrap();
    fs::write(root.join("x64/default.archcfg"), b"cfg").unwrap();

    assert_eq!(
        safe_game_file_path(&root, "x64/default.archcfg").unwrap(),
        root.join("x64/default.archcfg")
    );

    let outside = tmp.path().join("outside");
    fs::create_dir_all(&outside).unwrap();
    fs::write(outside.join("secret.bin"), b"secret").unwrap();
    symlink(&outside, root.join("escape_link")).unwrap();
    let error = safe_game_file_path(&root, "escape_link/secret.bin").unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_UNSAFE_PATH");

    fs::create_dir_all(root.join("inside")).unwrap();
    symlink(root.join("inside"), root.join("inside_link")).unwrap();
    let error = safe_game_file_path(&root, "inside_link/new.bin").unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_UNSAFE_PATH");

    fs::write(root.join("plainfile"), b"x").unwrap();
    let error = safe_game_file_path(&root, "plainfile/child").unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_UNSAFE_PATH");

    let error = safe_game_file_path(&root, "../outside/secret.bin").unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_UNSAFE_PATH");

    // Existing parents are validated; missing intermediate directories are allowed for creation.
    assert_eq!(
        safe_game_file_path(&root, "new_dir/nested/file.bin").unwrap(),
        root.join("new_dir").join("nested").join("file.bin")
    );

    // The final component is intentionally not inspected here so callers can classify it.
    symlink(outside.join("secret.bin"), root.join("final_link")).unwrap();
    assert_eq!(
        safe_game_file_path(&root, "final_link").unwrap(),
        root.join("final_link")
    );
}

#[cfg(unix)]
#[test]
fn path_is_within_rejects_dangling_symlink_ancestors_and_missing_roots() {
    use std::os::unix::fs::symlink;

    let tmp = tempdir().unwrap();
    let root = tmp.path().join("game");
    fs::create_dir_all(&root).unwrap();
    symlink(tmp.path().join("missing-outside"), root.join("dangling")).unwrap();
    assert!(!path_is_within(&root, root.join("dangling")));
    assert!(!path_is_within(&root, root.join("dangling/file.bin")));
    symlink(root.join("missing-inside"), root.join("dangling-in")).unwrap();
    assert!(!path_is_within(&root, root.join("dangling-in/file.bin")));

    let deleted_root = tmp.path().join("deleted-game");
    assert!(path_is_within(
        &deleted_root,
        deleted_root.join("x64/default.archcfg")
    ));
    assert!(!path_is_within(
        &deleted_root,
        tmp.path().join("deleted-game2/x64/default.archcfg")
    ));
    let traversal = deleted_root.join("x64/../../outside");
    assert!(!path_is_within(&deleted_root, traversal));
}

#[test]
fn atomic_write_bytes_handles_nested_empty_and_failure_cases() {
    let tmp = tempdir().unwrap();
    let path = tmp.path().join("nested/deeper/file.bin");
    atomic_write_bytes(&path, b"").unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"");
    atomic_write_bytes(&path, b"replacement").unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"replacement");
    let names: Vec<_> = fs::read_dir(path.parent().unwrap())
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert_eq!(names, vec![std::ffi::OsString::from("file.bin")]);

    let file_blocker = tmp.path().join("blocker");
    fs::write(&file_blocker, b"keep").unwrap();
    let error = atomic_write_bytes(file_blocker.join("child.bin"), b"x").unwrap_err();
    assert_eq!(error.code(), "IO_ERROR");
    assert_eq!(fs::read(&file_blocker).unwrap(), b"keep");

    let target_dir = tmp.path().join("target-dir");
    fs::create_dir(&target_dir).unwrap();
    let error = atomic_write_bytes(&target_dir, b"x").unwrap_err();
    assert_eq!(error.code(), "IO_ERROR");
    let names: Vec<_> = fs::read_dir(tmp.path())
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert!(names.iter().any(|name| name == "target-dir"));
    assert!(names
        .iter()
        .all(|name| !name.to_string_lossy().contains(".tmp")));
}

#[cfg(unix)]
#[test]
fn atomic_write_bytes_replaces_symlink_without_modifying_external_target() {
    use std::os::unix::fs::symlink;

    let tmp = tempdir().unwrap();
    let outside = tmp.path().join("outside.archcfg");
    fs::write(&outside, b"original outside").unwrap();
    let link = tmp.path().join("x64/default.archcfg");
    fs::create_dir_all(link.parent().unwrap()).unwrap();
    symlink(&outside, &link).unwrap();

    atomic_write_bytes(&link, b"new config").unwrap();
    assert!(!fs::symlink_metadata(&link)
        .unwrap()
        .file_type()
        .is_symlink());
    assert_eq!(fs::read(&link).unwrap(), b"new config");
    assert_eq!(fs::read(&outside).unwrap(), b"original outside");
}

#[test]
fn extract_payload_rejects_extended_unsafe_archive_entry_names() {
    let evil_names = [
        "colon:stream",
        "sub/file::$DATA",
        "sub/C:evil.bin",
        "CON",
        "dir/nul.txt",
        "dir/AUX",
        "dir/COM1.log",
        "dir/LPT9",
        "dir/CONIN$",
        "dir/CONOUT$",
        "dir/trailing.",
        "dir/trailing ",
        ".. ",
        "dir/.../file.bin",
        "dir/control\tname",
        "dir/control\nname",
        "dir/bad*name",
        "dir/bad?name",
        "dir/bad<name",
        "dir/bad>name",
        "dir/bad|name",
        "dir/bad\"name",
        "C:/evil.bin",
        "dir/D:evil.bin",
    ];
    for (index, entry_name) in evil_names.into_iter().enumerate() {
        let workdir = tempdir().expect("tempdir");
        let (_, spec) = valid_setup(workdir.path());
        let evil_zip = write_custom_zip(
            &workdir.path().join(format!("evil-{index}.zip")),
            &[(entry_name, b"evil".as_slice())],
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
fn extract_payload_rejects_unsafe_spec_file_names() {
    let names = [
        "colon:stream",
        "CON",
        "dir/nul.txt",
        "dir/trailing.",
        "dir/trailing ",
        "dir\\file.bin",
        "../escape.bin",
        "/abs.bin",
        "a\0b.bin",
    ];
    for name in names {
        let spec = PayloadSpec {
            url: "file:///unused.zip".to_string(),
            sha256: "0".repeat(64),
            size: 0,
            files: payload_files_from(&[(name.to_string(), b"x".to_vec())]),
        };
        let workdir = tempdir().expect("tempdir");
        let zip_path = write_custom_zip(
            &workdir.path().join("valid.zip"),
            &[("alpha.bin", b"x".as_slice())],
        );
        let staging_root = workdir.path().join("staging");
        let error = extract_payload(&zip_path, &spec, &staging_root).unwrap_err();
        assert_eq!(error.code(), "PAYLOAD_UNSAFE_PATH", "name={name:?}");
        assert_staging_root_empty(&staging_root);
    }
}

#[test]
fn extract_payload_rejects_case_insensitive_duplicates_and_spec_over_limit() {
    let workdir = tempdir().expect("tempdir");
    let duplicate_spec_files = vec![
        ("Alpha.bin".to_string(), b"one".to_vec()),
        ("alpha.bin".to_string(), b"two".to_vec()),
    ];
    let zip_path = write_payload_zip(workdir.path().join("dup-spec.zip"), &duplicate_spec_files);
    let spec = PayloadSpec {
        url: "file:///unused.zip".to_string(),
        sha256: "0".repeat(64),
        size: 0,
        files: payload_files_from(&duplicate_spec_files),
    };
    let staging_root = workdir.path().join("staging");
    let error = extract_payload(&zip_path, &spec, &staging_root).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_EXTRACT_FAILED");
    assert!(
        error.detail().contains("duplicate"),
        "detail: {}",
        error.detail()
    );
    assert_staging_root_empty(&staging_root);

    let dup_zip = write_custom_zip(
        &workdir.path().join("dup-entry.zip"),
        &[
            ("Alpha.bin", b"one".as_slice()),
            ("alpha.bin", b"one".as_slice()),
        ],
    );
    let files = vec![("Alpha.bin".to_string(), b"one".to_vec())];
    let spec = PayloadSpec {
        url: "file:///unused.zip".to_string(),
        sha256: "0".repeat(64),
        size: 0,
        files: payload_files_from(&files),
    };
    let error = extract_payload(&dup_zip, &spec, &staging_root).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_EXTRACT_FAILED");
    assert!(
        error.detail().contains("duplicate"),
        "detail: {}",
        error.detail()
    );
    assert_staging_root_empty(&staging_root);

    let many_files: Vec<(String, Vec<u8>)> = (0..=MAX_ZIP_ENTRIES)
        .map(|index| (format!("f{index:03}.bin"), b"x".to_vec()))
        .collect();
    let many_zip = write_payload_zip(workdir.path().join("many-files.zip"), &many_files);
    let many_spec = PayloadSpec {
        url: "file:///unused.zip".to_string(),
        sha256: "0".repeat(64),
        size: 0,
        files: payload_files_from(&many_files),
    };
    let error = extract_payload(&many_zip, &many_spec, &staging_root).unwrap_err();
    assert_eq!(error.code(), "PAYLOAD_EXTRACT_FAILED");
    assert!(
        error.detail().contains("limit"),
        "detail: {}",
        error.detail()
    );
    assert_staging_root_empty(&staging_root);
}

#[test]
fn extract_payload_accepts_exact_entry_limit() {
    let workdir = tempdir().expect("tempdir");
    let files: Vec<(String, Vec<u8>)> = (0..MAX_ZIP_ENTRIES)
        .map(|index| (format!("f{index:03}.bin"), b"x".to_vec()))
        .collect();
    let zip_path = write_payload_zip(workdir.path().join("exact-limit.zip"), &files);
    let spec = build_payload_spec("file:///unused.zip", &zip_path, &files);
    let staging_root = workdir.path().join("staging");
    let staging = extract_payload(&zip_path, &spec, &staging_root).expect("exact limit allowed");
    assert_eq!(
        fs::read_dir(staging.path()).expect("read staging").count(),
        MAX_ZIP_ENTRIES
    );
}

#[test]
fn extract_payload_rejects_special_unix_file_modes() {
    for (index, mode) in [0o010644u32, 0o020600, 0o060600, 0o140644]
        .into_iter()
        .enumerate()
    {
        let workdir = tempdir().expect("tempdir");
        let (_, spec) = valid_setup(workdir.path());
        let zip_path = workdir.path().join(format!("special-{index}.zip"));
        {
            let file = fs::File::create(&zip_path).expect("create zip");
            let mut writer = ZipWriter::new(file);
            let options = zip_options(CompressionMethod::Stored)
                .system(zip::System::Unix)
                .external_attributes(mode << 16);
            writer
                .start_file("special.bin", options)
                .expect("start entry");
            writer.write_all(b"data").expect("write entry");
            writer.finish().expect("finish zip");
        }
        let staging_root = workdir.path().join("staging");
        let error = extract_payload(&zip_path, &spec, &staging_root).unwrap_err();
        assert_eq!(error.code(), "PAYLOAD_UNSAFE_PATH", "mode={mode:o}");
        assert!(
            error.detail().contains("file type"),
            "detail: {}",
            error.detail()
        );
        assert_staging_root_empty(&staging_root);
    }
}

#[cfg(unix)]
#[test]
fn acquire_payload_rejects_symlinked_cache_entry_and_replaces_it() {
    use std::os::unix::fs::symlink;

    let workdir = tempdir().expect("tempdir");
    let files = base_files();
    let zip_path = write_payload_zip(workdir.path().join("payload.zip"), &files);
    let url = Url::from_file_path(&zip_path)
        .expect("file url")
        .to_string();
    let spec = build_payload_spec(url, &zip_path, &files);

    let cache_dir = workdir.path().join("cache");
    let downloads = cache_dir.join("downloads");
    fs::create_dir_all(&downloads).unwrap();
    let cache_path = downloads.join(format!("{}.zip", spec.sha256));
    let outside = workdir.path().join("outside.zip");
    let zip_bytes = fs::read(&zip_path).unwrap();
    fs::write(&outside, &zip_bytes).unwrap();
    symlink(&outside, &cache_path).unwrap();

    let acquired = acquire_payload(&spec, &cache_dir, &mut |_, _| {}).expect("acquire succeeds");
    assert_eq!(acquired, cache_path);
    assert!(!fs::symlink_metadata(&cache_path)
        .unwrap()
        .file_type()
        .is_symlink());
    assert_eq!(fs::read(&cache_path).unwrap(), zip_bytes);
    assert_eq!(fs::read(&outside).unwrap(), zip_bytes);
}

fn vars(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
    pairs
        .iter()
        .map(|(key, value)| ((*key).to_string(), (*value).to_string()))
        .collect()
}

#[test]
fn linux_paths_ignore_relative_and_nul_environment_dirs() {
    let env = AppEnv::new(
        Platform::Linux,
        Some(PathBuf::from("/home/remi")),
        vars(&[
            ("XDG_CONFIG_HOME", "relative/config"),
            ("XDG_CACHE_HOME", "/valid/cache"),
            ("XDG_STATE_HOME", "/bad\0state"),
        ]),
    );
    let paths = AppPaths::from_env(&env).unwrap();
    assert_eq!(
        paths.config_dir,
        PathBuf::from("/home/remi/.config/ellinify")
    );
    assert_eq!(paths.cache_dir, PathBuf::from("/valid/cache/ellinify"));
    assert_eq!(
        paths.log_dir,
        PathBuf::from("/home/remi/.local/state/ellinify/logs")
    );

    let env = AppEnv::new(
        Platform::Linux,
        Some(PathBuf::from("relative-home")),
        vars(&[("HOME", "/home/from-env")]),
    );
    let paths = AppPaths::from_env(&env).unwrap();
    assert_eq!(
        paths.config_dir,
        PathBuf::from("/home/from-env/.config/ellinify")
    );

    let env = AppEnv::new(
        Platform::Linux,
        Some(PathBuf::from("relative-home")),
        BTreeMap::new(),
    );
    assert_eq!(AppPaths::from_env(&env).unwrap_err().code(), "IO_ERROR");
}

#[test]
fn explicit_overrides_must_be_absolute_and_nul_free() {
    let invalid_linux = [
        ("ELLINIFY_CONFIG_DIR", "relative/config"),
        ("ELLINIFY_CACHE_DIR", "relative/cache"),
        ("ELLINIFY_LOG_DIR", "relative/logs"),
        ("ELLINIFY_CONFIG_DIR", "/tmp/bad\0dir"),
        ("ELLINIFY_CACHE_DIR", "   "),
    ];
    for (key, value) in invalid_linux {
        let env = AppEnv::new(
            Platform::Linux,
            Some(PathBuf::from("/home/remi")),
            vars(&[(key, value)]),
        );
        let error = AppPaths::from_env(&env).unwrap_err();
        assert_eq!(error.code(), "IO_ERROR", "key={key} value={value:?}");
        assert!(error.detail().contains(key), "detail: {}", error.detail());
        assert!(
            error.detail().contains("absolute"),
            "detail: {}",
            error.detail()
        );
    }

    let invalid_windows = [
        "relative\\config",
        "C:relative",
        "\\rooted",
        "\\\\server",
        "C:\\bad\0dir",
    ];
    for value in invalid_windows {
        let env = AppEnv::new(
            Platform::Windows,
            Some(PathBuf::from(r"C:\Users\remi")),
            vars(&[("ELLINIFY_CONFIG_DIR", value)]),
        );
        let error = AppPaths::from_env(&env).unwrap_err();
        assert_eq!(error.code(), "IO_ERROR", "value={value:?}");
        assert!(error.detail().contains("ELLINIFY_CONFIG_DIR"));
    }

    let unc = AppEnv::new(
        Platform::Windows,
        Some(PathBuf::from(r"C:\Users\remi")),
        vars(&[("ELLINIFY_CONFIG_DIR", r"\\server\share\config")]),
    );
    let paths = AppPaths::from_env(&unc).unwrap();
    assert_eq!(paths.config_dir, PathBuf::from(r"\\server\share\config"));
}

#[test]
fn windows_paths_ignore_relative_appdata_and_localappdata() {
    let env = AppEnv::new(
        Platform::Windows,
        Some(PathBuf::from(r"C:\Users\remi")),
        vars(&[
            ("APPDATA", r"relative\AppData"),
            ("LOCALAPPDATA", r"C:relative\Local"),
        ]),
    );
    let paths = AppPaths::from_env(&env).unwrap();
    assert_eq!(
        paths.config_dir,
        PathBuf::from(r"C:\Users\remi\AppData\Roaming\Ellinify")
    );
    assert_eq!(
        paths.cache_dir,
        PathBuf::from(r"C:\Users\remi\AppData\Local\Ellinify\cache")
    );
    assert_eq!(
        paths.log_dir,
        PathBuf::from(r"C:\Users\remi\AppData\Local\Ellinify\logs")
    );

    let env = AppEnv::new(
        Platform::Windows,
        None,
        vars(&[
            ("APPDATA", r"C:\Users\remi\AppData\Roaming"),
            ("LOCALAPPDATA", r"C:\Users\remi\AppData\Local"),
        ]),
    );
    let paths = AppPaths::from_env(&env).unwrap();
    assert_eq!(
        paths.config_dir,
        PathBuf::from(r"C:\Users\remi\AppData\Roaming\Ellinify")
    );
}

#[test]
fn ensure_dirs_reports_file_blocking_directory_creation() {
    let tmp = tempdir().unwrap();
    let blocker = tmp.path().join("config-file");
    fs::write(&blocker, b"x").unwrap();
    let paths = AppPaths {
        config_dir: blocker,
        cache_dir: tmp.path().join("cache"),
        log_dir: tmp.path().join("logs"),
    };
    let error = paths.ensure_dirs().unwrap_err();
    assert_eq!(error.code(), "IO_ERROR");
    assert!(
        error.detail().contains("config"),
        "detail: {}",
        error.detail()
    );
}
