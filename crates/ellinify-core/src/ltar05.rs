use std::collections::{BTreeMap, HashMap, HashSet};
use std::fmt;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;

use flate2::read::ZlibDecoder;
use flate2::write::ZlibEncoder;
use flate2::Compression;

use crate::error::CoreError;

pub const MAGIC_LE: &[u8; 4] = b"LTAR";
pub const MAGIC_BE: &[u8; 4] = b"RATL";
pub const HEADER_SIZE: usize = 48;
pub const PATHS_OFFSET: usize = 48;
pub const FILE_ENTRY_SIZE: usize = 32;
pub const FOLDER_ENTRY_SIZE: usize = 16;
pub const MAX_CHUNK: usize = 65536;
pub const CHUNK_PAD: u8 = 0x58;
pub const SUPPORTED_VERSION: u32 = 3;

const MAX_TABLE_COUNT: u32 = 5_000_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LtarError {
    detail: String,
}

impl LtarError {
    pub fn new(detail: impl Into<String>) -> Self {
        Self {
            detail: detail.into(),
        }
    }

    pub fn detail(&self) -> &str {
        &self.detail
    }
}

impl fmt::Display for LtarError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.detail)
    }
}

impl std::error::Error for LtarError {}

impl From<LtarError> for CoreError {
    fn from(error: LtarError) -> Self {
        CoreError::archive_mode_unavailable(error.detail)
    }
}

pub type LtarResult<T> = Result<T, LtarError>;

fn bad<T>(detail: impl Into<String>) -> LtarResult<T> {
    Err(LtarError::new(detail))
}

fn read_u32(buf: &[u8], pos: usize, big_endian: bool) -> u32 {
    let mut bytes = [0_u8; 4];
    bytes.copy_from_slice(&buf[pos..pos + 4]);
    if big_endian {
        u32::from_be_bytes(bytes)
    } else {
        u32::from_le_bytes(bytes)
    }
}

fn read_i32(buf: &[u8], pos: usize, big_endian: bool) -> i32 {
    let mut bytes = [0_u8; 4];
    bytes.copy_from_slice(&buf[pos..pos + 4]);
    if big_endian {
        i32::from_be_bytes(bytes)
    } else {
        i32::from_le_bytes(bytes)
    }
}

fn read_u64(buf: &[u8], pos: usize, big_endian: bool) -> u64 {
    let mut bytes = [0_u8; 8];
    bytes.copy_from_slice(&buf[pos..pos + 8]);
    if big_endian {
        u64::from_be_bytes(bytes)
    } else {
        u64::from_le_bytes(bytes)
    }
}

fn read_i64(buf: &[u8], pos: usize, big_endian: bool) -> i64 {
    let mut bytes = [0_u8; 8];
    bytes.copy_from_slice(&buf[pos..pos + 8]);
    if big_endian {
        i64::from_be_bytes(bytes)
    } else {
        i64::from_le_bytes(bytes)
    }
}

fn push_u32(out: &mut Vec<u8>, value: u32, big_endian: bool) {
    if big_endian {
        out.extend_from_slice(&value.to_be_bytes());
    } else {
        out.extend_from_slice(&value.to_le_bytes());
    }
}

fn push_u64(out: &mut Vec<u8>, value: u64, big_endian: bool) {
    if big_endian {
        out.extend_from_slice(&value.to_be_bytes());
    } else {
        out.extend_from_slice(&value.to_le_bytes());
    }
}

fn push_i32(out: &mut Vec<u8>, value: i32, big_endian: bool) {
    if big_endian {
        out.extend_from_slice(&value.to_be_bytes());
    } else {
        out.extend_from_slice(&value.to_le_bytes());
    }
}

fn to_i32(value: u64, what: &str) -> LtarResult<i32> {
    i32::try_from(value).map_err(|_| LtarError::new(format!("{what} does not fit in i32: {value}")))
}

// ---------------------------------------------------------------------------
// chunk stream codec
// ---------------------------------------------------------------------------

pub fn decode_chunks(raw: &[u8], size: u64, big_endian: bool) -> LtarResult<Vec<u8>> {
    if size == 0 {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    let mut pos = 0_usize;
    let mut read = 0_u64;
    while read < size {
        let header_end = pos
            .checked_add(8)
            .ok_or_else(|| LtarError::new("chunk header position overflows"))?;
        if header_end > raw.len() {
            return bad(format!(
                "truncated chunk header at {pos} (need {size} bytes, got {read})"
            ));
        }
        let csize = read_i32(raw, pos, big_endian);
        let usize_value = read_i32(raw, pos + 4, big_endian);
        pos = header_end;
        if csize < 0
            || usize_value < 0
            || csize as usize > MAX_CHUNK
            || usize_value as usize > MAX_CHUNK
        {
            return bad(format!(
                "invalid chunk header csize={csize} usize={usize_value}"
            ));
        }
        let csize = csize as usize;
        let usize_value = usize_value as usize;
        if usize_value == 0 {
            return bad(format!("invalid zero-size chunk at {pos}"));
        }
        let next_read = read
            .checked_add(usize_value as u64)
            .ok_or_else(|| LtarError::new("decoded chunk size overflows"))?;
        if next_read > size {
            return bad(format!(
                "chunk sizes exceed declared stream size {size} (got at least {next_read})"
            ));
        }
        let data_end = pos
            .checked_add(csize)
            .ok_or_else(|| LtarError::new("chunk data position overflows"))?;
        if data_end > raw.len() {
            return bad(format!(
                "chunk data overruns stream: pos={pos} csize={csize} len={}",
                raw.len()
            ));
        }
        let chunk = &raw[pos..data_end];
        pos = data_end;
        if csize >= usize_value {
            if csize != usize_value {
                return bad(format!("raw chunk csize {csize} != usize {usize_value}"));
            }
            out.extend_from_slice(chunk);
        } else {
            let mut decoder = ZlibDecoder::new(chunk).take(usize_value as u64 + 1);
            let mut decoded = Vec::new();
            decoder
                .read_to_end(&mut decoded)
                .map_err(|error| LtarError::new(format!("zlib decompress failed: {error}")))?;
            if decoded.len() > usize_value {
                return bad(format!(
                    "chunk decompressed beyond declared size {usize_value}"
                ));
            }
            if decoded.len() != usize_value {
                return bad(format!(
                    "chunk decompressed to {} bytes, expected {usize_value}",
                    decoded.len()
                ));
            }
            out.extend_from_slice(&decoded);
        }
        let padding = (4 - (pos % 4)) % 4;
        let padded_end = pos
            .checked_add(padding)
            .ok_or_else(|| LtarError::new("chunk padding position overflows"))?;
        if padded_end > raw.len() {
            return bad(format!("truncated chunk padding at {pos}"));
        }
        pos = padded_end;
        read = next_read;
    }
    if pos != raw.len() {
        return bad(format!(
            "chunk stream has {} trailing bytes",
            raw.len() - pos
        ));
    }
    if out.len() as u64 != size {
        return bad(format!(
            "decoded size {} != declared size {size}",
            out.len()
        ));
    }
    Ok(out)
}

fn zlib_compress(chunk: &[u8], level: u32) -> LtarResult<Vec<u8>> {
    if level > 9 {
        return bad(format!("unsupported zlib level {level}"));
    }
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::new(level));
    encoder
        .write_all(chunk)
        .map_err(|error| LtarError::new(format!("zlib compress failed: {error}")))?;
    encoder
        .finish()
        .map_err(|error| LtarError::new(format!("zlib compress failed: {error}")))
}

