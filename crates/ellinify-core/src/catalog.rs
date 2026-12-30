use std::collections::BTreeSet;
use std::ops::Deref;
use std::path::Path;

use serde_json::Value;
use url::Url;

use crate::config::{APP_VERSION, ARCHCFG_REL, OVERLAY_LINE};
use crate::error::{CoreError, CoreResult};
use crate::types::{
    is_safe_file_name, is_safe_posix_rel_path, is_sha256_hex, is_valid_id, BackupConfig,
    BuiltCatalog, BuiltGame, BuiltMod, ChangelogEntry, CompatArchiveMode, ConfigLine, GameStore,
    GameValidation, PayloadFile, PayloadSpec, Platform, Recipe, RecipeFile, RecipeStyle,
    SourceGame, SourceMod, SourcePayloadRef,
};

pub const CATALOG_SCHEMA_VERSION: u32 = 1;

/// Where the catalog bytes came from. Remote catalogs may not reference local `file://` payloads.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CatalogOrigin {
    /// Catalog fetched from a remote URL (or cached from one).
    Remote,
    /// Catalog loaded from a local file, CLI flag, or dev/test fixture.
    LocalFile,
}

/// A validated built catalog (`dist/catalog/v1/catalog.json`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Catalog {
    inner: BuiltCatalog,
}

impl Catalog {
    pub fn from_json_str(input: &str, origin: CatalogOrigin) -> CoreResult<Self> {
        let value: Value = serde_json::from_str(input)
            .map_err(|error| invalid(format!("catalog JSON is malformed: {error}")))?;
        Self::from_value(value, origin)
    }

    pub fn from_json_str_remote(input: &str) -> CoreResult<Self> {
        Self::from_json_str(input, CatalogOrigin::Remote)
    }

    pub fn from_bytes(input: &[u8], origin: CatalogOrigin) -> CoreResult<Self> {
        let value: Value = serde_json::from_slice(input)
            .map_err(|error| invalid(format!("catalog JSON is malformed: {error}")))?;
        Self::from_value(value, origin)
    }

    pub fn from_value(value: Value, origin: CatalogOrigin) -> CoreResult<Self> {
        let Some(object) = value.as_object() else {
            return Err(invalid("catalog root must be a JSON object"));
        };
        match object.get("schema_version") {
            None => return Err(invalid("catalog is missing schema_version")),
            Some(version) => match version.as_i64() {
                Some(1) => {}
                Some(other) => {
                    return Err(CoreError::catalog_unsupported_version(format!(
                        "unsupported catalog schema_version {other}; expected {CATALOG_SCHEMA_VERSION}"
                    )));
                }
                None => return Err(invalid("catalog schema_version must be an integer")),
            },
        }
        let built: BuiltCatalog = serde_json::from_value(value)
            .map_err(|error| invalid(format!("catalog does not match the contract: {error}")))?;
        validate_built_catalog(&built, origin)?;
        Ok(Self { inner: built })
    }

    /// Loads a catalog from a local file (`CatalogOrigin::LocalFile`).
    pub fn from_file(path: impl AsRef<Path>) -> CoreResult<Self> {
        Self::from_file_with_origin(path, CatalogOrigin::LocalFile)
    }

    pub fn from_file_with_origin(
        path: impl AsRef<Path>,
        origin: CatalogOrigin,
    ) -> CoreResult<Self> {
        let path = path.as_ref();
        let bytes = std::fs::read(path)
            .map_err(|error| CoreError::io(format!("read catalog {}", path.display()), error))?;
        Self::from_bytes(&bytes, origin)
    }

    pub fn built(&self) -> &BuiltCatalog {
        &self.inner
    }

    pub fn into_built(self) -> BuiltCatalog {
        self.inner
    }

    pub fn game(&self, id: &str) -> Option<&BuiltGame> {
        self.inner.games.iter().find(|game| game.id == id)
    }
}

impl Deref for Catalog {
    type Target = BuiltCatalog;

    fn deref(&self) -> &Self::Target {
        &self.inner
    }
}

impl AsRef<BuiltCatalog> for Catalog {
    fn as_ref(&self) -> &BuiltCatalog {
        &self.inner
    }
}

