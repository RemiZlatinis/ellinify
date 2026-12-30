use std::collections::HashSet;
use std::fmt;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

#[cfg(windows)]
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ};
#[cfg(windows)]
use winreg::RegKey;

use crate::config::ARCHCFG_REL;
use crate::types::{BuiltGame, GameStore, GameValidation, Platform, SourceGame, StoreKind};

pub const STEAM_REG_KEY_CURRENT_USER: &str = r"Software\Valve\Steam";
pub const STEAM_REG_VALUE_STEAMPATH: &str = "SteamPath";
pub const STEAM_REG_KEY_LOCAL_MACHINE: &str = r"SOFTWARE\WOW6432Node\Valve\Steam";
pub const STEAM_REG_VALUE_INSTALLPATH: &str = "InstallPath";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum DetectSource {
    Steam,
    Manual,
}

impl DetectSource {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Steam => "steam",
            Self::Manual => "manual",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DetectedPath {
    pub path: PathBuf,
    pub source: DetectSource,
    pub valid: bool,
    pub problems: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidationResult {
    pub ok: bool,
    pub problems: Vec<String>,
}

pub trait DetectableGame {
    fn stores(&self) -> &[GameStore];
    fn validation(&self) -> &GameValidation;
}

impl DetectableGame for SourceGame {
    fn stores(&self) -> &[GameStore] {
        &self.stores
    }

    fn validation(&self) -> &GameValidation {
        &self.validation
    }
}

impl DetectableGame for BuiltGame {
    fn stores(&self) -> &[GameStore] {
        &self.stores
    }

    fn validation(&self) -> &GameValidation {
        &self.validation
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum RegistryHive {
    CurrentUser,
    LocalMachine,
}

pub trait RegistryReader: Send + Sync {
    fn read_string(&self, hive: RegistryHive, key: &str, value: &str) -> Option<String>;
}

#[derive(Debug, Clone, Copy, Default)]
pub struct NoRegistry;

impl RegistryReader for NoRegistry {
    fn read_string(&self, _hive: RegistryHive, _key: &str, _value: &str) -> Option<String> {
        None
    }
}

#[cfg(windows)]
#[derive(Debug, Clone, Copy, Default)]
pub struct WindowsRegistry;

#[cfg(windows)]
impl RegistryReader for WindowsRegistry {
    fn read_string(&self, hive: RegistryHive, key: &str, value: &str) -> Option<String> {
        let root = match hive {
            RegistryHive::CurrentUser => RegKey::predef(HKEY_CURRENT_USER),
            RegistryHive::LocalMachine => RegKey::predef(HKEY_LOCAL_MACHINE),
        };
        let subkey = root.open_subkey_with_flags(key, KEY_READ).ok()?;
        let raw: String = subkey.get_value(value).ok()?;
        let trimmed = raw.trim().trim_matches('"').trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    }
}

#[derive(Clone)]
pub struct DetectEnv {
    pub home: Option<PathBuf>,
    pub xdg_data_home: Option<PathBuf>,
    pub steam_roots: Vec<PathBuf>,
    pub platform: Platform,
    pub registry: Option<Arc<dyn RegistryReader>>,
}

impl DetectEnv {
    pub fn from_system() -> Self {
        let home = if cfg!(windows) {
            env_path("USERPROFILE").or_else(|| env_path("HOME"))
        } else {
            env_path("HOME").or_else(|| env_path("USERPROFILE"))
        }
        .or_else(|| directories::BaseDirs::new().map(|dirs| dirs.home_dir().to_path_buf()));

        let xdg_data_home = env_path("XDG_DATA_HOME").or_else(|| {
            if cfg!(windows) {
                None
            } else {
                home.as_ref().map(|dir| dir.join(".local").join("share"))
            }
        });

        let platform = Platform::current().unwrap_or(Platform::Linux);
        #[cfg(windows)]
        let registry: Option<Arc<dyn RegistryReader>> = Some(Arc::new(WindowsRegistry));
        #[cfg(not(windows))]
        let registry: Option<Arc<dyn RegistryReader>> = None;

        Self {
            home,
            xdg_data_home,
            steam_roots: Vec::new(),
            platform,
            registry,
        }
    }
}

fn env_path(name: &str) -> Option<PathBuf> {
    std::env::var_os(name)
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VdfValue {
    String(String),
    Object(VdfObject),
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct VdfObject {
    pub entries: Vec<(String, VdfValue)>,
}

impl VdfObject {
    pub fn get(&self, key: &str) -> Option<&VdfValue> {
        self.entries
            .iter()
            .find(|(entry_key, _)| entry_key.eq_ignore_ascii_case(key))
            .map(|(_, value)| value)
    }

    pub fn get_str(&self, key: &str) -> Option<&str> {
        match self.get(key) {
            Some(VdfValue::String(value)) => Some(value),
            _ => None,
        }
    }

    pub fn get_object(&self, key: &str) -> Option<&VdfObject> {
        match self.get(key) {
            Some(VdfValue::Object(value)) => Some(value),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VdfError {
    pub line: usize,
    pub message: String,
}

impl VdfError {
    fn new(line: usize, message: impl Into<String>) -> Self {
        Self {
            line,
            message: message.into(),
        }
    }
}

impl fmt::Display for VdfError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            formatter,
            "VDF error at line {}: {}",
            self.line, self.message
        )
    }
}

impl std::error::Error for VdfError {}

const MAX_VDF_DEPTH: usize = 64;

pub fn parse_vdf(input: &str) -> Result<VdfObject, VdfError> {
    let input = input.strip_prefix('\u{feff}').unwrap_or(input);
    let mut parser = VdfParser {
        input,
        pos: 0,
        line: 1,
    };
    parser.parse_object(true, 0)
}

struct VdfParser<'a> {
    input: &'a str,
    pos: usize,
    line: usize,
}

impl<'a> VdfParser<'a> {
    fn peek(&self) -> Option<char> {
        self.input[self.pos..].chars().next()
    }

    fn starts_with(&self, pattern: &str) -> bool {
        self.input[self.pos..].starts_with(pattern)
    }

    fn bump(&mut self) -> Option<char> {
        let ch = self.peek()?;
        self.pos += ch.len_utf8();
        if ch == '\n' {
            self.line += 1;
        }
        Some(ch)
    }

    fn skip_trivia(&mut self) {
        loop {
            match self.peek() {
                Some(ch) if ch.is_whitespace() => {
                    self.bump();
                }
                Some('/') if self.starts_with("//") => {
                    while let Some(ch) = self.bump() {
                        if ch == '\n' {
                            break;
                        }
                    }
                }
                _ => break,
            }
        }
    }

    fn parse_object(&mut self, top_level: bool, depth: usize) -> Result<VdfObject, VdfError> {
        let mut entries = Vec::new();
        loop {
            self.skip_trivia();
            match self.peek() {
                None => {
                    if top_level {
                        break;
                    }
                    return Err(VdfError::new(self.line, "unclosed object"));
                }
                Some('}') => {
                    if top_level {
                        return Err(VdfError::new(self.line, "unexpected closing brace"));
                    }
                    self.bump();
                    break;
                }
                Some(_) => {
                    let key = self.parse_token()?;
                    self.skip_trivia();
                    let value = match self.peek() {
                        Some('{') => {
                            if depth >= MAX_VDF_DEPTH {
                                return Err(VdfError::new(self.line, "object nesting is too deep"));
                            }
                            self.bump();
                            VdfValue::Object(self.parse_object(false, depth + 1)?)
                        }
                        Some('}') | None => {
                            return Err(VdfError::new(
                                self.line,
                                format!("missing value for key {key:?}"),
                            ));
                        }
                        Some(_) => VdfValue::String(self.parse_token()?),
                    };
                    entries.push((key, value));
                }
            }
        }
        Ok(VdfObject { entries })
    }

    fn parse_token(&mut self) -> Result<String, VdfError> {
        let start_line = self.line;
        match self.peek() {
            Some('"') => {
                self.bump();
                let mut output = String::new();
                loop {
                    let Some(ch) = self.bump() else {
                        return Err(VdfError::new(start_line, "unterminated quoted string"));
                    };
                    match ch {
                        '"' => return Ok(output),
                        '\\' => {
                            let Some(escaped) = self.bump() else {
                                return Err(VdfError::new(start_line, "unterminated escape"));
                            };
                            match escaped {
                                '\\' => output.push('\\'),
                                '"' => output.push('"'),
                                'n' => output.push('\n'),
                                'r' => output.push('\r'),
                                't' => output.push('\t'),
                                other => {
                                    output.push('\\');
                                    output.push(other);
                                }
                            }
                        }
                        other => output.push(other),
                    }
                }
            }
            Some(ch) if !matches!(ch, '{' | '}' | '"') => {
                let mut output = String::new();
                while let Some(ch) = self.peek() {
                    if ch.is_whitespace() || matches!(ch, '{' | '}' | '"') {
                        break;
                    }
                    output.push(ch);
                    self.bump();
                }
                if output.is_empty() {
                    Err(VdfError::new(start_line, "expected token"))
                } else {
                    Ok(output)
                }
            }
            _ => Err(VdfError::new(start_line, "expected key or value")),
        }
    }
}

pub fn parse_library_folders_vdf(input: &str) -> Result<Vec<PathBuf>, VdfError> {
    let root = parse_vdf(input)?;
    let Some(folders) = root.get_object("libraryfolders") else {
        return Ok(Vec::new());
    };
    let mut paths = Vec::new();
    for (key, value) in &folders.entries {
        match value {
            VdfValue::Object(entry) => {
                if let Some(path) = entry.get_str("path") {
                    let path = path.trim();
                    if !path.is_empty() {
                        paths.push(PathBuf::from(path));
                    }
                }
            }
            VdfValue::String(raw) => {
                if !key.is_empty() && key.bytes().all(|byte| byte.is_ascii_digit()) {
                    let raw = raw.trim();
                    if !raw.is_empty() {
                        paths.push(PathBuf::from(raw));
                    }
                }
            }
        }
    }
    Ok(paths)
}

pub fn parse_appmanifest_installdir(input: &str) -> Result<Option<String>, VdfError> {
    let root = parse_vdf(input)?;
    let Some(app_state) = root.get_object("AppState") else {
        return Ok(None);
    };
    let Some(installdir) = app_state.get_str("installdir") else {
        return Ok(None);
    };
    let trimmed = installdir.trim();
    if trimmed.is_empty() {
        Ok(None)
    } else {
        Ok(Some(trimmed.to_string()))
    }
}

pub fn discover_steam_roots(env: &DetectEnv) -> Vec<PathBuf> {
    let mut candidates: Vec<PathBuf> = env.steam_roots.clone();
    match env.platform {
        Platform::Linux => {
            if let Some(home) = &env.home {
                candidates.push(home.join(".steam").join("steam"));
                candidates.push(home.join(".steam").join("root"));
                candidates.push(home.join(".local").join("share").join("Steam"));
                candidates.push(
                    home.join(".var")
                        .join("app")
                        .join("com.valvesoftware.Steam")
                        .join(".local")
                        .join("share")
                        .join("Steam"),
                );
            }
            if let Some(xdg_data_home) = &env.xdg_data_home {
                candidates.push(xdg_data_home.join("Steam"));
            }
        }
        Platform::Windows => {
            if let Some(registry) = &env.registry {
                if let Some(raw) = registry.read_string(
                    RegistryHive::CurrentUser,
                    STEAM_REG_KEY_CURRENT_USER,
                    STEAM_REG_VALUE_STEAMPATH,
                ) {
                    if let Some(path) = registry_path(&raw) {
                        candidates.push(path);
                    }
                }
                if let Some(raw) = registry.read_string(
                    RegistryHive::LocalMachine,
                    STEAM_REG_KEY_LOCAL_MACHINE,
                    STEAM_REG_VALUE_INSTALLPATH,
                ) {
                    if let Some(path) = registry_path(&raw) {
                        candidates.push(path);
                    }
                }
            }
            candidates.push(PathBuf::from(r"C:\Program Files (x86)\Steam"));
            candidates.push(PathBuf::from(r"C:\Program Files\Steam"));
        }
    }
    dedupe_existing_paths(candidates, env.platform)
}

pub fn discover_steam_libraries(env: &DetectEnv) -> Vec<PathBuf> {
    let mut libraries = Vec::new();
    let mut seen = HashSet::new();
    for root in discover_steam_roots(env) {
        add_unique_path(&mut libraries, &mut seen, root.clone(), env.platform);
        let vdf_path = root.join("steamapps").join("libraryfolders.vdf");
        let Some(text) = read_text_lossy(&vdf_path) else {
            continue;
        };
        let Ok(listed) = parse_library_folders_vdf(&text) else {
            continue;
        };
        for path in listed {
            if let Some(library) = canonical_existing_dir(&path) {
                add_unique_path(&mut libraries, &mut seen, library, env.platform);
            }
        }
    }
    libraries
}

pub fn detect_steam<G: DetectableGame + ?Sized>(game: &G, env: &DetectEnv) -> Vec<DetectedPath> {
    let libraries = discover_steam_libraries(env);
    let steam_stores: Vec<&GameStore> = game
        .stores()
        .iter()
        .filter(|store| store.store == StoreKind::Steam)
        .collect();
    let mut candidates = Vec::new();

    for library in &libraries {
        let common = library.join("steamapps").join("common");
        for store in &steam_stores {
            let manifest_dir = store
                .app_id
                .as_deref()
                .and_then(|app_id| manifest_game_dir(library, &common, app_id));
            if let Some(dir) = manifest_dir {
                candidates.push(dir);
                continue;
            }
            for hint in &store.steam_dir_hints {
                if let Some(dir) = safe_subdir(&common, hint) {
                    if dir.is_dir() {
                        candidates.push(dir);
                    }
                }
            }
        }
    }

    let mut seen = HashSet::new();
    let mut detections = Vec::new();
    for path in candidates {
        let key = candidate_key(&path, env.platform);
        if !seen.insert(key) {
            continue;
        }
        let validation = validate_game_dir(game, &path);
        detections.push(DetectedPath {
            path,
            source: DetectSource::Steam,
            valid: validation.ok,
            problems: validation.problems,
        });
    }
    detections
}

pub fn detect_manual<G: DetectableGame + ?Sized>(game: &G, path: &Path) -> DetectedPath {
    let validation = validate_manual_dir(game, path);
    DetectedPath {
        path: path.to_path_buf(),
        source: DetectSource::Manual,
        valid: validation.ok,
        problems: validation.problems,
    }
}

pub fn validate_manual_dir<G: DetectableGame + ?Sized>(game: &G, path: &Path) -> ValidationResult {
    validate_game_dir(game, path)
}

pub fn validate_game_dir<G: DetectableGame + ?Sized>(game: &G, path: &Path) -> ValidationResult {
    validate_validation(game.validation(), path)
}

pub fn validate_validation(validation: &GameValidation, path: &Path) -> ValidationResult {
    let metadata = match fs::metadata(path) {
        Ok(metadata) => metadata,
        Err(error) => {
            let problem = match error.kind() {
                std::io::ErrorKind::NotFound => "Ο φάκελος δεν υπάρχει.".to_string(),
                _ => "Δεν ήταν δυνατή η πρόσβαση στον φάκελο.".to_string(),
            };
            return ValidationResult {
                ok: false,
                problems: vec![problem],
            };
        }
    };
    if !metadata.is_dir() {
        return ValidationResult {
            ok: false,
            problems: vec!["Η διαδρομή δεν είναι φάκελος.".to_string()],
        };
    }

    let strong_present = validation
        .strong_markers
        .iter()
        .any(|marker| marker_exists(path, marker));
    if strong_present {
        return ValidationResult {
            ok: true,
            problems: Vec::new(),
        };
    }

    let loose_match = validation
        .loose_globs
        .iter()
        .any(|glob| loose_glob_matches(path, glob));
    if loose_match {
        return ValidationResult {
            ok: true,
            problems: Vec::new(),
        };
    }

    ValidationResult {
        ok: false,
        problems: vec!["Δεν βρέθηκαν αρχεία του παιχνιδιού στον φάκελο.".to_string()],
    }
}

pub fn has_archcfg(game_dir: &Path) -> bool {
    game_dir.join(ARCHCFG_REL).is_file()
}

fn manifest_game_dir(library: &Path, common: &Path, app_id: &str) -> Option<PathBuf> {
    if app_id.is_empty() || !app_id.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    let manifest = library
        .join("steamapps")
        .join(format!("appmanifest_{app_id}.acf"));
    let text = read_text_lossy(&manifest)?;
    let installdir = parse_appmanifest_installdir(&text).ok().flatten()?;
    safe_subdir(common, &installdir)
}

fn marker_exists(game_dir: &Path, marker: &str) -> bool {
    let Some(path) = safe_relative_join(game_dir, marker, false) else {
        return false;
    };
    path.is_file()
}

fn safe_relative_join(base: &Path, raw: &str, allow_backslash: bool) -> Option<PathBuf> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('/')
        || trimmed.starts_with('\\')
        || (!allow_backslash && trimmed.contains('\\'))
    {
        return None;
    }
    let mut path = base.to_path_buf();
    let mut segments = 0_usize;
    let split = if allow_backslash {
        trimmed.split(['/', '\\']).collect::<Vec<_>>()
    } else {
        trimmed.split('/').collect::<Vec<_>>()
    };
    for segment in split {
        if segment.is_empty()
            || segment == "."
            || segment == ".."
            || segment.contains(':')
            || segment.contains('\0')
        {
            return None;
        }
        path.push(segment);
        segments += 1;
    }
    if segments == 0 {
        None
    } else {
        Some(path)
    }
}

fn safe_subdir(base: &Path, raw: &str) -> Option<PathBuf> {
    safe_relative_join(base, raw, true)
}

fn loose_glob_matches(game_dir: &Path, glob: &str) -> bool {
    let trimmed = glob.trim();
    if trimmed.is_empty() || trimmed.starts_with('/') || trimmed.contains('\\') {
        return false;
    }
    let segments: Vec<&str> = trimmed.split('/').collect();
    if segments.iter().any(|segment| {
        segment.is_empty()
            || *segment == "."
            || *segment == ".."
            || segment.contains(':')
            || segment.contains('\0')
    }) {
        return false;
    }
    glob_walk(game_dir, &segments)
}

fn glob_walk(dir: &Path, segments: &[&str]) -> bool {
    let Some((pattern, rest)) = segments.split_first() else {
        return false;
    };
    if rest.is_empty() {
        return dir_has_matching_file(dir, pattern);
    }
    if pattern.contains('*') {
        let Ok(entries) = fs::read_dir(dir) else {
            return false;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(name) = name.to_str() else {
                continue;
            };
            if wildcard_match(pattern, name) {
                let path = entry.path();
                if path.is_dir() && glob_walk(&path, rest) {
                    return true;
                }
            }
        }
        false
    } else {
        glob_walk(&dir.join(pattern), rest)
    }
}

fn dir_has_matching_file(dir: &Path, pattern: &str) -> bool {
    let Ok(entries) = fs::read_dir(dir) else {
        return false;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else {
            continue;
        };
        if wildcard_match(pattern, name) && entry.path().is_file() {
            return true;
        }
    }
    false
}

fn wildcard_match(pattern: &str, text: &str) -> bool {
    let pattern: Vec<char> = pattern.chars().map(|ch| ch.to_ascii_lowercase()).collect();
    let text: Vec<char> = text.chars().map(|ch| ch.to_ascii_lowercase()).collect();
    let (mut pattern_index, mut text_index) = (0_usize, 0_usize);
    let mut star_index: Option<usize> = None;
    let mut star_text_index = 0_usize;

    while text_index < text.len() {
        if pattern_index < pattern.len()
            && pattern[pattern_index] != '*'
            && pattern[pattern_index] == text[text_index]
        {
            pattern_index += 1;
            text_index += 1;
        } else if pattern_index < pattern.len() && pattern[pattern_index] == '*' {
            star_index = Some(pattern_index);
            pattern_index += 1;
            star_text_index = text_index;
        } else if let Some(star) = star_index {
            pattern_index = star + 1;
            star_text_index += 1;
            text_index = star_text_index;
        } else {
            return false;
        }
    }

    while pattern_index < pattern.len() && pattern[pattern_index] == '*' {
        pattern_index += 1;
    }
    pattern_index == pattern.len()
}

fn registry_path(raw: &str) -> Option<PathBuf> {
    let trimmed = raw.trim().trim_matches('"').trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(PathBuf::from(trimmed))
    }
}

fn canonical_existing_dir(path: &Path) -> Option<PathBuf> {
    let metadata = fs::metadata(path).ok()?;
    if !metadata.is_dir() {
        return None;
    }
    Some(fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf()))
}

fn dedupe_existing_paths(candidates: Vec<PathBuf>, platform: Platform) -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    let mut roots = Vec::new();
    for candidate in candidates {
        let Some(path) = canonical_existing_dir(&candidate) else {
            continue;
        };
        let key = path_key(&path, platform);
        if seen.insert(key) {
            roots.push(path);
        }
    }
    roots
}

fn add_unique_path(
    paths: &mut Vec<PathBuf>,
    seen: &mut HashSet<String>,
    path: PathBuf,
    platform: Platform,
) {
    let key = path_key(&path, platform);
    if seen.insert(key) {
        paths.push(path);
    }
}

fn candidate_key(path: &Path, platform: Platform) -> String {
    let canonical = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    path_key(&canonical, platform)
}

fn path_key(path: &Path, platform: Platform) -> String {
    let text = path.to_string_lossy().replace('\\', "/");
    if platform == Platform::Windows {
        text.to_ascii_lowercase()
    } else {
        text
    }
}

fn read_text_lossy(path: &Path) -> Option<String> {
    let bytes = fs::read(path).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    Some(text.strip_prefix('\u{feff}').unwrap_or(&text).to_string())
}