pub fn encode_chunks(data: &[u8], big_endian: bool, level: u32) -> LtarResult<Vec<u8>> {
    let mut out = Vec::new();
    for chunk in data.chunks(MAX_CHUNK) {
        let usize_value = chunk.len();
        let compressed = zlib_compress(chunk, level)?;
        let (csize, payload): (usize, &[u8]) = if compressed.len() >= usize_value {
            (usize_value, chunk)
        } else {
            (compressed.len(), &compressed)
        };
        push_i32(&mut out, csize as i32, big_endian);
        push_i32(&mut out, usize_value as i32, big_endian);
        out.extend_from_slice(payload);
        let pad = (4 - (out.len() % 4)) % 4;
        out.extend(std::iter::repeat_n(CHUNK_PAD, pad));
    }
    Ok(out)
}

pub fn encode_stream(data: &[u8]) -> LtarResult<Vec<u8>> {
    encode_chunks(data, false, 9)
}

// ---------------------------------------------------------------------------
// full archive model
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LtarFileEntry {
    pub name: String,
    pub name_offset: u32,
    pub offset: u64,
    pub compressed_size: u64,
    pub size: u64,
    pub flags: u32,
    pub raw: Option<Vec<u8>>,
    pub data: Option<Vec<u8>>,
    pub folder: String,
    pub index: usize,
}