impl From<Catalog> for BuiltCatalog {
    fn from(catalog: Catalog) -> Self {
        catalog.inner
    }
}

/// Validates a parsed built catalog against runtime safety rules that JSON Schema cannot express.
pub fn validate_built_catalog(catalog: &BuiltCatalog, origin: CatalogOrigin) -> CoreResult<()> {
    if catalog.schema_version != CATALOG_SCHEMA_VERSION {
        return Err(CoreError::catalog_unsupported_version(format!(
            "unsupported catalog schema_version {}; expected {CATALOG_SCHEMA_VERSION}",
            catalog.schema_version
        )));
    }
    let current_version = semver::Version::parse(APP_VERSION).map_err(|error| {
        CoreError::internal(format!("invalid app version {APP_VERSION}: {error}"))
    })?;
    if catalog.app_min_version > current_version {
        return Err(CoreError::catalog_unsupported_version(format!(
            "catalog requires app version {} but the current app is {}",
            catalog.app_min_version, current_version
        )));
    }
    validate_site_url(&catalog.site_url)?;

    let mut game_ids = BTreeSet::new();
    for game in &catalog.games {
        if !game_ids.insert(game.id.as_str()) {
            return Err(invalid(format!("duplicate game id {:?}", game.id)));
        }
        validate_game_common(
            game.schema_version,
            &game.id,
            &game.title,
            &game.title_el,
            &game.summary_el,
            &game.stores,
            &game.platforms,
            &game.validation,
        )?;
        validate_built_mods(game, origin)?;
    }
    Ok(())
}

fn validate_built_mods(game: &BuiltGame, origin: CatalogOrigin) -> CoreResult<()> {
    let mut mod_ids = BTreeSet::new();
    for built_mod in &game.mods {
        if built_mod.game_id != game.id {
            return Err(invalid(format!(
                "mod {}/{} has game_id {:?}, expected {:?}",
                game.id, built_mod.id, built_mod.game_id, game.id
            )));
        }
        if !mod_ids.insert(built_mod.id.as_str()) {
            return Err(invalid(format!(
                "game {:?} contains duplicate mod id {:?}",
                game.id, built_mod.id
            )));
        }
        let payload_files = validate_payload(&built_mod.payload, origin)?;
        validate_mod_core(&mod_core_of_built(built_mod), Some(&payload_files))?;
    }
    Ok(())
}

pub fn parse_source_game(input: &str) -> CoreResult<SourceGame> {
    let game: SourceGame = serde_json::from_str(input)
        .map_err(|error| invalid(format!("source game JSON is malformed: {error}")))?;
    validate_source_game(&game)?;
    Ok(game)
}

pub fn validate_source_game(game: &SourceGame) -> CoreResult<()> {
    validate_game_common(
        game.schema_version,
        &game.id,
        &game.title,
        &game.title_el,
        &game.summary_el,
        &game.stores,
        &game.platforms,
        &game.validation,
    )?;
    ensure_unique(game.mods.iter().map(String::as_str), "game.mods")?;
    for mod_id in &game.mods {
        if !is_valid_id(mod_id) {
            return Err(invalid(format!("game.mods contains invalid id {mod_id:?}")));
        }
    }
    Ok(())
}

pub fn parse_source_mod(input: &str) -> CoreResult<SourceMod> {
    let source_mod: SourceMod = serde_json::from_str(input)
        .map_err(|error| invalid(format!("source mod JSON is malformed: {error}")))?;
    validate_source_mod(&source_mod)?;
    Ok(source_mod)
}

pub fn validate_source_mod(source_mod: &SourceMod) -> CoreResult<()> {
    validate_source_payload_ref(&source_mod.payload)?;
    validate_mod_core(&mod_core_of_source(source_mod), None)
}

fn validate_source_payload_ref(payload: &SourcePayloadRef) -> CoreResult<()> {
    if !is_valid_id(&payload.id) {
        return Err(invalid(format!(
            "mod.payload.id is not a valid id: {:?}",
            payload.id
        )));
    }
    if !is_safe_archive_name(&payload.archive) {
        return Err(invalid(format!(
            "mod.payload.archive is not a safe zip file name: {:?}",
            payload.archive
        )));
    }
    if let Some(url) = &payload.url {
        if url.trim() != url {
            return Err(invalid(
                "mod.payload.url must not contain surrounding whitespace",
            ));
        }
        let parsed = Url::parse(url)
            .map_err(|error| invalid(format!("mod.payload.url is not a valid URL: {error}")))?;
        if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
            return Err(invalid(
                "mod.payload.url must be an absolute http(s) URL with a host",
            ));
        }
    }
    Ok(())
}

