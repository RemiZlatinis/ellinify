use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use reqwest::blocking::Client;
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT_ENCODING};
use sha2::{Digest, Sha256};
use tempfile::{Builder as TempBuilder, NamedTempFile, PersistError, TempDir};
use url::Url;
use zip::ZipArchive;

use crate::error::{CoreError, CoreResult};
pub use crate::types::{PayloadFile, PayloadSpec};

pub const MAX_ZIP_ENTRIES: usize = 256;
pub const MAX_UNCOMPRESSED_BYTES: u64 = 200 * 1024 * 1024;
pub const DEFAULT_CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
pub const DEFAULT_HTTP_TIMEOUT: Duration = Duration::from_secs(60);

const STREAM_CHUNK_BYTES: usize = 64 * 1024;

pub type ProgressCallback<'a> = &'a mut dyn FnMut(u64, u64);

/// Staging directory holding verified extracted payload files. Removed on drop.
#[derive(Debug)]
pub struct StagingDir {
    dir: TempDir,
}

impl StagingDir {
    pub fn path(&self) -> &Path {
        self.dir.path()
    }

    /// Explicitly remove the staging directory instead of waiting for drop.
    pub fn cleanup(self) -> CoreResult<()> {
        self.dir.close().map_err(|error| {
            CoreError::payload_extract_failed(format!(
                "failed to remove staging directory: {error}"
            ))
        })
    }
}

/// Acquire a verified payload zip, using the local cache when possible.
pub fn acquire_payload(
    spec: &PayloadSpec,
    cache_dir: &Path,
    on_progress: ProgressCallback<'_>,
) -> CoreResult<PathBuf> {
    acquire_payload_with_timeouts(
        spec,
        cache_dir,
        on_progress,
        DEFAULT_CONNECT_TIMEOUT,
        DEFAULT_HTTP_TIMEOUT,
    )
}

/// Same as [`acquire_payload`] with configurable HTTP timeouts.
pub fn acquire_payload_with_timeouts(
    spec: &PayloadSpec,
    cache_dir: &Path,
    on_progress: ProgressCallback<'_>,
    connect_timeout: Duration,
    request_timeout: Duration,
) -> CoreResult<PathBuf> {
    if !crate::types::is_sha256_hex(&spec.sha256) {
        return Err(CoreError::payload_hash_mismatch(format!(
            "invalid expected payload sha256: {}",
            spec.sha256
        )));
    }

    let downloads_dir = cache_dir.join("downloads");
    let cache_path = downloads_dir.join(format!("{}.zip", spec.sha256));

    if cache_path.exists() {
        if cached_payload_is_valid(&cache_path, spec) {
            on_progress(spec.size, spec.size);
            return Ok(cache_path);
        }
        if let Err(error) = fs::remove_file(&cache_path) {
            if error.kind() != io::ErrorKind::NotFound {
                return Err(CoreError::payload_download_failed(format!(
                    "failed to remove corrupt cached payload {}: {error}",
                    cache_path.display()
                )));
            }
        }
    }

    let tmp_dir = cache_dir.join("tmp");
    fs::create_dir_all(&downloads_dir).map_err(|error| {
        CoreError::payload_download_failed(format!(
            "failed to create payload downloads directory {}: {error}",
            downloads_dir.display()
        ))
    })?;
    fs::create_dir_all(&tmp_dir).map_err(|error| {
        CoreError::payload_download_failed(format!(
            "failed to create payload temp directory {}: {error}",
            tmp_dir.display()
        ))
    })?;

    let parsed_url = Url::parse(&spec.url).map_err(|error| {
        CoreError::payload_download_failed(format!("invalid payload URL {}: {error}", spec.url))
    })?;

    let mut temp_file = TempBuilder::new()
        .prefix("payload-")
        .suffix(".part")
        .tempfile_in(&tmp_dir)
        .map_err(|error| {
            CoreError::payload_download_failed(format!(
                "failed to create temporary payload file in {}: {error}",
                tmp_dir.display()
            ))
        })?;

    let (downloaded, actual_sha256) = match parsed_url.scheme() {
        "http" | "https" => {
            let client = build_http_client(connect_timeout, request_timeout)?;
            let response = client.get(parsed_url.clone()).send().map_err(|error| {
                CoreError::payload_download_failed(format!(
                    "payload request to {} failed: {error}",
                    parsed_url
                ))
            })?;
            let status = response.status();
            if !status.is_success() {
                return Err(CoreError::payload_download_failed(format!(
                    "payload server returned HTTP {} {} for {}",
                    status.as_u16(),
                    status.canonical_reason().unwrap_or(""),
                    parsed_url
                )));
            }
            if let Some(content_length) = response.content_length() {
                if content_length > spec.size {
                    return Err(CoreError::payload_hash_mismatch(format!(
                        "payload is larger than expected: expected {} bytes, server reported {content_length}",
                        spec.size
                    )));
                }
            }
            let mut body = response;
            copy_payload_stream(&mut body, temp_file.as_file_mut(), spec.size, on_progress)?
        }
        "file" => {
            let source_path = parsed_url.to_file_path().map_err(|()| {
                CoreError::payload_download_failed(format!(
                    "invalid file payload URL: {}",
                    spec.url
                ))
            })?;
            let mut source = File::open(&source_path).map_err(|error| {
                CoreError::payload_download_failed(format!(
                    "failed to open payload file {}: {error}",
                    source_path.display()
                ))
            })?;
            if let Ok(metadata) = source.metadata() {
                if metadata.is_file() && metadata.len() > spec.size {
                    return Err(CoreError::payload_hash_mismatch(format!(
                        "payload file is larger than expected: expected {} bytes, found {}",
                        spec.size,
                        metadata.len()
                    )));
                }
            }
            copy_payload_stream(&mut source, temp_file.as_file_mut(), spec.size, on_progress)?
        }
        other => {
            return Err(CoreError::payload_download_failed(format!(
                "unsupported payload URL scheme: {other}"
            )));
        }
    };

    if downloaded != spec.size {
        return Err(CoreError::payload_hash_mismatch(format!(
            "payload size mismatch: expected {} bytes, downloaded {downloaded}",
            spec.size
        )));
    }
    if !actual_sha256.eq_ignore_ascii_case(&spec.sha256) {
        return Err(CoreError::payload_hash_mismatch(format!(
            "payload sha256 mismatch: expected {}, got {actual_sha256}",
            spec.sha256
        )));
    }

    temp_file.as_file().sync_all().map_err(|error| {
        CoreError::payload_download_failed(format!(
            "failed to sync temporary payload file: {error}"
        ))
    })?;

    persist_cached_payload(temp_file, &cache_path, spec)?;
    Ok(cache_path)
}

