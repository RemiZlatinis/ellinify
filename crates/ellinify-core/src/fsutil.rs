use std::ffi::OsString;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use sha2::{Digest, Sha256};

use crate::error::{CoreError, CoreResult};

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

const HASH_BLOCK_SIZE: usize = 1024 * 1024;

pub fn sha256_bytes(data: &[u8]) -> String {
    hex::encode(Sha256::digest(data))
}

pub fn sha256_file(path: impl AsRef<Path>) -> CoreResult<String> {
    let path = path.as_ref();
    let mut file = File::open(path).map_err(|error| CoreError::io(path.display(), error))?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0_u8; HASH_BLOCK_SIZE];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|error| CoreError::io(path.display(), error))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hex::encode(hasher.finalize()))
}

pub fn unique_temp_suffix() -> String {
    let counter = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    format!("{}-{}-{}", std::process::id(), counter, nanos)
}

fn temp_file_name(target_name: &OsString) -> OsString {
    let mut name = OsString::from(".");
    name.push(target_name);
    name.push(".ellinify-");
    name.push(unique_temp_suffix());
    name.push(".tmp");
    name
}

fn create_unique_temp_file(dir: &Path, target_name: &OsString) -> CoreResult<(File, PathBuf)> {
    for _ in 0..16 {
        let candidate = dir.join(temp_file_name(target_name));
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => return Ok((file, candidate)),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => {
                return Err(CoreError::io(candidate.display(), error));
            }
        }
    }
    Err(CoreError::io_msg(format!(
        "could not create a unique temporary file in {}",
        dir.display()
    )))
}

fn cleanup_temp(path: &Path) {
    let _ = fs::remove_file(path);
}

fn sync_dir_best_effort(dir: &Path) {
    if let Ok(file) = File::open(dir) {
        let _ = file.sync_all();
    }
}

pub fn atomic_write_bytes(path: impl AsRef<Path>, data: &[u8]) -> CoreResult<()> {
    let path = path.as_ref();
    let parent = match path.parent() {
        Some(parent) if !parent.as_os_str().is_empty() => parent,
        _ => Path::new("."),
    };
    fs::create_dir_all(parent).map_err(|error| CoreError::io(parent.display(), error))?;

    let target_name = path
        .file_name()
        .map(OsString::from)
        .unwrap_or_else(|| OsString::from("target"));
    let existing_permissions = fs::symlink_metadata(path)
        .ok()
        .filter(|metadata| metadata.file_type().is_file())
        .map(|metadata| metadata.permissions());

    let (mut file, temp_path) = create_unique_temp_file(parent, &target_name)?;
    let write_result = (|| -> std::io::Result<()> {
        file.write_all(data)?;
        file.sync_all()
    })();
    drop(file);
    if let Err(error) = write_result {
        cleanup_temp(&temp_path);
        return Err(CoreError::io(temp_path.display(), error));
    }
    if let Some(permissions) = existing_permissions {
        let _ = fs::set_permissions(&temp_path, permissions);
    }
    if let Err(error) = fs::rename(&temp_path, path) {
        cleanup_temp(&temp_path);
        return Err(CoreError::io(path.display(), error));
    }
    sync_dir_best_effort(parent);
    Ok(())
}

pub fn write_probe_writable(dir: impl AsRef<Path>) -> bool {
    let dir = dir.as_ref();
    let Ok((mut file, path)) = create_unique_temp_file(dir, &OsString::from("write-probe")) else {
        return false;
    };
    let write_ok = file.write_all(b"ellinify-write-probe").is_ok();
    drop(file);
    let remove_ok = fs::remove_file(&path).is_ok();
    if !remove_ok {
        cleanup_temp(&path);
    }
    write_ok && remove_ok
}