/// Resolve the requested recipe style, defaulting to the first style when omitted.
pub fn resolve_recipe_style<'a>(
    recipe: &'a Recipe,
    style_id: Option<&str>,
) -> CoreResult<&'a RecipeStyle> {
    match style_id {
        Some(id) => recipe
            .styles
            .iter()
            .find(|style| style.id == id)
            .ok_or_else(|| CoreError::mod_style_unknown(format!("recipe has no style {id:?}"))),
        None => recipe
            .styles
            .first()
            .ok_or_else(|| invalid("recipe.styles must not be empty")),
    }
}

struct ModCore<'a> {
    schema_version: u32,
    game_id: &'a str,
    id: &'a str,
    name_el: &'a str,
    summary_el: &'a str,
    recipe: &'a Recipe,
    backup: &'a BackupConfig,
    notes_el: &'a [String],
    changelog_el: &'a [ChangelogEntry],
    credits_ref: &'a str,
    license: &'a str,
}

fn mod_core_of_built(built_mod: &BuiltMod) -> ModCore<'_> {
    ModCore {
        schema_version: built_mod.schema_version,
        game_id: &built_mod.game_id,
        id: &built_mod.id,
        name_el: &built_mod.name_el,
        summary_el: &built_mod.summary_el,
        recipe: &built_mod.recipe,
        backup: &built_mod.backup,
        notes_el: &built_mod.notes_el,
        changelog_el: &built_mod.changelog_el,
        credits_ref: &built_mod.credits_ref,
        license: &built_mod.license,
    }
}

fn mod_core_of_source(source_mod: &SourceMod) -> ModCore<'_> {
    ModCore {
        schema_version: source_mod.schema_version,
        game_id: &source_mod.game_id,
        id: &source_mod.id,
        name_el: &source_mod.name_el,
        summary_el: &source_mod.summary_el,
        recipe: &source_mod.recipe,
        backup: &source_mod.backup,
        notes_el: &source_mod.notes_el,
        changelog_el: &source_mod.changelog_el,
        credits_ref: &source_mod.credits_ref,
        license: &source_mod.license,
    }
}

#[allow(clippy::too_many_arguments)]
fn validate_game_common(
    schema_version: u32,
    id: &str,
    title: &str,
    title_el: &str,
    summary_el: &str,
    stores: &[GameStore],
    platforms: &[Platform],
    validation: &GameValidation,
) -> CoreResult<()> {
    if schema_version != CATALOG_SCHEMA_VERSION {
        return Err(invalid(format!(
            "game schema_version must be {CATALOG_SCHEMA_VERSION}, got {schema_version}"
        )));
    }
    if !is_valid_id(id) {
        return Err(invalid(format!("game.id is not a valid id: {id:?}")));
    }
    require_text(title, "game.title")?;
    require_text(title_el, "game.title_el")?;
    require_text(summary_el, "game.summary_el")?;

    if stores.is_empty() {
        return Err(invalid("game.stores must not be empty"));
    }
    for (index, store) in stores.iter().enumerate() {
        if let Some(app_id) = &store.app_id {
            if app_id.is_empty() || !app_id.bytes().all(|byte| byte.is_ascii_digit()) {
                return Err(invalid(format!(
                    "game.stores[{index}].app_id must contain only digits"
                )));
            }
        }
        ensure_unique(
            store.steam_dir_hints.iter().map(String::as_str),
            &format!("game.stores[{index}].steam_dir_hints"),
        )?;
        for hint in &store.steam_dir_hints {
            if hint.is_empty() {
                return Err(invalid(format!(
                    "game.stores[{index}].steam_dir_hints contains an empty hint"
                )));
            }
        }
    }

    if platforms.is_empty() {
        return Err(invalid("game.platforms must not be empty"));
    }
    ensure_unique(
        platforms.iter().map(|platform| platform.as_str()),
        "game.platforms",
    )?;

    if validation.strong_markers.is_empty() {
        return Err(invalid("game.validation.strong_markers must not be empty"));
    }
    ensure_unique(
        validation.strong_markers.iter().map(String::as_str),
        "game.validation.strong_markers",
    )?;
    for marker in &validation.strong_markers {
        if !is_safe_posix_rel_path(marker) {
            return Err(invalid(format!(
                "game.validation.strong_markers contains an unsafe path: {marker:?}"
            )));
        }
    }
    ensure_unique(
        validation.loose_globs.iter().map(String::as_str),
        "game.validation.loose_globs",
    )?;
    for glob in &validation.loose_globs {
        if !is_safe_glob(glob) {
            return Err(invalid(format!(
                "game.validation.loose_globs contains an unsafe glob: {glob:?}"
            )));
        }
    }
    Ok(())
}