fn build_http_client(connect_timeout: Duration, request_timeout: Duration) -> CoreResult<Client> {
    let mut headers = HeaderMap::new();
    headers.insert(ACCEPT_ENCODING, HeaderValue::from_static("identity"));
    Client::builder()
        .redirect(reqwest::redirect::Policy::limited(5))
        .connect_timeout(connect_timeout)
        .timeout(request_timeout)
        .no_proxy()
        .default_headers(headers)
        .build()
        .map_err(|error| {
            CoreError::payload_download_failed(format!("failed to create HTTP client: {error}"))
        })
}

fn copy_payload_stream<R: Read>(
    reader: &mut R,
    writer: &mut File,
    expected_size: u64,
    on_progress: ProgressCallback<'_>,
) -> CoreResult<(u64, String)> {
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; STREAM_CHUNK_BYTES];
    let mut downloaded: u64 = 0;
    on_progress(0, expected_size);
    loop {
        let count = match reader.read(&mut buffer) {
            Ok(0) => break,
            Ok(count) => count,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => {
                return Err(CoreError::payload_download_failed(format!(
                    "failed reading payload stream: {error}"
                )));
            }
        };
        let next = downloaded
            .checked_add(count as u64)
            .ok_or_else(|| CoreError::payload_hash_mismatch("payload size overflow"))?;
        if next > expected_size {
            return Err(CoreError::payload_hash_mismatch(format!(
                "payload is larger than expected: expected {expected_size} bytes"
            )));
        }
        writer.write_all(&buffer[..count]).map_err(|error| {
            CoreError::payload_download_failed(format!(
                "failed writing temporary payload file: {error}"
            ))
        })?;
        hasher.update(&buffer[..count]);
        downloaded = next;
        on_progress(downloaded, expected_size);
    }
    Ok((downloaded, hex::encode(hasher.finalize())))
}

fn persist_cached_payload(
    temp_file: NamedTempFile,
    cache_path: &Path,
    spec: &PayloadSpec,
) -> CoreResult<()> {
    match temp_file.persist(cache_path) {
        Ok(_) => Ok(()),
        Err(PersistError { error, file }) => {
            drop(file);
            if cached_payload_is_valid(cache_path, spec) {
                Ok(())
            } else {
                Err(CoreError::payload_download_failed(format!(
                    "failed to move payload into cache {}: {error}",
                    cache_path.display()
                )))
            }
        }
    }
}

