use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};

use crate::error::{CoreError, CoreResult};
use crate::fsutil::{atomic_write_bytes, sha256_file};
use crate::types::is_sha256_hex;

const HASH_CACHE_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct HashCacheFile {
    schema_version: u32,
    #[serde(default)]
    entries: BTreeMap<String, CachedFileHash>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct CachedFileHash {
    size: u64,
    modified_ns: i64,
    sha256: String,
}

/// Persistent SHA-256 cache keyed by path, size and modification time.
///
/// Explicit archive verification runs on demand; caching lets unchanged multi-GB archives
/// avoid being re-read on every check while any write (new size or mtime) invalidates the entry.
pub struct HashCache {
    path: PathBuf,
    entries: BTreeMap<String, CachedFileHash>,
    dirty: bool,
}

impl HashCache {
    pub fn load(path: impl Into<PathBuf>) -> Self {
        let path = path.into();
        let entries: BTreeMap<String, CachedFileHash> = fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<HashCacheFile>(&bytes).ok())
            .filter(|file| file.schema_version == HASH_CACHE_SCHEMA_VERSION)
            .map(|file| {
                file.entries
                    .into_iter()
                    .filter(|(_, entry)| is_sha256_hex(&entry.sha256))
                    .collect()
            })
            .unwrap_or_default();
        Self {
            path,
            entries,
            dirty: false,
        }
    }

    /// Hash `path`, reusing a previously cached digest when size and mtime still match.
    pub fn hash_file(&mut self, path: &Path) -> CoreResult<String> {
        let Some(key) = path.to_str().map(str::to_string) else {
            return sha256_file(path);
        };
        let before = file_fingerprint(path)?;
        if let Some((size, modified_ns)) = before {
            if let Some(entry) = self.entries.get(&key) {
                if entry.size == size
                    && entry.modified_ns == modified_ns
                    && is_sha256_hex(&entry.sha256)
                {
                    return Ok(entry.sha256.clone());
                }
            }
        }
        let sha256 = sha256_file(path)?;
        if let Some((size, modified_ns)) = before {
            let unchanged = file_fingerprint(path).ok().flatten() == Some((size, modified_ns));
            if unchanged {
                let entry = CachedFileHash {
                    size,
                    modified_ns,
                    sha256: sha256.clone(),
                };
                if self.entries.get(&key) != Some(&entry) {
                    self.entries.insert(key, entry);
                    self.dirty = true;
                }
            }
        }
        Ok(sha256)
    }

    /// Persist the cache when new digests were recorded. Failures are non-fatal.
    pub fn save_if_dirty(&mut self) {
        if !self.dirty {
            return;
        }
        let file = HashCacheFile {
            schema_version: HASH_CACHE_SCHEMA_VERSION,
            entries: self.entries.clone(),
        };
        let result = serde_json::to_vec(&file)
            .map_err(|error| CoreError::internal(format!("serialize hash cache: {error}")))
            .and_then(|bytes| atomic_write_bytes(&self.path, &bytes));
        match result {
            Ok(()) => self.dirty = false,
            Err(error) => {
                tracing::warn!(
                    path = %self.path.display(),
                    error = %error,
                    "could not save hash cache"
                );
            }
        }
    }
}

fn file_fingerprint(path: &Path) -> CoreResult<Option<(u64, i64)>> {
    let metadata = fs::metadata(path).map_err(|error| CoreError::io(path.display(), error))?;
    let Ok(modified) = metadata.modified() else {
        return Ok(None);
    };
    let modified_ns = match modified.duration_since(UNIX_EPOCH) {
        Ok(duration) => i64::try_from(duration.as_nanos()).ok(),
        Err(error) => i64::try_from(error.duration().as_nanos())
            .ok()
            .and_then(i64::checked_neg),
    };
    Ok(modified_ns.map(|modified_ns| (metadata.len(), modified_ns)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::File;
    use std::io::Write;
    use std::time::Duration;

    use crate::fsutil::sha256_bytes;

    #[test]
    fn caches_digest_until_size_or_mtime_changes() {
        let temp = tempfile::tempdir().unwrap();
        let file_path = temp.path().join("sample.bin");
        fs::write(&file_path, b"original content").unwrap();
        let cache_path = temp.path().join("cache/hash-cache.json");
        let mut cache = HashCache::load(&cache_path);

        let original_hash = sha256_bytes(b"original content");
        assert_eq!(cache.hash_file(&file_path).unwrap(), original_hash);
        cache.save_if_dirty();
        assert!(cache_path.is_file());

        // Same size, restored mtime: cached digest is reused without re-reading.
        let original_mtime = fs::metadata(&file_path).unwrap().modified().unwrap();
        let mut file = File::options().write(true).open(&file_path).unwrap();
        file.write_all(b"tampered content").unwrap();
        file.set_modified(original_mtime).unwrap();
        drop(file);
        assert_eq!(cache.hash_file(&file_path).unwrap(), original_hash);

        // Any mtime change invalidates the cache entry.
        let mut cache = HashCache::load(&cache_path);
        let file = File::options().write(true).open(&file_path).unwrap();
        file.set_modified(original_mtime + Duration::from_secs(2))
            .unwrap();
        drop(file);
        assert_eq!(
            cache.hash_file(&file_path).unwrap(),
            sha256_bytes(b"tampered content")
        );
        assert!(cache.dirty);
    }

    #[test]
    fn invalid_or_old_cache_file_is_ignored() {
        let temp = tempfile::tempdir().unwrap();
        let cache_path = temp.path().join("hash-cache.json");
        fs::write(&cache_path, b"{not json").unwrap();
        let cache = HashCache::load(&cache_path);
        assert!(cache.entries.is_empty());

        fs::write(
            &cache_path,
            br#"{"schema_version":99,"entries":{"x":{"size":1,"modified_ns":2,"sha256":"abc"}}}"#,
        )
        .unwrap();
        let cache = HashCache::load(&cache_path);
        assert!(cache.entries.is_empty());
    }
}