fn validate_mod_core(
    core: &ModCore<'_>,
    recipe_payload_files: Option<&BTreeSet<String>>,
) -> CoreResult<()> {
    if core.schema_version != CATALOG_SCHEMA_VERSION {
        return Err(invalid(format!(
            "mod schema_version must be {CATALOG_SCHEMA_VERSION}, got {}",
            core.schema_version
        )));
    }
    if !is_valid_id(core.game_id) {
        return Err(invalid(format!(
            "mod.game_id is not a valid id: {:?}",
            core.game_id
        )));
    }
    if !is_valid_id(core.id) {
        return Err(invalid(format!("mod.id is not a valid id: {:?}", core.id)));
    }
    require_text(core.name_el, "mod.name_el")?;
    require_text(core.summary_el, "mod.summary_el")?;
    for (index, note) in core.notes_el.iter().enumerate() {
        require_text(note, &format!("mod.notes_el[{index}]"))?;
    }
    for (index, entry) in core.changelog_el.iter().enumerate() {
        if entry.items_el.is_empty() {
            return Err(invalid(format!(
                "mod.changelog_el[{index}].items_el must not be empty"
            )));
        }
        for (item_index, item) in entry.items_el.iter().enumerate() {
            require_text(
                item,
                &format!("mod.changelog_el[{index}].items_el[{item_index}]"),
            )?;
        }
    }
    if !is_safe_posix_rel_path(core.credits_ref) {
        return Err(invalid(format!(
            "mod.credits_ref is not a safe relative POSIX path: {:?}",
            core.credits_ref
        )));
    }
    require_text(core.license, "mod.license")?;
    validate_recipe(core.recipe, recipe_payload_files)?;
    validate_backup(core.backup)?;
    Ok(())
}

fn validate_recipe(recipe: &Recipe, payload_files: Option<&BTreeSet<String>>) -> CoreResult<()> {
    if recipe.styles.is_empty() {
        return Err(invalid("recipe.styles must not be empty"));
    }
    validate_config_line(&recipe.config_line)?;
    let mut style_ids = BTreeSet::new();
    for (style_index, style) in recipe.styles.iter().enumerate() {
        if !is_valid_id(&style.id) {
            return Err(invalid(format!(
                "recipe.styles[{style_index}].id is not a valid id: {:?}",
                style.id
            )));
        }
        if !style_ids.insert(style.id.as_str()) {
            return Err(invalid(format!(
                "recipe.styles contains duplicate style id {:?}",
                style.id
            )));
        }
        require_text(
            &style.name_el,
            &format!("recipe.styles[{style_index}].name_el"),
        )?;
        require_text(
            &style.description_el,
            &format!("recipe.styles[{style_index}].description_el"),
        )?;
        if style.files.is_empty() {
            return Err(invalid(format!(
                "recipe.styles[{style_index}].files must not be empty"
            )));
        }
        let mut dests = BTreeSet::new();
        for (file_index, file) in style.files.iter().enumerate() {
            validate_recipe_file(
                file,
                &format!("recipe.styles[{style_index}].files"),
                file_index,
                payload_files,
            )?;
            if !dests.insert(file.dest.as_str()) {
                return Err(invalid(format!(
                    "recipe.styles[{style_index}].files contains duplicate destination {:?}",
                    file.dest
                )));
            }
        }
        if let Some(compat) = &style.compat_archive_mode {
            validate_compat_archive_mode(
                compat,
                &format!("recipe.styles[{style_index}].compat_archive_mode"),
                payload_files,
            )?;
        }
    }
    Ok(())
}