fn cached_payload_is_valid(path: &Path, spec: &PayloadSpec) -> bool {
    let Ok(metadata) = fs::symlink_metadata(path) else {
        return false;
    };
    if !metadata.file_type().is_file() || metadata.len() != spec.size {
        return false;
    }
    match file_sha256(path) {
        Ok(digest) => digest.eq_ignore_ascii_case(&spec.sha256),
        Err(_) => false,
    }
}

fn file_sha256(path: &Path) -> io::Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; STREAM_CHUNK_BYTES];
    loop {
        let count = match file.read(&mut buffer) {
            Ok(0) => break,
            Ok(count) => count,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        };
        hasher.update(&buffer[..count]);
    }
    Ok(hex::encode(hasher.finalize()))
}

/// Safely extract a payload zip into a fresh staging directory and verify every file.
pub fn extract_payload(
    zip_path: &Path,
    spec: &PayloadSpec,
    staging_root: &Path,
) -> CoreResult<StagingDir> {
    extract_payload_with_limits(
        zip_path,
        spec,
        staging_root,
        MAX_ZIP_ENTRIES,
        MAX_UNCOMPRESSED_BYTES,
    )
}

fn extract_payload_with_limits(
    zip_path: &Path,
    spec: &PayloadSpec,
    staging_root: &Path,
    max_entries: usize,
    max_total_bytes: u64,
) -> CoreResult<StagingDir> {
    if !crate::types::is_sha256_hex(&spec.sha256) {
        return Err(CoreError::payload_extract_failed(format!(
            "invalid payload sha256 in spec: {}",
            spec.sha256
        )));
    }

    if spec.files.len() > max_entries {
        return Err(CoreError::payload_extract_failed(format!(
            "payload spec lists {} files, more than the limit of {max_entries}",
            spec.files.len()
        )));
    }

    let mut expected: HashMap<&str, &PayloadFile> = HashMap::new();
    let mut expected_folded: HashSet<String> = HashSet::new();
    for file in &spec.files {
        validate_relative_path(&file.name)?;
        if !crate::types::is_sha256_hex(&file.sha256) {
            return Err(CoreError::payload_extract_failed(format!(
                "invalid sha256 for payload file {}",
                file.name
            )));
        }
        if expected.insert(file.name.as_str(), file).is_some() {
            return Err(CoreError::payload_extract_failed(format!(
                "duplicate payload file in spec: {}",
                file.name
            )));
        }
        if !expected_folded.insert(file.name.to_lowercase()) {
            return Err(CoreError::payload_extract_failed(format!(
                "duplicate payload file in spec (case-insensitive): {}",
                file.name
            )));
        }
    }

    fs::create_dir_all(staging_root).map_err(|error| {
        CoreError::payload_extract_failed(format!(
            "failed to create staging root {}: {error}",
            staging_root.display()
        ))
    })?;
    let staging_dir = TempBuilder::new()
        .prefix("staging-")
        .tempdir_in(staging_root)
        .map_err(|error| {
            CoreError::payload_extract_failed(format!(
                "failed to create staging directory in {}: {error}",
                staging_root.display()
            ))
        })?;
    let staging_path = staging_dir.path().to_path_buf();

    let file = File::open(zip_path).map_err(|error| {
        CoreError::payload_extract_failed(format!(
            "failed to open payload archive {}: {error}",
            zip_path.display()
        ))
    })?;
    let mut archive = ZipArchive::new(file).map_err(|error| {
        CoreError::payload_extract_failed(format!(
            "invalid payload zip archive {}: {error}",
            zip_path.display()
        ))
    })?;

    if archive.len() > max_entries {
        return Err(CoreError::payload_extract_failed(format!(
            "payload archive has {} entries, more than the limit of {max_entries}",
            archive.len()
        )));
    }

    let mut seen_entries: HashSet<String> = HashSet::new();
    let mut seen_entries_folded: HashSet<String> = HashSet::new();
    let mut extracted: HashSet<String> = HashSet::new();
    let mut declared_total: u64 = 0;
    let mut actual_total: u64 = 0;

    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(|error| {
            CoreError::payload_extract_failed(format!("failed to read zip entry {index}: {error}"))
        })?;
        let raw_name = entry.name_raw().to_vec();
        let raw_name = std::str::from_utf8(&raw_name).map_err(|_| {
            CoreError::payload_unsafe_path(format!("zip entry {index} has a non-UTF-8 name"))
        })?;
        let is_dir = entry.is_dir();
        let relative = validate_archive_entry_path(raw_name, is_dir)?;
        validate_entry_type(entry.unix_mode(), is_dir, &relative)?;

        if !seen_entries.insert(relative.clone())
            || !seen_entries_folded.insert(relative.to_lowercase())
        {
            return Err(CoreError::payload_extract_failed(format!(
                "duplicate zip entry: {relative}"
            )));
        }
        if is_dir {
            continue;
        }

        let declared_size = entry.size();
        declared_total = declared_total.checked_add(declared_size).ok_or_else(|| {
            CoreError::payload_extract_failed("payload uncompressed size overflow")
        })?;
        if declared_total > max_total_bytes {
            return Err(CoreError::payload_extract_failed(format!(
                "payload uncompressed size exceeds the limit of {max_total_bytes} bytes"
            )));
        }

        // Language-pack releases may be flat payload zips (file at the root) or
        // full packages with the payload files under `payload/`. Only files in
        // the catalog spec are extracted; other package files are ignored.
        let payload_name = if expected.contains_key(relative.as_str()) {
            Some(relative.clone())
        } else if let Some(flat) = relative.strip_prefix("payload/") {
            expected.contains_key(flat).then(|| flat.to_string())
        } else {
            None
        };
        let Some(payload_name) = payload_name else {
            continue;
        };
        if !extracted.insert(payload_name.clone()) {
            return Err(CoreError::payload_extract_failed(format!(
                "duplicate payload file in archive: {payload_name}"
            )));
        }
        let expected_file = expected
            .get(payload_name.as_str())
            .copied()
            .expect("payload name resolved from expected map");

        if declared_size != expected_file.size {
            return Err(CoreError::payload_hash_mismatch(format!(
                "payload file {payload_name} size mismatch: expected {} bytes, archive declares {declared_size}",
                expected_file.size
            )));
        }

        let output_path = staging_path.join(&payload_name);
        if !output_path.starts_with(&staging_path) {
            return Err(CoreError::payload_unsafe_path(format!(
                "payload path escapes staging directory: {payload_name}"
            )));
        }
        if let Some(parent) = output_path.parent() {
            fs::create_dir_all(parent).map_err(|error| {
                CoreError::payload_extract_failed(format!(
                    "failed to create directory for {payload_name}: {error}"
                ))
            })?;
        }
        let mut output = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&output_path)
            .map_err(|error| {
                CoreError::payload_extract_failed(format!(
                    "failed to create {payload_name}: {error}"
                ))
            })?;

        let mut hasher = Sha256::new();
        let mut buffer = vec![0u8; STREAM_CHUNK_BYTES];
        let mut written: u64 = 0;
        loop {
            let count = match entry.read(&mut buffer) {
                Ok(0) => break,
                Ok(count) => count,
                Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                Err(error) => {
                    return Err(CoreError::payload_extract_failed(format!(
                        "failed reading zip entry {payload_name}: {error}"
                    )));
                }
            };
            let next = written.checked_add(count as u64).ok_or_else(|| {
                CoreError::payload_hash_mismatch(format!(
                    "payload file {payload_name} size overflow"
                ))
            })?;
            if next > expected_file.size {
                return Err(CoreError::payload_hash_mismatch(format!(
                    "payload file {payload_name} is larger than the expected {} bytes",
                    expected_file.size
                )));
            }
            actual_total = actual_total.checked_add(count as u64).ok_or_else(|| {
                CoreError::payload_extract_failed("payload extracted size overflow")
            })?;
            if actual_total > max_total_bytes {
                return Err(CoreError::payload_extract_failed(format!(
                    "payload extracted size exceeds the limit of {max_total_bytes} bytes"
                )));
            }
            output.write_all(&buffer[..count]).map_err(|error| {
                CoreError::payload_extract_failed(format!("failed writing {payload_name}: {error}"))
            })?;
            hasher.update(&buffer[..count]);
            written = next;
        }
        output.flush().map_err(|error| {
            CoreError::payload_extract_failed(format!("failed flushing {payload_name}: {error}"))
        })?;

        if written != expected_file.size {
            return Err(CoreError::payload_hash_mismatch(format!(
                "payload file {payload_name} size mismatch: expected {} bytes, extracted {written}",
                expected_file.size
            )));
        }
        let actual_sha256 = hex::encode(hasher.finalize());
        if !actual_sha256.eq_ignore_ascii_case(&expected_file.sha256) {
            return Err(CoreError::payload_hash_mismatch(format!(
                "payload file {payload_name} sha256 mismatch: expected {}, got {actual_sha256}",
                expected_file.sha256
            )));
        }
    }

    if extracted.len() != expected.len() {
        let mut missing: Vec<&str> = expected
            .keys()
            .copied()
            .filter(|name| !extracted.contains(*name))
            .collect();
        missing.sort_unstable();
        return Err(CoreError::payload_extract_failed(format!(
            "payload archive is missing required file(s): {}",
            missing.join(", ")
        )));
    }

    Ok(StagingDir { dir: staging_dir })
}