fn is_drive_prefix(component: &str) -> bool {
    let bytes = component.as_bytes();
    bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

fn is_windows_reserved_device_name(component: &str) -> bool {
    let base = component.split('.').next().unwrap_or(component);
    if base.eq_ignore_ascii_case("CON")
        || base.eq_ignore_ascii_case("PRN")
        || base.eq_ignore_ascii_case("AUX")
        || base.eq_ignore_ascii_case("NUL")
        || base.eq_ignore_ascii_case("CONIN$")
        || base.eq_ignore_ascii_case("CONOUT$")
    {
        return true;
    }
    let bytes = base.as_bytes();
    bytes.len() == 4
        && (bytes[..3].eq_ignore_ascii_case(b"COM") || bytes[..3].eq_ignore_ascii_case(b"LPT"))
        && (b'1'..=b'9').contains(&bytes[3])
}

/// Returns why a single POSIX path component is unsafe across Windows and Unix filesystems.
pub(crate) fn relative_component_issue(component: &str) -> Option<&'static str> {
    if component.is_empty() {
        return Some("empty path component");
    }
    if component == "." || component == ".." {
        return Some("dot path segment");
    }
    if is_drive_prefix(component) {
        return Some("has a Windows drive prefix");
    }
    if component.contains(':') {
        return Some("contains a colon");
    }
    if component.chars().any(|ch| ch.is_control()) {
        return Some("contains a control character");
    }
    if component
        .chars()
        .any(|ch| matches!(ch, '<' | '>' | '"' | '|' | '?' | '*'))
    {
        return Some("contains a Windows-invalid character");
    }
    if component.ends_with('.') || component.ends_with(' ') {
        return Some("ends with a dot or space");
    }
    if is_windows_reserved_device_name(component) {
        return Some("is a Windows reserved device name");
    }
    None
}

fn is_link_like(metadata: &fs::Metadata) -> bool {
    metadata.file_type().is_symlink() || is_windows_reparse_point(metadata)
}

#[cfg(windows)]
fn is_windows_reparse_point(metadata: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
    metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
}

#[cfg(not(windows))]
fn is_windows_reparse_point(_metadata: &fs::Metadata) -> bool {
    false
}

/// Formats a path for UI, logs, and manifests without Windows extended-length prefixes.
///
/// `fs::canonicalize` returns `\\?\C:\...` on Windows; those verbatim paths are valid for
/// filesystem calls but leak an ugly, non-standard prefix into user-facing text and JSON.
pub fn display_path(path: impl AsRef<Path>) -> String {
    let text = path.as_ref().to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = text.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        text.into_owned()
    }
}

pub fn safe_join(root: impl AsRef<Path>, rel: &str) -> CoreResult<PathBuf> {
    let reject = |reason: &str| -> CoreError {
        CoreError::payload_unsafe_path(format!("{reason}: {rel:?}"))
    };
    if rel.is_empty() {
        return Err(reject("relative path is empty"));
    }
    if rel.contains('\0') {
        return Err(reject("relative path contains NUL"));
    }
    if rel.starts_with('/') {
        return Err(reject("relative path is absolute"));
    }
    if rel.contains('\\') {
        return Err(reject("relative path contains a backslash"));
    }
    let mut output = root.as_ref().to_path_buf();
    for component in rel.split('/') {
        if let Some(reason) = relative_component_issue(component) {
            return Err(reject(reason));
        }
        output.push(component);
    }
    Ok(output)
}