fn validate_recipe_file(
    file: &RecipeFile,
    field: &str,
    index: usize,
    payload_files: Option<&BTreeSet<String>>,
) -> CoreResult<()> {
    if !is_safe_file_name(&file.payload_file) {
        return Err(invalid(format!(
            "{field}[{index}].payload_file is not a safe file name: {:?}",
            file.payload_file
        )));
    }
    if !is_safe_posix_rel_path(&file.dest) {
        return Err(invalid(format!(
            "{field}[{index}].dest is not a safe relative POSIX path: {:?}",
            file.dest
        )));
    }
    if let Some(payload_files) = payload_files {
        if !payload_files.contains(&file.payload_file) {
            return Err(invalid(format!(
                "{field}[{index}].payload_file {:?} is not present in payload.files",
                file.payload_file
            )));
        }
    }
    Ok(())
}

fn validate_config_line(config_line: &ConfigLine) -> CoreResult<()> {
    if !is_safe_posix_rel_path(&config_line.path) {
        return Err(invalid(format!(
            "recipe.config_line.path is not a safe relative POSIX path: {:?}",
            config_line.path
        )));
    }
    if config_line.path != ARCHCFG_REL {
        return Err(invalid(format!(
            "recipe.config_line.path must be {ARCHCFG_REL:?}, got {:?}",
            config_line.path
        )));
    }
    if config_line.line.is_empty()
        || config_line.line.contains('\r')
        || config_line.line.contains('\n')
    {
        return Err(invalid(
            "recipe.config_line.line must be a single non-empty line",
        ));
    }
    let line = config_line.line.trim();
    if line != OVERLAY_LINE && line != "../el_overlay" {
        return Err(invalid(format!(
            "recipe.config_line.line must be {OVERLAY_LINE:?}, got {:?}",
            config_line.line
        )));
    }
    if !config_line.require_crlf {
        return Err(invalid("recipe.config_line.require_crlf must be true"));
    }
    Ok(())
}

fn validate_compat_archive_mode(
    compat: &CompatArchiveMode,
    field: &str,
    payload_files: Option<&BTreeSet<String>>,
) -> CoreResult<()> {
    if compat.required_payload_files.is_empty() {
        return Err(invalid(format!(
            "{field}.required_payload_files must not be empty"
        )));
    }
    ensure_unique(
        compat.required_payload_files.iter().map(String::as_str),
        &format!("{field}.required_payload_files"),
    )?;
    for name in &compat.required_payload_files {
        if !is_safe_file_name(name) {
            return Err(invalid(format!(
                "{field}.required_payload_files contains an unsafe file name: {name:?}"
            )));
        }
        if let Some(payload_files) = payload_files {
            if !payload_files.contains(name) {
                return Err(invalid(format!(
                    "compat archive mode requires payload file {name:?}, which is not in payload.files"
                )));
            }
        }
    }
    Ok(())
}

fn validate_backup(backup: &BackupConfig) -> CoreResult<()> {
    if !is_safe_file_name(&backup.dir) {
        return Err(invalid(format!(
            "backup.dir is not a safe directory name: {:?}",
            backup.dir
        )));
    }
    ensure_unique(
        backup.legacy_dirs.iter().map(String::as_str),
        "backup.legacy_dirs",
    )?;
    for legacy_dir in &backup.legacy_dirs {
        if !is_safe_file_name(legacy_dir) {
            return Err(invalid(format!(
                "backup.legacy_dirs contains an unsafe directory name: {legacy_dir:?}"
            )));
        }
    }
    Ok(())
}