fn validate_relative_path(name: &str) -> CoreResult<()> {
    validate_path_components(name, false).map(|_| ())
}

fn validate_archive_entry_path(name: &str, is_dir: bool) -> CoreResult<String> {
    validate_path_components(name, is_dir)
}

fn validate_path_components(name: &str, allow_trailing_slash: bool) -> CoreResult<String> {
    let reason = if name.is_empty() {
        Some("empty path")
    } else if name.contains('\0') {
        Some("contains NUL byte")
    } else if name.contains('\\') {
        Some("contains backslash")
    } else if name.starts_with('/') {
        Some("is absolute")
    } else {
        None
    };
    if let Some(reason) = reason {
        return Err(CoreError::payload_unsafe_path(format!(
            "unsafe payload path {name:?}: {reason}"
        )));
    }

    let trimmed = if allow_trailing_slash {
        name.strip_suffix('/').unwrap_or(name)
    } else {
        name
    };
    if trimmed.is_empty() {
        return Err(CoreError::payload_unsafe_path(format!(
            "unsafe payload path {name:?}: empty path"
        )));
    }
    for segment in trimmed.split('/') {
        if let Some(reason) = crate::fsutil::relative_component_issue(segment) {
            return Err(CoreError::payload_unsafe_path(format!(
                "unsafe payload path {name:?}: {reason}"
            )));
        }
    }
    Ok(trimmed.to_string())
}