/// Validate a game-relative path for a read/write/delete inside `root`.
///
/// In addition to `safe_join`, every existing parent component must be a real directory
/// (symlinks rejected) whose resolved path stays within the canonical root. The final
/// component is not inspected here so callers can classify symlinks/foreign files.
pub fn safe_game_file_path(root: impl AsRef<Path>, rel: &str) -> CoreResult<PathBuf> {
    let root = root.as_ref();
    let path = safe_join(root, rel)?;
    let parts: Vec<&str> = rel.split('/').collect();
    let mut current = root.to_path_buf();
    for part in &parts[..parts.len().saturating_sub(1)] {
        current.push(part);
        match fs::symlink_metadata(&current) {
            Ok(metadata) => {
                if is_link_like(&metadata) || !metadata.file_type().is_dir() {
                    return Err(CoreError::payload_unsafe_path(format!(
                        "path component {} is not a real directory (in {rel:?})",
                        current.display()
                    )));
                }
                if !path_is_within(root, &current) {
                    return Err(CoreError::payload_unsafe_path(format!(
                        "path escapes game directory: {rel:?}"
                    )));
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => break,
            Err(error) => return Err(CoreError::io(current.display(), error)),
        }
    }
    Ok(path)
}

fn absolute_raw(path: &Path) -> PathBuf {
    if path.is_absolute() {
        path.to_path_buf()
    } else {
        match std::env::current_dir() {
            Ok(cwd) => cwd.join(path),
            Err(_) => path.to_path_buf(),
        }
    }
}

fn lexical_normalize(path: &Path) -> PathBuf {
    let mut output = PathBuf::new();
    for component in path.components() {
        match component {
            Component::Prefix(prefix) => output.push(prefix.as_os_str()),
            Component::RootDir => output.push(Path::new(std::path::MAIN_SEPARATOR_STR)),
            Component::CurDir => {}
            Component::ParentDir => {
                output.pop();
            }
            Component::Normal(part) => output.push(part),
        }
    }
    output
}

fn resolve_with_existing_ancestor(path: &Path) -> PathBuf {
    if let Ok(canonical) = fs::canonicalize(path) {
        return canonical;
    }
    let mut current = path.to_path_buf();
    let mut missing: Vec<OsString> = Vec::new();
    loop {
        let Some(parent) = current.parent() else {
            return lexical_normalize(path);
        };
        let Some(name) = current.file_name() else {
            return lexical_normalize(path);
        };
        missing.push(name.to_os_string());
        let parent_buf = parent.to_path_buf();
        if let Ok(mut canonical) = fs::canonicalize(&parent_buf) {
            for part in missing.into_iter().rev() {
                canonical.push(part);
            }
            return canonical;
        }
        current = parent_buf;
    }
}

fn has_broken_symlink_component(path: &Path) -> bool {
    let mut current = PathBuf::new();
    for component in path.components() {
        current.push(component);
        if let Ok(metadata) = fs::symlink_metadata(&current) {
            if metadata.file_type().is_symlink() && fs::canonicalize(&current).is_err() {
                return true;
            }
        }
    }
    false
}

pub fn path_is_within(root: impl AsRef<Path>, path: impl AsRef<Path>) -> bool {
    let root_raw = absolute_raw(root.as_ref());
    let path_raw = absolute_raw(path.as_ref());
    let root_normalized = lexical_normalize(&root_raw);
    let path_normalized = lexical_normalize(&path_raw);
    if !path_normalized.starts_with(&root_normalized) {
        return false;
    }
    if has_broken_symlink_component(&root_raw) || has_broken_symlink_component(&path_raw) {
        return false;
    }
    let root_resolved = resolve_with_existing_ancestor(&root_raw);
    let path_resolved = resolve_with_existing_ancestor(&path_raw);
    path_resolved.starts_with(&root_resolved)
}

pub fn remove_empty_dirs_bottom_up<I, P>(paths: I) -> usize
where
    I: IntoIterator<Item = P>,
    P: AsRef<Path>,
{
    let mut dirs: Vec<PathBuf> = paths
        .into_iter()
        .map(|path| path.as_ref().to_path_buf())
        .collect();
    dirs.sort_by(|left, right| {
        right
            .components()
            .count()
            .cmp(&left.components().count())
            .then_with(|| right.cmp(left))
    });
    dirs.dedup();
    let mut removed = 0;
    for dir in dirs {
        if fs::remove_dir(&dir).is_ok() {
            removed += 1;
        }
    }
    removed
}

pub fn remove_empty_dirs<I, P>(paths: I) -> usize
where
    I: IntoIterator<Item = P>,
    P: AsRef<Path>,
{
    remove_empty_dirs_bottom_up(paths)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha256_helpers_match_known_vectors() {
        assert_eq!(
            sha256_bytes(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            sha256_bytes(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sample.bin");
        fs::write(&path, b"abc").unwrap();
        assert_eq!(
            sha256_file(&path).unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        let missing = dir.path().join("missing.bin");
        let error = sha256_file(&missing).unwrap_err();
        assert_eq!(error.code(), "IO_ERROR");
    }

    #[test]
    fn atomic_write_creates_parents_and_replaces_bytes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nested/deeper/file.bin");
        atomic_write_bytes(&path, b"first").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"first");
        atomic_write_bytes(&path, b"second").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"second");
        let entries: Vec<_> = fs::read_dir(path.parent().unwrap())
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(entries, vec![OsString::from("file.bin")]);
    }

    #[test]
    fn atomic_write_preserves_existing_permissions() {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("config.archcfg");
            fs::write(&path, b"old").unwrap();
            fs::set_permissions(&path, fs::Permissions::from_mode(0o640)).unwrap();
            atomic_write_bytes(&path, b"new").unwrap();
            let mode = fs::metadata(&path).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o640);
            assert_eq!(fs::read(&path).unwrap(), b"new");
        }
    }

    #[test]
    fn atomic_write_cleans_up_temp_on_rename_failure() {
        let dir = tempfile::tempdir().unwrap();
        let target_dir = dir.path().join("target");
        fs::create_dir(&target_dir).unwrap();
        let error = atomic_write_bytes(&target_dir, b"data").unwrap_err();
        assert_eq!(error.code(), "IO_ERROR");
        let entries: Vec<_> = fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(entries, vec![OsString::from("target")]);
        assert!(target_dir.is_dir());
    }

    #[test]
    fn uniqued_temp_suffix_changes_every_call() {
        let first = unique_temp_suffix();
        let second = unique_temp_suffix();
        assert!(!first.is_empty());
        assert_ne!(first, second);
    }

    #[test]
    fn writable_probe_creates_and_removes_file() {
        let dir = tempfile::tempdir().unwrap();
        assert!(write_probe_writable(dir.path()));
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
        assert!(!write_probe_writable(dir.path().join("missing")));
        let file = dir.path().join("plain-file");
        fs::write(&file, b"x").unwrap();
        assert!(!write_probe_writable(&file));
    }

    #[test]
    fn writable_probe_reports_read_only_directory_as_not_writable() {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let dir = tempfile::tempdir().unwrap();
            let readonly = dir.path().join("readonly");
            fs::create_dir(&readonly).unwrap();
            fs::set_permissions(&readonly, fs::Permissions::from_mode(0o555)).unwrap();
            let result = write_probe_writable(&readonly);
            fs::set_permissions(&readonly, fs::Permissions::from_mode(0o755)).unwrap();
            assert!(!result);
        }
    }

    #[test]
    fn display_path_strips_windows_verbatim_prefixes() {
        assert_eq!(
            display_path(Path::new(r"\\?\C:\Games\Shadow of Mordor")),
            r"C:\Games\Shadow of Mordor"
        );
        assert_eq!(
            display_path(Path::new(r"\\?\UNC\server\share\games\som")),
            r"\\server\share\games\som"
        );
        assert_eq!(display_path(Path::new("/games/som")), "/games/som");
        assert_eq!(
            display_path(Path::new(r"D:\SteamLibrary\SoW")),
            r"D:\SteamLibrary\SoW"
        );
    }

    #[test]
    fn safe_join_accepts_clean_relative_paths() {
        let root = Path::new("/games/sample");
        assert_eq!(
            safe_join(root, "x64/default.archcfg").unwrap(),
            root.join("x64").join("default.archcfg")
        );
        assert_eq!(
            safe_join(root, "file with space.txt").unwrap(),
            root.join("file with space.txt")
        );
        assert_eq!(
            safe_join(root, "ελληνικά.txt").unwrap(),
            root.join("ελληνικά.txt")
        );
    }

    #[test]
    fn safe_join_rejects_unsafe_relative_paths() {
        let root = Path::new("/games/sample");
        let unsafe_paths = [
            "",
            "/abs/path",
            "\\abs\\path",
            "dir\\file",
            "..",
            "../escape",
            "a/../b",
            ".",
            "a/./b",
            "a//b",
            "a/",
            "C:/evil",
            "C:evil",
            "c:",
            "nul\0byte",
            "dir/nul\0byte",
            "file:stream",
            "dir/file::$DATA",
            "CON",
            "dir/nul.txt",
            "dir/COM1.log",
            "dir/trailing.",
            "dir/trailing ",
            "dir/control\tchar",
            "dir/bad*name",
            "dir/bad?name",
        ];
        for rel in unsafe_paths {
            let error = safe_join(root, rel).unwrap_err();
            assert_eq!(error.code(), "PAYLOAD_UNSAFE_PATH", "rel={rel:?}");
        }
    }

    #[test]
    fn safe_join_accepts_names_that_only_resemble_reserved_or_invalid_forms() {
        let root = Path::new("/games/sample");
        for rel in [
            "console.txt",
            "null.txt",
            "com10.bin",
            "aux-file.txt",
            "dir.with.dots/file",
            "sub/file+name_v1.bin",
        ] {
            assert!(safe_join(root, rel).is_ok(), "rel={rel:?}");
        }
    }

    #[test]
    fn path_within_rejects_broken_symlink_ancestors() {
        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            let dir = tempfile::tempdir().unwrap();
            let root = dir.path().join("game");
            fs::create_dir_all(&root).unwrap();
            symlink(dir.path().join("missing-outside"), root.join("dangling")).unwrap();
            assert!(!path_is_within(&root, root.join("dangling")));
            assert!(!path_is_within(&root, root.join("dangling/file.bin")));
        }
    }

    #[test]
    fn atomic_write_replaces_symlink_without_touching_target() {
        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            let dir = tempfile::tempdir().unwrap();
            let outside = dir.path().join("outside.txt");
            fs::write(&outside, b"secret").unwrap();
            let link = dir.path().join("config.archcfg");
            symlink(&outside, &link).unwrap();
            atomic_write_bytes(&link, b"replacement").unwrap();
            assert!(!fs::symlink_metadata(&link)
                .unwrap()
                .file_type()
                .is_symlink());
            assert_eq!(fs::read(&link).unwrap(), b"replacement");
            assert_eq!(fs::read(&outside).unwrap(), b"secret");
        }
    }

    #[test]
    fn path_within_checks_lexical_and_symlink_escape() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("game");
        fs::create_dir_all(root.join("x64")).unwrap();
        fs::write(root.join("x64/default.archcfg"), b"x").unwrap();
        let file = root.join("x64/default.archcfg");
        assert!(path_is_within(&root, &file));
        assert!(path_is_within(&root, &root));
        assert!(path_is_within(&root, root.join("el_overlay/new/file.bin")));
        assert!(!path_is_within(&root, dir.path().join("other/file")));
        assert!(!path_is_within(&root, root.join("x64/../../other")));
        assert!(!path_is_within(&root, root.join("x64/../x64/../../escape")));

        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            let outside = dir.path().join("outside");
            fs::create_dir_all(&outside).unwrap();
            fs::write(outside.join("secret.bin"), b"s").unwrap();
            symlink(&outside, root.join("escape_link")).unwrap();
            assert!(!path_is_within(&root, root.join("escape_link/secret.bin")));
            assert!(!path_is_within(&root, root.join("escape_link")));
            symlink(root.join("x64"), root.join("inside_link")).unwrap();
            assert!(path_is_within(
                &root,
                root.join("inside_link/default.archcfg")
            ));
        }
    }

    #[test]
    fn remove_empty_dirs_removes_bottom_up_and_keeps_non_empty() {
        let dir = tempfile::tempdir().unwrap();
        let nested = dir.path().join("a/b/c");
        fs::create_dir_all(&nested).unwrap();
        fs::write(dir.path().join("keep.txt"), b"k").unwrap();
        let removed = remove_empty_dirs_bottom_up([
            dir.path().join("a"),
            dir.path().join("a/b"),
            dir.path().join("a/b/c"),
        ]);
        assert_eq!(removed, 3);
        assert!(!dir.path().join("a").exists());
        assert!(dir.path().join("keep.txt").exists());

        let non_empty = dir.path().join("nonempty/child");
        fs::create_dir_all(&non_empty).unwrap();
        fs::write(non_empty.join("file.txt"), b"f").unwrap();
        let removed = remove_empty_dirs_bottom_up([
            dir.path().join("nonempty"),
            dir.path().join("nonempty/child"),
        ]);
        assert_eq!(removed, 0);
        assert!(non_empty.join("file.txt").exists());

        fs::remove_file(non_empty.join("file.txt")).unwrap();
        let removed = remove_empty_dirs([
            dir.path().join("nonempty"),
            dir.path().join("nonempty/child"),
        ]);
        assert_eq!(removed, 2);
        assert!(!dir.path().join("nonempty").exists());
    }
}