impl LtarFileEntry {
    pub fn path(&self) -> String {
        if self.folder.is_empty() {
            self.name.clone()
        } else {
            format!("{}\\{}", self.folder, self.name)
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LtarFolderEntry {
    pub name: String,
    pub name_offset: u32,
    pub child_index: i32,
    pub next_sibling_index: i32,
    pub file_count: i32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LtarArchive {
    pub version: u32,
    pub big_endian: bool,
    pub unk14: i32,
    pub reserved24: Vec<u8>,
    pub path_table: Vec<u8>,
    pub files: Vec<LtarFileEntry>,
    pub folders: Vec<LtarFolderEntry>,
}

fn resolve_name(path_table: &[u8], offset: i32, what: &str) -> LtarResult<String> {
    if offset < 0 || offset as usize >= path_table.len().max(1) {
        return bad(format!(
            "{what}: name offset {offset} outside path table ({} bytes)",
            path_table.len()
        ));
    }
    if path_table.is_empty() {
        return Ok(String::new());
    }
    let start = offset as usize;
    let Some(end_relative) = path_table[start..].iter().position(|byte| *byte == 0) else {
        return bad(format!("{what}: unterminated name at {offset}"));
    };
    let end = start + end_relative;
    Ok(String::from_utf8_lossy(&path_table[start..end]).into_owned())
}

fn assign_paths(archive: &mut LtarArchive) -> LtarResult<()> {
    if archive.folders.is_empty() {
        if !archive.files.is_empty() {
            return bad("archive has files but no folders");
        }
        return Ok(());
    }
    fn dfs(
        archive: &mut LtarArchive,
        index: i32,
        cursor: &mut usize,
        visited: &mut [bool],
        visited_count: &mut usize,
    ) -> LtarResult<()> {
        if index < 0 || index as usize >= archive.folders.len() {
            return bad(format!("folder index {index} out of range"));
        }
        let index_usize = index as usize;
        if visited[index_usize] {
            return bad(format!("folder cycle at index {index}"));
        }
        visited[index_usize] = true;
        *visited_count += 1;
        let folder = archive.folders[index_usize].clone();
        if folder.file_count < 0 {
            return bad(format!("folder {index}: negative file_count"));
        }
        let file_count = folder.file_count as usize;
        if *cursor + file_count > archive.files.len() {
            return bad(format!("folder {index}: file_count overruns file table"));
        }
        for entry in &mut archive.files[*cursor..*cursor + file_count] {
            entry.folder = folder.name.clone();
        }
        *cursor += file_count;
        let mut child = folder.child_index;
        while child != -1 {
            if child < 0 || child as usize >= archive.folders.len() {
                return bad(format!("folder {index}: bad child index {child}"));
            }
            dfs(archive, child, cursor, visited, visited_count)?;
            child = archive.folders[child as usize].next_sibling_index;
        }
        Ok(())
    }
    let mut visited = vec![false; archive.folders.len()];
    let mut cursor = 0_usize;
    let mut visited_count = 0_usize;
    dfs(archive, 0, &mut cursor, &mut visited, &mut visited_count)?;
    if cursor != archive.files.len() {
        return bad(format!(
            "folder tree accounts for {cursor} files but file_count is {}",
            archive.files.len()
        ));
    }
    if visited_count != archive.folders.len() {
        return bad(format!(
            "folder tree visits {visited_count} of {} folders",
            archive.folders.len()
        ));
    }
    for (index, entry) in archive.files.iter_mut().enumerate() {
        entry.index = index;
    }
    Ok(())
}

pub fn read_archive_bytes(buf: &[u8], load_data: bool) -> LtarResult<LtarArchive> {
    if buf.len() < HEADER_SIZE {
        return bad(format!("archive too short ({} bytes)", buf.len()));
    }
    let magic = &buf[..4];
    let big_endian = if magic == MAGIC_LE {
        false
    } else if magic == MAGIC_BE {
        true
    } else {
        return bad(format!("bad magic {magic:?} (expected LTAR)"));
    };
    let version = read_i32(buf, 4, big_endian);
    let paths_size = read_i32(buf, 8, big_endian);
    let folder_count = read_i32(buf, 12, big_endian);
    let file_count = read_i32(buf, 16, big_endian);
    let unk14 = read_i32(buf, 20, big_endian);
    if version != SUPPORTED_VERSION as i32 {
        return bad(format!(
            "unsupported LTAR version {version} (only v{SUPPORTED_VERSION} supported)"
        ));
    }
    if paths_size < 0 || folder_count < 0 || file_count < 0 {
        return bad(format!(
            "negative header field: paths={paths_size} folders={folder_count} files={file_count}"
        ));
    }
    let reserved = buf[0x18..0x30].to_vec();
    let paths_size = paths_size as usize;
    let file_count = file_count as usize;
    let folder_count = folder_count as usize;

    let tables_start = HEADER_SIZE
        .checked_add(paths_size)
        .ok_or_else(|| LtarError::new("path table size overflows"))?;
    let files_end = file_count
        .checked_mul(FILE_ENTRY_SIZE)
        .and_then(|size| tables_start.checked_add(size))
        .ok_or_else(|| LtarError::new("file table size overflows"))?;
    let folders_end = folder_count
        .checked_mul(FOLDER_ENTRY_SIZE)
        .and_then(|size| files_end.checked_add(size))
        .ok_or_else(|| LtarError::new("folder table size overflows"))?;
    if folders_end > buf.len() {
        return bad(format!(
            "tables end {folders_end} exceeds archive size {}",
            buf.len()
        ));
    }
    let path_table = buf[PATHS_OFFSET..tables_start].to_vec();
    let mut archive = LtarArchive {
        version: version as u32,
        big_endian,
        unk14,
        reserved24: reserved,
        path_table: path_table.clone(),
        files: Vec::with_capacity(file_count),
        folders: Vec::with_capacity(folder_count),
    };
    let mut pos = tables_start;
    for index in 0..file_count {
        let name_offset = read_i32(buf, pos, big_endian);
        let offset = read_i64(buf, pos + 4, big_endian);
        let compressed_size = read_i64(buf, pos + 12, big_endian);
        let size = read_i64(buf, pos + 20, big_endian);
        let flags = read_i32(buf, pos + 28, big_endian);
        pos += FILE_ENTRY_SIZE;
        if offset < 0 || compressed_size < 0 || size < 0 {
            return bad(format!("file entry {index}: negative offset/size"));
        }
        let offset = offset as u64;
        let compressed_size = compressed_size as u64;
        let size = size as u64;
        let end = offset
            .checked_add(compressed_size)
            .ok_or_else(|| LtarError::new(format!("file entry {index}: offset overflow")))?;
        if end > buf.len() as u64 {
            return bad(format!(
                "file entry {index}: offset {offset}+csize {compressed_size} exceeds archive size {}",
                buf.len()
            ));
        }
        if compressed_size > 0 && offset < folders_end as u64 {
            return bad(format!(
                "file entry {index}: data offset {offset} overlaps archive tables ending at {folders_end}"
            ));
        }
        if size > 0 && compressed_size == 0 {
            return bad(format!(
                "file entry {index}: size {size} but compressed_size 0"
            ));
        }
        let raw = buf[offset as usize..end as usize].to_vec();
        let data = if load_data {
            if size > 0 {
                Some(decode_chunks(&raw, size, big_endian)?)
            } else {
                Some(Vec::new())
            }
        } else {
            None
        };
        let name = resolve_name(&path_table, name_offset, &format!("file entry {index}"))?;
        archive.files.push(LtarFileEntry {
            name,
            name_offset: name_offset as u32,
            offset,
            compressed_size,
            size,
            flags: flags as u32,
            raw: Some(raw),
            data,
            folder: String::new(),
            index,
        });
    }
    for index in 0..folder_count {
        let name_offset = read_i32(buf, pos, big_endian);
        let child_index = read_i32(buf, pos + 4, big_endian);
        let next_sibling_index = read_i32(buf, pos + 8, big_endian);
        let file_count = read_i32(buf, pos + 12, big_endian);
        pos += FOLDER_ENTRY_SIZE;
        let name = resolve_name(&path_table, name_offset, &format!("folder entry {index}"))?;
        archive.folders.push(LtarFolderEntry {
            name,
            name_offset: name_offset as u32,
            child_index,
            next_sibling_index,
            file_count,
        });
    }
    assign_paths(&mut archive)?;
    Ok(archive)
}

pub fn read_archive_file(path: impl AsRef<Path>, load_data: bool) -> LtarResult<LtarArchive> {
    let path = path.as_ref();
    let bytes = std::fs::read(path)
        .map_err(|error| LtarError::new(format!("cannot read {}: {error}", path.display())))?;
    read_archive_bytes(&bytes, load_data)
}

pub fn entry_bytes(entry: &LtarFileEntry, big_endian: bool) -> LtarResult<Vec<u8>> {
    if let Some(data) = &entry.data {
        return Ok(data.clone());
    }
    let Some(raw) = &entry.raw else {
        return bad(format!("file {:?}: no data", entry.path()));
    };
    decode_chunks(raw, entry.size, big_endian)
}

pub fn write_archive_bytes(
    archive: &mut LtarArchive,
    recompress_all: bool,
    level: u32,
) -> LtarResult<Vec<u8>> {
    let big_endian = archive.big_endian;
    let paths_size = to_i32(archive.path_table.len() as u64, "paths_size")?;
    let folder_count = to_i32(archive.folders.len() as u64, "folder_count")?;
    let file_count = to_i32(archive.files.len() as u64, "file_count")?;
    let header_size = HEADER_SIZE as u64;
    let data_start = header_size
        .checked_add(archive.path_table.len() as u64)
        .and_then(|value| value.checked_add(archive.files.len() as u64 * FILE_ENTRY_SIZE as u64))
        .and_then(|value| {
            value.checked_add(archive.folders.len() as u64 * FOLDER_ENTRY_SIZE as u64)
        })
        .ok_or_else(|| LtarError::new("archive layout overflows"))?;

    let mut streams: Vec<Vec<u8>> = Vec::with_capacity(archive.files.len());
    let mut sizes: Vec<u64> = Vec::with_capacity(archive.files.len());
    let mut offsets: Vec<u64> = Vec::with_capacity(archive.files.len());
    let mut pos = data_start;
    for entry in &archive.files {
        let (raw, size) = if let Some(data) = &entry.data {
            let size = data.len() as u64;
            let reuse = !recompress_all
                && entry
                    .raw
                    .as_ref()
                    .is_some_and(|raw| raw.len() as u64 == entry.compressed_size)
                && size == entry.size;
            let raw = if reuse {
                match &entry.raw {
                    Some(raw) => raw.clone(),
                    None => encode_chunks(data, big_endian, level)?,
                }
            } else {
                encode_chunks(data, big_endian, level)?
            };
            (raw, size)
        } else {
            let Some(raw) = &entry.raw else {
                return bad(format!(
                    "file {:?}: neither data nor raw stream available",
                    entry.name
                ));
            };
            (raw.clone(), entry.size)
        };
        offsets.push(pos);
        sizes.push(size);
        pos = pos
            .checked_add(raw.len() as u64)
            .ok_or_else(|| LtarError::new("archive data size overflows"))?;
        streams.push(raw);
    }
    let total_size = pos;
    let mut out = Vec::new();
    let magic: &[u8; 4] = if big_endian { MAGIC_BE } else { MAGIC_LE };
    out.extend_from_slice(magic);
    push_i32(&mut out, archive.version as i32, big_endian);
    push_i32(&mut out, paths_size, big_endian);
    push_i32(&mut out, folder_count, big_endian);
    push_i32(&mut out, file_count, big_endian);
    push_i32(&mut out, archive.unk14, big_endian);
    if archive.reserved24.len() == 24 {
        out.extend_from_slice(&archive.reserved24);
    } else {
        out.extend(std::iter::repeat_n(0_u8, 24));
    }
    out.extend_from_slice(&archive.path_table);
    for (index, entry) in archive.files.iter().enumerate() {
        push_u32(&mut out, entry.name_offset, big_endian);
        push_u64(&mut out, offsets[index], big_endian);
        push_u64(&mut out, streams[index].len() as u64, big_endian);
        push_u64(&mut out, sizes[index], big_endian);
        push_u32(&mut out, entry.flags, big_endian);
    }
    for folder in &archive.folders {
        let name_offset = to_i32(folder.name_offset as u64, "folder name_offset")?;
        push_i32(&mut out, name_offset, big_endian);
        push_i32(&mut out, folder.child_index, big_endian);
        push_i32(&mut out, folder.next_sibling_index, big_endian);
        push_i32(&mut out, folder.file_count, big_endian);
    }
    for stream in &streams {
        out.extend_from_slice(stream);
    }
    if out.len() as u64 != total_size {
        return bad(format!(
            "writer produced {} bytes, expected {total_size}",
            out.len()
        ));
    }
    for (index, entry) in archive.files.iter_mut().enumerate() {
        entry.offset = offsets[index];
        entry.compressed_size = streams[index].len() as u64;
        entry.size = sizes[index];
        entry.raw = Some(streams[index].clone());
    }
    Ok(out)
}

struct BuildNode {
    name: String,
    files: Vec<(String, Vec<u8>, u32)>,
    children: Vec<(String, BuildNode)>,
}

impl BuildNode {
    fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            files: Vec::new(),
            children: Vec::new(),
        }
    }
}

fn normalize_archive_path(path: &str) -> LtarResult<String> {
    let replaced = path.replace('/', "\\");
    let trimmed = replaced.trim_matches('\\');
    let parts: Vec<&str> = trimmed
        .split('\\')
        .filter(|part| !part.is_empty())
        .collect();
    if parts.is_empty() || parts.iter().any(|part| *part == "." || *part == "..") {
        return bad(format!("invalid archive path {path:?}"));
    }
    Ok(parts.join("\\"))
}

fn insert_build_entry(
    node: &mut BuildNode,
    parts: &[&str],
    file_name: String,
    data: Vec<u8>,
    flags: u32,
) {
    let mut current = node;
    for index in 0..parts.len().saturating_sub(1) {
        let key = parts[index].to_lowercase();
        let position = current
            .children
            .iter()
            .position(|(existing, _)| *existing == key);
        match position {
            Some(position) => {
                current = &mut current.children[position].1;
            }
            None => {
                let child_name = parts[..=index].join("\\");
                current.children.push((key, BuildNode::new(child_name)));
                let last = current.children.len() - 1;
                current = &mut current.children[last].1;
            }
        }
    }
    current.files.push((file_name, data, flags));
}

fn build_add_name(
    name: &str,
    path_table: &mut Vec<u8>,
    name_offsets: &mut HashMap<String, u32>,
) -> u32 {
    if let Some(offset) = name_offsets.get(name) {
        return *offset;
    }
    let offset = path_table.len() as u32;
    name_offsets.insert(name.to_string(), offset);
    path_table.extend_from_slice(name.as_bytes());
    path_table.push(0);
    let pad = (4 - (path_table.len() % 4)) % 4;
    path_table.extend(std::iter::repeat_n(0_u8, pad));
    offset
}

fn build_write_names(
    node: &BuildNode,
    path_table: &mut Vec<u8>,
    name_offsets: &mut HashMap<String, u32>,
) {
    build_add_name(&node.name, path_table, name_offsets);
    for (file_name, _, _) in &node.files {
        build_add_name(file_name, path_table, name_offsets);
    }
    for (_, child) in &node.children {
        build_write_names(child, path_table, name_offsets);
    }
}

fn build_add_folder(
    node: &BuildNode,
    name_offsets: &HashMap<String, u32>,
    folders: &mut Vec<LtarFolderEntry>,
) -> LtarResult<usize> {
    let index = folders.len();
    let name_offset = *name_offsets.get(&node.name).ok_or_else(|| {
        LtarError::new(format!("internal: missing name offset for {:?}", node.name))
    })?;
    folders.push(LtarFolderEntry {
        name: node.name.clone(),
        name_offset,
        child_index: -1,
        next_sibling_index: -1,
        file_count: node.files.len() as i32,
    });
    let mut child_ids = Vec::new();
    for (_, child) in &node.children {
        child_ids.push(build_add_folder(child, name_offsets, folders)?);
    }
    if let Some(first) = child_ids.first() {
        folders[index].child_index = *first as i32;
        for pair in child_ids.windows(2) {
            folders[pair[0]].next_sibling_index = pair[1] as i32;
        }
    }
    Ok(index)
}

fn build_collect_files(
    node: &BuildNode,
    name_offsets: &HashMap<String, u32>,
    files: &mut Vec<LtarFileEntry>,
) -> LtarResult<()> {
    for (file_name, data, flags) in &node.files {
        let name_offset = *name_offsets.get(file_name).ok_or_else(|| {
            LtarError::new(format!("internal: missing name offset for {file_name:?}"))
        })?;
        files.push(LtarFileEntry {
            name: file_name.clone(),
            name_offset,
            offset: 0,
            compressed_size: 0,
            size: data.len() as u64,
            flags: *flags,
            raw: None,
            data: Some(data.clone()),
            folder: String::new(),
            index: 0,
        });
    }
    for (_, child) in &node.children {
        build_collect_files(child, name_offsets, files)?;
    }
    Ok(())
}

pub fn build_archive_with_flags(entries: &[(String, Vec<u8>, u32)]) -> LtarResult<LtarArchive> {
    let mut root = BuildNode::new("");
    let mut seen_paths = HashSet::new();
    for (path, data, flags) in entries {
        let normalized = normalize_archive_path(path)?;
        let lower = normalized.to_lowercase();
        if !seen_paths.insert(lower) {
            return bad(format!("duplicate archive path {normalized:?}"));
        }
        let parts: Vec<&str> = normalized.split('\\').collect();
        let file_name = parts[parts.len() - 1].to_string();
        insert_build_entry(&mut root, &parts, file_name, data.clone(), *flags);
    }

    let mut path_table = Vec::new();
    let mut name_offsets = HashMap::new();
    build_write_names(&root, &mut path_table, &mut name_offsets);

    let mut folders = Vec::new();
    build_add_folder(&root, &name_offsets, &mut folders)?;

    let mut files = Vec::new();
    build_collect_files(&root, &name_offsets, &mut files)?;

    let mut archive = LtarArchive {
        version: SUPPORTED_VERSION,
        big_endian: false,
        unk14: 1,
        reserved24: vec![0_u8; 24],
        path_table,
        files,
        folders,
    };
    assign_paths(&mut archive)?;
    Ok(archive)
}

pub fn build_archive_bytes(entries: &[(String, Vec<u8>)]) -> LtarResult<Vec<u8>> {
    let with_flags: Vec<(String, Vec<u8>, u32)> = entries
        .iter()
        .map(|(path, data)| (path.clone(), data.clone(), 9))
        .collect();
    let mut archive = build_archive_with_flags(&with_flags)?;
    write_archive_bytes(&mut archive, false, 9)
}

fn normalize_query(target: &str) -> String {
    target.replace('/', "\\").trim_matches('\\').to_lowercase()
}

pub fn find_entries<'a>(
    archive: &'a LtarArchive,
    target: &str,
    substring: bool,
) -> Vec<&'a LtarFileEntry> {
    let query = normalize_query(target);
    if !substring {
        let exact: Vec<&LtarFileEntry> = archive
            .files
            .iter()
            .filter(|entry| entry.path().to_lowercase() == query)
            .collect();
        if !exact.is_empty() {
            return exact;
        }
    }
    if !query.contains('\\') {
        let base: Vec<&LtarFileEntry> = archive
            .files
            .iter()
            .filter(|entry| entry.name.to_lowercase() == query)
            .collect();
        if !base.is_empty() {
            return base;
        }
    }
    if substring {
        return archive
            .files
            .iter()
            .filter(|entry| entry.path().to_lowercase().contains(&query))
            .collect();
    }
    Vec::new()
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReplaceReport {
    pub target: String,
    pub path: String,
    pub old_size: u64,
    pub old_compressed_size: u64,
    pub old_offset: u64,
    pub new_size: u64,
}

pub fn replace_entries(
    archive: &mut LtarArchive,
    specs: &[(String, Vec<u8>)],
) -> LtarResult<Vec<ReplaceReport>> {
    let mut report = Vec::new();
    let mut replaced = HashSet::new();
    for (target, new_data) in specs {
        let matches: Vec<usize> = find_entries(archive, target, false)
            .iter()
            .map(|entry| entry.index)
            .collect();
        if matches.is_empty() {
            return bad(format!("target {target:?} not found in archive"));
        }
        if matches.len() > 1 {
            let paths: Vec<String> = matches
                .iter()
                .map(|index| archive.files[*index].path())
                .collect();
            return bad(format!(
                "target {target:?} is ambiguous: {}",
                paths.join(", ")
            ));
        }
        let index = matches[0];
        if !replaced.insert(index) {
            return bad(format!(
                "target {target:?} matches {:?} which was already replaced",
                archive.files[index].path()
            ));
        }
        let entry = &mut archive.files[index];
        let old_size = entry.size;
        let old_compressed_size = entry.compressed_size;
        let old_offset = entry.offset;
        entry.data = Some(new_data.clone());
        entry.size = new_data.len() as u64;
        entry.raw = None;
        report.push(ReplaceReport {
            target: target.clone(),
            path: entry.path(),
            old_size,
            old_compressed_size,
            old_offset,
            new_size: new_data.len() as u64,
        });
    }
    Ok(report)
}

// ---------------------------------------------------------------------------
// streaming table reader / patcher (install.py archive mode)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LtarTableFile {
    pub name: String,
    pub name_offset: u32,
    pub offset: u64,
    pub compressed_size: u64,
    pub size: u64,
    pub flags: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LtarTableFolder {
    pub name: String,
    pub child_index: i32,
    pub next_sibling_index: i32,
    pub file_count: i32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LtarTableEntry {
    pub index: usize,
    pub folder_index: usize,
    pub folder: String,
    pub name: String,
    pub path: String,
    pub name_offset: u32,
    pub offset: u64,
    pub compressed_size: u64,
    pub size: u64,
    pub flags: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LtarTables {
    pub header: Vec<u8>,
    pub paths: Vec<u8>,
    pub files: Vec<LtarTableFile>,
    pub folders: Vec<LtarTableFolder>,
    pub folder_blob: Vec<u8>,
    pub entries: Vec<LtarTableEntry>,
    pub paths_size: u32,
    pub file_count: u32,
    pub folder_count: u32,
    pub file_size: u64,
}

fn header_counts(header: &[u8], file_size: u64) -> LtarResult<(u32, u32, u32)> {
    if header.len() < HEADER_SIZE {
        return bad("file too small for an LTAR header");
    }
    let magic = &header[..4];
    if magic == MAGIC_BE {
        return bad("big-endian (RATL) archive not supported");
    }
    if magic != MAGIC_LE {
        return bad(format!("bad magic {magic:?} (not an LTAR archive)"));
    }
    let version = read_u32(header, 4, false);
    let paths_size = read_u32(header, 8, false);
    let folder_count = read_u32(header, 12, false);
    let file_count = read_u32(header, 16, false);
    if version != SUPPORTED_VERSION {
        return bad(format!(
            "unsupported LTAR version {version} (only v{SUPPORTED_VERSION} zlib, .arch05, is supported)"
        ));
    }
    if paths_size as u64 > file_size
        || file_count > MAX_TABLE_COUNT
        || folder_count > MAX_TABLE_COUNT
    {
        return bad("header counts are implausible (corrupt archive?)");
    }
    let table_len = (file_count as u64) * (FILE_ENTRY_SIZE as u64)
        + (folder_count as u64) * (FOLDER_ENTRY_SIZE as u64);
    let end = (HEADER_SIZE as u64)
        .checked_add(paths_size as u64)
        .and_then(|value| value.checked_add(table_len))
        .ok_or_else(|| LtarError::new("archive table layout overflows"))?;
    if end > file_size {
        return bad("truncated file/folder tables");
    }
    Ok((paths_size, folder_count, file_count))
}

fn parse_tables_parts(
    header: &[u8],
    paths: &[u8],
    raw_tables: &[u8],
    file_size: u64,
) -> LtarResult<LtarTables> {
    let (paths_size, folder_count, file_count) = header_counts(header, file_size)?;
    let table_len =
        (file_count as usize) * FILE_ENTRY_SIZE + (folder_count as usize) * FOLDER_ENTRY_SIZE;
    if raw_tables.len() != table_len {
        return bad("truncated file/folder tables");
    }
    let cstr = |offset: u32| -> LtarResult<String> {
        if offset as usize >= paths.len().max(1) {
            return bad("name offset out of range");
        }
        if paths.is_empty() {
            return Ok(String::new());
        }
        let start = offset as usize;
        let Some(end_relative) = paths[start..].iter().position(|byte| *byte == 0) else {
            return bad("unterminated name in path table");
        };
        let end = start + end_relative;
        Ok(String::from_utf8_lossy(&paths[start..end]).into_owned())
    };

    let mut pos = 0_usize;
    let mut files = Vec::with_capacity(file_count as usize);
    for _ in 0..file_count {
        let name_offset = read_u32(raw_tables, pos, false);
        let offset = read_u64(raw_tables, pos + 4, false);
        let compressed_size = read_u64(raw_tables, pos + 12, false);
        let size = read_u64(raw_tables, pos + 20, false);
        let flags = read_u32(raw_tables, pos + 28, false);
        pos += FILE_ENTRY_SIZE;
        files.push(LtarTableFile {
            name: cstr(name_offset)?,
            name_offset,
            offset,
            compressed_size,
            size,
            flags,
        });
    }
    let mut folders = Vec::with_capacity(folder_count as usize);
    for _ in 0..folder_count {
        let name_offset = read_u32(raw_tables, pos, false);
        let child_index = read_i32(raw_tables, pos + 4, false);
        let next_sibling_index = read_i32(raw_tables, pos + 8, false);
        let file_count = read_i32(raw_tables, pos + 12, false);
        pos += FOLDER_ENTRY_SIZE;
        folders.push(LtarTableFolder {
            name: cstr(name_offset)?,
            child_index,
            next_sibling_index,
            file_count,
        });
    }
    let folder_blob = raw_tables[file_count as usize * FILE_ENTRY_SIZE..].to_vec();
    let data_start = (HEADER_SIZE as u64)
        .checked_add(paths_size as u64)
        .and_then(|value| value.checked_add(table_len as u64))
        .ok_or_else(|| LtarError::new("archive table layout overflows"))?;

    let mut entries = Vec::with_capacity(file_count as usize);
    let mut file_index = 0_usize;
    for (folder_index, folder) in folders.iter().enumerate() {
        if folder.file_count < 0 {
            return bad(format!("folder {folder_index}: negative file_count"));
        }
        for _ in 0..folder.file_count {
            let Some(file) = files.get(file_index) else {
                return bad("folder file counts exceed file_count");
            };
            let path = if folder.name.is_empty() {
                file.name.clone()
            } else {
                format!("{}\\{}", folder.name, file.name)
            };
            entries.push(LtarTableEntry {
                index: file_index,
                folder_index,
                folder: folder.name.clone(),
                name: file.name.clone(),
                path,
                name_offset: file.name_offset,
                offset: file.offset,
                compressed_size: file.compressed_size,
                size: file.size,
                flags: file.flags,
            });
            file_index += 1;
        }
    }
    if file_index != file_count as usize {
        return bad(format!(
            "folder file counts ({file_index}) != file_count ({file_count})"
        ));
    }
    for entry in &entries {
        if entry.size > 0 && entry.compressed_size == 0 {
            return bad(format!(
                "entry {:?} has size but no compressed data",
                entry.path
            ));
        }
        if entry.compressed_size > 0 {
            let end = entry
                .offset
                .checked_add(entry.compressed_size)
                .ok_or_else(|| LtarError::new(format!("entry {:?} offset overflow", entry.path)))?;
            if entry.offset < data_start || end > file_size {
                return bad(format!(
                    "entry {:?} data range outside file or overlaps archive tables",
                    entry.path
                ));
            }
        }
    }
    Ok(LtarTables {
        header: header[..HEADER_SIZE].to_vec(),
        paths: paths.to_vec(),
        files,
        folders,
        folder_blob,
        entries,
        paths_size,
        file_count,
        folder_count,
        file_size,
    })
}

pub fn read_tables_bytes(buf: &[u8]) -> LtarResult<LtarTables> {
    if buf.len() < HEADER_SIZE {
        return bad("file too small for an LTAR header");
    }
    let header = &buf[..HEADER_SIZE];
    let (paths_size, folder_count, file_count) = header_counts(header, buf.len() as u64)?;
    let paths_start = HEADER_SIZE;
    let paths_end = paths_start + paths_size as usize;
    let table_len =
        file_count as usize * FILE_ENTRY_SIZE + folder_count as usize * FOLDER_ENTRY_SIZE;
    let tables_end = paths_end + table_len;
    if paths_end > buf.len() || tables_end > buf.len() {
        return bad("truncated file/folder tables");
    }
    parse_tables_parts(
        header,
        &buf[paths_start..paths_end],
        &buf[paths_end..tables_end],
        buf.len() as u64,
    )
}

pub fn read_tables_file(path: impl AsRef<Path>) -> LtarResult<LtarTables> {
    let path = path.as_ref();
    let mut file = File::open(path)
        .map_err(|error| LtarError::new(format!("cannot open {}: {error}", path.display())))?;
    let file_size = file
        .metadata()
        .map_err(|error| LtarError::new(format!("cannot stat {}: {error}", path.display())))?
        .len();
    let mut header = vec![0_u8; HEADER_SIZE];
    if file_size < HEADER_SIZE as u64 {
        return bad("file too small for an LTAR header");
    }
    file.read_exact(&mut header)
        .map_err(|error| LtarError::new(format!("cannot read {}: {error}", path.display())))?;
    let (paths_size, folder_count, file_count) = header_counts(&header, file_size)?;
    let mut paths = vec![0_u8; paths_size as usize];
    file.read_exact(&mut paths).map_err(|error| {
        LtarError::new(format!(
            "truncated path table in {}: {error}",
            path.display()
        ))
    })?;
    let table_len =
        file_count as usize * FILE_ENTRY_SIZE + folder_count as usize * FOLDER_ENTRY_SIZE;
    let mut raw_tables = vec![0_u8; table_len];
    file.read_exact(&mut raw_tables).map_err(|error| {
        LtarError::new(format!(
            "truncated file/folder tables in {}: {error}",
            path.display()
        ))
    })?;
    parse_tables_parts(&header, &paths, &raw_tables, file_size)
}

pub fn extract_table_entry_file(
    path: impl AsRef<Path>,
    entry: &LtarTableEntry,
) -> LtarResult<Vec<u8>> {
    if entry.compressed_size == 0 && entry.size == 0 {
        return Ok(Vec::new());
    }
    let path = path.as_ref();
    let mut file = File::open(path)
        .map_err(|error| LtarError::new(format!("cannot open {}: {error}", path.display())))?;
    file.seek(SeekFrom::Start(entry.offset))
        .map_err(|error| LtarError::new(format!("cannot seek {}: {error}", path.display())))?;
    let compressed_size = usize::try_from(entry.compressed_size).map_err(|_| {
        LtarError::new(format!(
            "entry {:?} compressed size is too large",
            entry.path
        ))
    })?;
    let mut raw = vec![0_u8; compressed_size];
    file.read_exact(&mut raw)
        .map_err(|_| LtarError::new(format!("truncated data for entry {:?}", entry.path)))?;
    decode_chunks(&raw, entry.size, false)
        .map_err(|error| LtarError::new(format!("entry {:?}: {}", entry.path, error.detail())))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PatchedEntryLayout {
    pub offset: u64,
    pub compressed_size: u64,
    pub size: u64,
}

fn ltar_io(context: impl fmt::Display, error: impl fmt::Display) -> LtarError {
    LtarError::new(format!("{context}: {error}"))
}

fn write_bump(
    output: &mut File,
    bytes: &[u8],
    position: &mut u64,
    context: &Path,
) -> LtarResult<()> {
    output
        .write_all(bytes)
        .map_err(|error| ltar_io(context.display(), error))?;
    *position += bytes.len() as u64;
    Ok(())
}

pub fn patch_archive_file(
    src: impl AsRef<Path>,
    dst: impl AsRef<Path>,
    tables: &LtarTables,
    replacements: &BTreeMap<usize, Vec<u8>>,
) -> LtarResult<BTreeMap<usize, PatchedEntryLayout>> {
    let src = src.as_ref();
    let dst = dst.as_ref();
    if src == dst
        || matches!(
            (src.canonicalize(), dst.canonicalize()),
            (Ok(source), Ok(destination)) if source == destination
        )
    {
        return bad("source and destination resolve to the same file");
    }
    if tables.entries.len() != tables.files.len() {
        return bad("table entry count differs from file count");
    }
    for index in replacements.keys() {
        if *index >= tables.entries.len() {
            return bad(format!("replacement index {index} out of range"));
        }
    }
    let mut input = File::open(src).map_err(|error| ltar_io(src.display(), error))?;
    let mut output = File::create(dst).map_err(|error| ltar_io(dst.display(), error))?;
    let mut position = 0_u64;
    write_bump(&mut output, &tables.header, &mut position, dst)?;
    write_bump(&mut output, &tables.paths, &mut position, dst)?;
    let file_table_pos = position;
    let placeholder_len = tables
        .files
        .len()
        .checked_mul(FILE_ENTRY_SIZE)
        .ok_or_else(|| LtarError::new("file table size overflows"))?;
    write_bump(
        &mut output,
        &vec![0_u8; placeholder_len],
        &mut position,
        dst,
    )?;
    write_bump(&mut output, &tables.folder_blob, &mut position, dst)?;

    let mut new_records = Vec::with_capacity(tables.entries.len());
    let mut info = BTreeMap::new();
    for (index, entry) in tables.entries.iter().enumerate() {
        let new_offset = position;
        if let Some(data) = replacements.get(&index) {
            let stream = encode_stream(data)?;
            write_bump(&mut output, &stream, &mut position, dst)?;
            new_records.push((
                entry.name_offset,
                new_offset,
                stream.len() as u64,
                data.len() as u64,
                entry.flags,
            ));
            info.insert(
                index,
                PatchedEntryLayout {
                    offset: new_offset,
                    compressed_size: stream.len() as u64,
                    size: data.len() as u64,
                },
            );
        } else {
            input
                .seek(SeekFrom::Start(entry.offset))
                .map_err(|error| ltar_io(src.display(), error))?;
            let mut remaining = entry.compressed_size;
            while remaining > 0 {
                let block_len = remaining.min(4 * 1024 * 1024) as usize;
                let mut block = vec![0_u8; block_len];
                input.read_exact(&mut block).map_err(|_| {
                    LtarError::new(format!("unexpected EOF copying entry {:?}", entry.path))
                })?;
                write_bump(&mut output, &block, &mut position, dst)?;
                remaining -= block_len as u64;
            }
            new_records.push((
                entry.name_offset,
                new_offset,
                entry.compressed_size,
                entry.size,
                entry.flags,
            ));
        }
    }
    let end_pos = position;
    output
        .seek(SeekFrom::Start(file_table_pos))
        .map_err(|error| ltar_io(dst.display(), error))?;
    for (name_offset, offset, compressed_size, size, flags) in new_records {
        let mut record = Vec::with_capacity(FILE_ENTRY_SIZE);
        push_u32(&mut record, name_offset, false);
        push_u64(&mut record, offset, false);
        push_u64(&mut record, compressed_size, false);
        push_u64(&mut record, size, false);
        push_u32(&mut record, flags, false);
        output
            .write_all(&record)
            .map_err(|error| ltar_io(dst.display(), error))?;
    }
    output
        .seek(SeekFrom::Start(end_pos))
        .map_err(|error| ltar_io(dst.display(), error))?;
    output
        .flush()
        .map_err(|error| ltar_io(dst.display(), error))?;
    output
        .sync_all()
        .map_err(|error| ltar_io(dst.display(), error))?;
    Ok(info)
}

pub fn verify_patched_archive(
    orig: impl AsRef<Path>,
    patched: impl AsRef<Path>,
    tables: &LtarTables,
    replacements: &BTreeMap<usize, Vec<u8>>,
) -> LtarResult<()> {
    let orig = orig.as_ref();
    let patched = patched.as_ref();
    let new_tables = read_tables_file(patched)?;
    if new_tables.entries.len() != tables.entries.len()
        || new_tables.folders.len() != tables.folders.len()
    {
        return bad("patched archive structure differs from the original");
    }
    if new_tables.header != tables.header
        || new_tables.paths != tables.paths
        || new_tables.folder_blob != tables.folder_blob
    {
        return bad("patched archive tables changed");
    }
    for (index, data) in replacements {
        let Some(new_entry) = new_tables.entries.get(*index) else {
            return bad(format!("verify failed: replacement index {index} missing"));
        };
        let Some(original_entry) = tables.entries.get(*index) else {
            return bad(format!("verify failed: original index {index} missing"));
        };
        let got = extract_table_entry_file(patched, new_entry)?;
        if got != *data {
            return bad(format!(
                "verify failed: entry {:?} does not match payload",
                original_entry.path
            ));
        }
    }
    let mut orig_file = File::open(orig).map_err(|error| ltar_io(orig.display(), error))?;
    let mut patched_file =
        File::open(patched).map_err(|error| ltar_io(patched.display(), error))?;
    for (index, entry) in tables.entries.iter().enumerate() {
        if replacements.contains_key(&index) {
            continue;
        }
        let Some(new_entry) = new_tables.entries.get(index) else {
            return bad(format!(
                "verify failed: untouched entry {:?} missing",
                entry.path
            ));
        };
        if new_entry.size != entry.size
            || new_entry.compressed_size != entry.compressed_size
            || new_entry.path != entry.path
            || new_entry.flags != entry.flags
            || new_entry.name_offset != entry.name_offset
        {
            return bad(format!(
                "untouched entry metadata changed: {:?}",
                entry.path
            ));
        }
        orig_file
            .seek(SeekFrom::Start(entry.offset))
            .map_err(|error| ltar_io(orig.display(), error))?;
        patched_file
            .seek(SeekFrom::Start(new_entry.offset))
            .map_err(|error| ltar_io(patched.display(), error))?;
        let mut remaining = entry.compressed_size;
        while remaining > 0 {
            let block_len = remaining.min(1024 * 1024) as usize;
            let mut orig_block = vec![0_u8; block_len];
            let mut patched_block = vec![0_u8; block_len];
            orig_file
                .read_exact(&mut orig_block)
                .map_err(|_| LtarError::new(format!("unexpected EOF reading {:?}", entry.path)))?;
            patched_file.read_exact(&mut patched_block).map_err(|_| {
                LtarError::new(format!("unexpected EOF reading patched {:?}", entry.path))
            })?;
            if orig_block != patched_block {
                return bad(format!(
                    "verify failed: untouched entry data changed: {:?}",
                    entry.path
                ));
            }
            remaining -= block_len as u64;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let owned: Vec<(String, Vec<u8>)> = entries
            .iter()
            .map(|(path, data)| (path.to_string(), data.to_vec()))
            .collect();
        build_archive_bytes(&owned).unwrap()
    }

    #[test]
    fn encode_decode_chunks_roundtrip_and_padding() {
        let data: Vec<u8> = (0..140_000_u32).map(|index| (index % 251) as u8).collect();
        let stream = encode_chunks(&data, false, 9).unwrap();
        assert_eq!(
            decode_chunks(&stream, data.len() as u64, false).unwrap(),
            data
        );
        assert!(stream.len() > 8);
        let empty = encode_chunks(&[], false, 9).unwrap();
        assert!(empty.is_empty());
        assert_eq!(decode_chunks(&empty, 0, false).unwrap(), Vec::<u8>::new());

        let small = b"hello".to_vec();
        let stream = encode_stream(&small).unwrap();
        assert_eq!(stream.len() % 4, 0);
        assert_eq!(decode_chunks(&stream, 5, false).unwrap(), small);
        let csize = i32::from_le_bytes(stream[..4].try_into().unwrap()) as usize;
        let pad_start = 8 + csize;
        assert!(stream[pad_start..].iter().all(|byte| *byte == CHUNK_PAD));
    }

    #[test]
    fn decode_rejects_malformed_chunks() {
        let error = decode_chunks(&[1, 2, 3], 10, false).unwrap_err();
        assert!(error.to_string().contains("truncated chunk header"));

        let mut short_body = Vec::new();
        short_body.extend_from_slice(&5_i32.to_le_bytes());
        short_body.extend_from_slice(&5_i32.to_le_bytes());
        short_body.extend_from_slice(b"shor");
        let error = decode_chunks(&short_body, 5, false).unwrap_err();
        assert!(error.to_string().contains("overruns"));

        let mut mismatched_raw = Vec::new();
        mismatched_raw.extend_from_slice(&6_i32.to_le_bytes());
        mismatched_raw.extend_from_slice(&5_i32.to_le_bytes());
        mismatched_raw.extend_from_slice(b"abcdef");
        let error = decode_chunks(&mismatched_raw, 5, false).unwrap_err();
        assert!(error.to_string().contains("raw chunk"));
    }

    #[test]
    fn header_and_tables_roundtrip() {
        let bytes = build(&[
            ("globalbundles\\globalresources_en.embb", b"old strings"),
            ("globalbundles\\other.embb", b"untouched payload bytes"),
            ("empty.bin", b""),
            ("ui\\icon.gfx", b"icon"),
        ]);
        let archive = read_archive_bytes(&bytes, true).unwrap();
        assert_eq!(archive.version, 3);
        assert!(!archive.big_endian);
        let paths: Vec<String> = archive.files.iter().map(LtarFileEntry::path).collect();
        assert_eq!(
            paths,
            vec![
                "empty.bin",
                "globalbundles\\globalresources_en.embb",
                "globalbundles\\other.embb",
                "ui\\icon.gfx",
            ]
        );
        assert_eq!(archive.files[1].data.as_deref(), Some(&b"old strings"[..]));
        assert_eq!(archive.files[0].data.as_deref(), Some(&b""[..]));

        let tables = read_tables_bytes(&bytes).unwrap();
        assert_eq!(tables.entries.len(), 4);
        assert_eq!(tables.entries[0].path, "empty.bin");
        assert_eq!(
            tables.entries[1].path,
            "globalbundles\\globalresources_en.embb"
        );
        assert_eq!(tables.header.len(), 48);
        assert_eq!(
            tables.entries.len() * 32 + tables.folders.len() * 16,
            tables.file_count as usize * 32 + tables.folder_count as usize * 16
        );
    }

    #[test]
    fn canonical_rewrite_is_byte_identical() {
        let bytes = build(&[
            ("globalbundles\\a.bin", b"alpha"),
            ("ui\\b.bin", &[7_u8; 70_000]),
        ]);
        let mut archive = read_archive_bytes(&bytes, false).unwrap();
        let written = write_archive_bytes(&mut archive, false, 9).unwrap();
        assert_eq!(written, bytes);
    }

    #[test]
    fn replace_entries_preserves_untouched_raw_streams() {
        let bytes = build(&[
            ("globalbundles\\globalresources_en.embb", b"old strings"),
            ("globalbundles\\other.embb", &[3_u8; 5000]),
            ("database\\readme.txt", b"readme"),
        ]);
        let mut archive = read_archive_bytes(&bytes, false).unwrap();
        let old_raw: Vec<Vec<u8>> = archive
            .files
            .iter()
            .map(|e| e.raw.clone().unwrap())
            .collect();
        let report = replace_entries(
            &mut archive,
            &[(
                "globalresources_en.embb".to_string(),
                b"new greek strings payload".to_vec(),
            )],
        )
        .unwrap();
        assert_eq!(report.len(), 1);
        assert_eq!(report[0].old_size, 11);
        assert_eq!(report[0].new_size, 25);
        let written = write_archive_bytes(&mut archive, false, 9).unwrap();
        let check = read_archive_bytes(&written, true).unwrap();
        assert_eq!(
            check.files[0].data.as_deref(),
            Some(&b"new greek strings payload"[..])
        );
        assert_eq!(check.files[1].raw.as_deref(), Some(old_raw[1].as_slice()));
        assert_eq!(check.files[2].raw.as_deref(), Some(old_raw[2].as_slice()));
        assert_eq!(check.files[1].size, 5000);
        assert_eq!(check.files[2].size, 6);
    }

    #[test]
    fn replace_rejects_missing_and_ambiguous_targets() {
        let bytes = build(&[("a\\dup.bin", b"one"), ("b\\dup.bin", b"two")]);
        let mut archive = read_archive_bytes(&bytes, false).unwrap();
        let error =
            replace_entries(&mut archive, &[("dup.bin".into(), b"x".to_vec())]).unwrap_err();
        assert!(error.to_string().contains("ambiguous"));
        let error =
            replace_entries(&mut archive, &[("missing.bin".into(), b"x".to_vec())]).unwrap_err();
        assert!(error.to_string().contains("not found"));
        replace_entries(&mut archive, &[("a\\dup.bin".into(), b"x".to_vec())]).unwrap();
    }

    #[test]
    fn streaming_patch_replaces_targets_and_keeps_other_entries_verbatim() {
        let bytes = build(&[
            ("globalbundles\\globalresources_en.embb", b"old strings"),
            ("globalbundles\\other.embb", &[9_u8; 100_000]),
            ("ui\\mainmenu.gfx", &[4_u8; 70_000]),
        ]);
        let tables = read_tables_bytes(&bytes).unwrap();
        let mut replacements = BTreeMap::new();
        let new_payload: Vec<u8> = (0..150_000_u32).map(|i| (i % 97) as u8).collect();
        let target = tables
            .entries
            .iter()
            .position(|entry| entry.name == "globalresources_en.embb")
            .unwrap();
        replacements.insert(target, new_payload.clone());

        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("in.arch05");
        let dst = dir.path().join("out.arch05");
        std::fs::write(&src, &bytes).unwrap();
        let layout = patch_archive_file(&src, &dst, &tables, &replacements).unwrap();
        assert_eq!(layout[&target].size, new_payload.len() as u64);
        verify_patched_archive(&src, &dst, &tables, &replacements).unwrap();

        let new_tables = read_tables_file(&dst).unwrap();
        assert_eq!(new_tables.entries.len(), tables.entries.len());
        let new_target = &new_tables.entries[target];
        assert_eq!(
            extract_table_entry_file(&dst, new_target).unwrap(),
            new_payload
        );
        let old_tables = read_tables_bytes(&bytes).unwrap();
        for (index, old_entry) in old_tables.entries.iter().enumerate() {
            if index == target {
                continue;
            }
            let new_entry = &new_tables.entries[index];
            assert_eq!(new_entry.path, old_entry.path);
            assert_eq!(new_entry.flags, old_entry.flags);
            assert_eq!(new_entry.size, old_entry.size);
            assert_eq!(new_entry.compressed_size, old_entry.compressed_size);
            let old_raw = &bytes[old_entry.offset as usize
                ..(old_entry.offset + old_entry.compressed_size) as usize];
            let new_raw = &std::fs::read(&dst).unwrap()[new_entry.offset as usize
                ..(new_entry.offset + new_entry.compressed_size) as usize];
            assert_eq!(new_raw, old_raw);
        }
    }

    #[test]
    fn read_archive_rejects_bad_inputs() {
        assert!(read_archive_bytes(b"LTAR", true)
            .unwrap_err()
            .to_string()
            .contains("too short"));
        let mut bad_magic = vec![0_u8; 48];
        bad_magic[..4].copy_from_slice(b"NOPE");
        assert!(read_archive_bytes(&bad_magic, true)
            .unwrap_err()
            .to_string()
            .contains("magic"));
        let mut bad_version = build(&[("a.bin", b"x")]);
        bad_version[4..8].copy_from_slice(&4_i32.to_le_bytes());
        assert!(read_archive_bytes(&bad_version, true)
            .unwrap_err()
            .to_string()
            .contains("version"));

        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("be.arch05");
        let mut be = build(&[("a.bin", b"x")]);
        be[..4].copy_from_slice(b"RATL");
        std::fs::write(&path, &be).unwrap();
        let error = read_tables_file(&path).unwrap_err();
        assert!(error.to_string().contains("big-endian"));
    }

    #[test]
    fn find_entries_matches_case_insensitively_and_by_basename() {
        let bytes = build(&[
            ("globalbundles\\globalresources_en.embb", b"legacy old"),
            (
                "globalbundles\\globalresources_en.bndlxml05",
                b"<manifest/>",
            ),
            ("globalbundles\\other.embb", b"keep me"),
        ]);
        let archive = read_archive_bytes(&bytes, true).unwrap();
        assert_eq!(archive.files.len(), 3);
        assert_eq!(
            find_entries(&archive, "GLOBALRESOURCES_EN.EMBB", false).len(),
            1
        );
        assert_eq!(
            find_entries(&archive, "globalbundles/globalresources_en.embb", false).len(),
            1
        );
        assert_eq!(find_entries(&archive, "embb", true).len(), 2);
        let tables = read_tables_bytes(&bytes).unwrap();
        assert_eq!(
            tables.entries[1].path,
            "globalbundles\\globalresources_en.bndlxml05"
        );
    }
}