fn validate_entry_type(mode: Option<u32>, is_dir: bool, name: &str) -> CoreResult<()> {
    let Some(mode) = mode else {
        return Ok(());
    };
    let file_type = mode & 0o170000;
    let safe = match file_type {
        0 => true,
        0o100000 => !is_dir,
        0o040000 => is_dir,
        _ => false,
    };
    if safe {
        Ok(())
    } else {
        Err(CoreError::payload_unsafe_path(format!(
            "zip entry {name} has unsafe file type (mode {mode:o})"
        )))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn path_validation_accepts_safe_relative_paths() {
        assert_eq!(
            validate_path_components("alpha.bin", false).unwrap(),
            "alpha.bin"
        );
        assert_eq!(
            validate_path_components("dir/nested.bin", false).unwrap(),
            "dir/nested.bin"
        );
        assert_eq!(validate_path_components("dir/", true).unwrap(), "dir");
    }

    #[test]
    fn path_validation_rejects_unsafe_forms() {
        for name in [
            "",
            "/absolute",
            "../escape",
            "a/../b",
            "a/./b",
            "..",
            ".",
            "a\\b",
            "C:/evil.bin",
            "c:evil.bin",
            "a//b",
            "dir/",
            "a\0b",
            "dir/file:stream",
            "dir/CON",
            "dir/nul.txt",
            "dir/trailing.",
            "dir/trailing ",
            "dir/control\tchar",
            "dir/bad*name",
        ] {
            let error = validate_path_components(name, false).unwrap_err();
            assert_eq!(error.code(), "PAYLOAD_UNSAFE_PATH", "name={name:?}");
        }
        let error = validate_path_components("dir//", true).unwrap_err();
        assert_eq!(error.code(), "PAYLOAD_UNSAFE_PATH");
        let error = validate_path_components("/", true).unwrap_err();
        assert_eq!(error.code(), "PAYLOAD_UNSAFE_PATH");
    }

    #[test]
    fn entry_type_rejects_symlinks_and_special_files() {
        assert!(validate_entry_type(None, false, "a").is_ok());
        assert!(validate_entry_type(Some(0o100644), false, "a").is_ok());
        assert!(validate_entry_type(Some(0o040755), true, "d").is_ok());
        for mode in [0o120777, 0o010644, 0o020600, 0o060600, 0o140755] {
            let error = validate_entry_type(Some(mode), false, "x").unwrap_err();
            assert_eq!(error.code(), "PAYLOAD_UNSAFE_PATH");
        }
        let error = validate_entry_type(Some(0o120777), true, "link").unwrap_err();
        assert_eq!(error.code(), "PAYLOAD_UNSAFE_PATH");
    }
}