fn validate_payload(payload: &PayloadSpec, origin: CatalogOrigin) -> CoreResult<BTreeSet<String>> {
    validate_payload_url(&payload.url, origin)?;
    if !is_sha256_hex(&payload.sha256) {
        return Err(invalid(
            "payload.sha256 must be 64 lowercase hexadecimal characters",
        ));
    }
    if payload.size == 0 {
        return Err(invalid("payload.size must be greater than 0"));
    }
    if payload.files.is_empty() {
        return Err(invalid("payload.files must not be empty"));
    }
    let mut names = BTreeSet::new();
    for (index, file) in payload.files.iter().enumerate() {
        validate_payload_file(file, index)?;
        if !names.insert(file.name.clone()) {
            return Err(invalid(format!(
                "payload.files contains duplicate file name {:?}",
                file.name
            )));
        }
    }
    Ok(names)
}

fn validate_payload_file(file: &PayloadFile, index: usize) -> CoreResult<()> {
    if !is_safe_file_name(&file.name) {
        return Err(invalid(format!(
            "payload.files[{index}].name is not a safe file name: {:?}",
            file.name
        )));
    }
    if !is_sha256_hex(&file.sha256) {
        return Err(invalid(format!(
            "payload.files[{index}].sha256 must be 64 lowercase hexadecimal characters"
        )));
    }
    if file.size == 0 {
        return Err(invalid(format!(
            "payload.files[{index}].size must be greater than 0"
        )));
    }
    Ok(())
}

fn validate_payload_url(value: &str, origin: CatalogOrigin) -> CoreResult<()> {
    if value.trim() != value {
        return Err(invalid(
            "payload.url must not contain surrounding whitespace",
        ));
    }
    let url = Url::parse(value)
        .map_err(|error| invalid(format!("payload.url is not a valid URL: {error}")))?;
    match url.scheme() {
        "http" | "https" => {
            if url.host_str().is_none() {
                return Err(invalid("payload.url must include a host"));
            }
        }
        "file" => {
            if origin != CatalogOrigin::LocalFile {
                return Err(invalid(
                    "file:// payload URLs are allowed only when the catalog comes from a local file",
                ));
            }
            if let Some(host) = url.host_str() {
                if !host.is_empty() && !host.eq_ignore_ascii_case("localhost") {
                    return Err(invalid(
                        "file:// payload URL must be local (no remote host)",
                    ));
                }
            }
            if url.path().is_empty() || url.path() == "/" {
                return Err(invalid("file:// payload URL must include a file path"));
            }
        }
        scheme => {
            return Err(invalid(format!(
                "payload.url scheme {scheme:?} is not allowed"
            )));
        }
    }
    Ok(())
}

fn validate_site_url(value: &str) -> CoreResult<()> {
    if value.trim() != value {
        return Err(invalid("site_url must not contain surrounding whitespace"));
    }
    let url = Url::parse(value)
        .map_err(|error| invalid(format!("site_url is not a valid URL: {error}")))?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err(invalid("site_url must be an absolute http(s) URL"));
    }
    Ok(())
}

fn require_text(value: &str, field: &str) -> CoreResult<()> {
    if value.trim().is_empty() {
        return Err(invalid(format!("{field} must not be empty")));
    }
    Ok(())
}

fn ensure_unique<'a>(values: impl IntoIterator<Item = &'a str>, field: &str) -> CoreResult<()> {
    let mut seen = BTreeSet::new();
    for value in values {
        if !seen.insert(value) {
            return Err(invalid(format!(
                "{field} contains duplicate value {value:?}"
            )));
        }
    }
    Ok(())
}

fn is_safe_glob(value: &str) -> bool {
    if value.is_empty() || value.starts_with('/') || value.contains('\\') || value.contains("//") {
        return false;
    }
    value.split('/').all(|segment| {
        let bytes = segment.as_bytes();
        let Some(first) = bytes.first() else {
            return false;
        };
        is_glob_start(*first) && bytes.iter().all(|byte| is_glob_byte(*byte))
    })
}

fn is_glob_start(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'*' | b'+' | b'-')
}

fn is_glob_byte(byte: u8) -> bool {
    is_glob_start(byte) || byte == b'.'
}

fn is_safe_archive_name(value: &str) -> bool {
    value.len() > 4
        && value.ends_with(".zip")
        && value
            .as_bytes()
            .first()
            .is_some_and(|byte| byte.is_ascii_alphanumeric())
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-'))
}

fn invalid(detail: impl Into<String>) -> CoreError {
    CoreError::catalog_invalid(detail)
}
