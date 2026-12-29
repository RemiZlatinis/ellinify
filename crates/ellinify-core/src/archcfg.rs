use crate::types::ArchCfgStrategy;

pub const OVERLAY_LINE: &str = crate::config::OVERLAY_LINE;
pub const OVERLAY_LINE_FORWARD: &str = "../el_overlay";
pub const HOTCHUNK_LINE: &str = "..\\hotchunk.arch06";
pub const HOTCHUNK_LINE_FORWARD: &str = "../hotchunk.arch06";

pub const OVERLAY_MARKER_LINES: [&str; 2] = [OVERLAY_LINE, OVERLAY_LINE_FORWARD];
pub const HOTCHUNK_ANCHOR_LINES: [&str; 2] = [HOTCHUNK_LINE, HOTCHUNK_LINE_FORWARD];

const OVERLAY_LINE_BYTES: &[u8] = b"..\\el_overlay";
const OVERLAY_LINE_ALT_BYTES: &[u8] = b"../el_overlay";
const HOTCHUNK_LINE_BYTES: &[u8] = b"..\\hotchunk.arch06";
const HOTCHUNK_LINE_ALT_BYTES: &[u8] = b"../hotchunk.arch06";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArchCfgState {
    pub present: bool,
    pub active: bool,
    pub marker_indices: Vec<usize>,
    pub anchor_index: Option<usize>,
    pub expected_index: usize,
    pub crlf_ok: bool,
    pub lf_only_lines: usize,
}

fn line_content(raw_line: &[u8]) -> &[u8] {
    raw_line.strip_suffix(b"\r").unwrap_or(raw_line)
}

fn is_legacy_whitespace(byte: u8) -> bool {
    matches!(byte, b' ' | b'\t' | b'\n' | b'\r' | 0x0b | 0x0c)
}

fn trim_legacy(mut value: &[u8]) -> &[u8] {
    while let Some((&first, rest)) = value.split_first() {
        if is_legacy_whitespace(first) {
            value = rest;
        } else {
            break;
        }
    }
    while let Some((&last, rest)) = value.split_last() {
        if is_legacy_whitespace(last) {
            value = rest;
        } else {
            break;
        }
    }
    value
}

fn normalized_line(raw_line: &[u8]) -> &[u8] {
    trim_legacy(line_content(raw_line))
}

pub fn is_marker_line(raw_line: &[u8]) -> bool {
    let content = normalized_line(raw_line);
    content.eq_ignore_ascii_case(OVERLAY_LINE_BYTES)
        || content.eq_ignore_ascii_case(OVERLAY_LINE_ALT_BYTES)
}

pub fn is_hotchunk_line(raw_line: &[u8]) -> bool {
    let content = normalized_line(raw_line);
    content.eq_ignore_ascii_case(HOTCHUNK_LINE_BYTES)
        || content.eq_ignore_ascii_case(HOTCHUNK_LINE_ALT_BYTES)
}

fn is_blank_line(raw_line: &[u8]) -> bool {
    normalized_line(raw_line).is_empty()
}

fn split_lines(data: &[u8]) -> Vec<&[u8]> {
    data.split(|byte| *byte == b'\n').collect()
}

fn last_nonblank_index(lines: &[&[u8]], exclude_markers: bool) -> Option<usize> {
    lines.iter().enumerate().rev().find_map(|(index, line)| {
        if is_blank_line(line) || (exclude_markers && is_marker_line(line)) {
            None
        } else {
            Some(index)
        }
    })
}

fn last_hotchunk_index(lines: &[&[u8]]) -> Option<usize> {
    lines
        .iter()
        .enumerate()
        .rev()
        .find_map(|(index, line)| is_hotchunk_line(line).then_some(index))
}

fn append_marker_position(data: &[u8]) -> usize {
    let newline_count = data.iter().filter(|byte| **byte == b'\n').count();
    if data.is_empty() || data.ends_with(b"\n") {
        newline_count
    } else {
        newline_count + 1
    }
}

fn append_marker_line(data: &[u8]) -> Vec<u8> {
    if data.is_empty() {
        let mut output = Vec::with_capacity(OVERLAY_LINE_BYTES.len() + 2);
        output.extend_from_slice(OVERLAY_LINE_BYTES);
        output.extend_from_slice(b"\r\n");
        return output;
    }
    let mut output = Vec::with_capacity(data.len() + OVERLAY_LINE_BYTES.len() + 4);
    output.extend_from_slice(data);
    if !data.ends_with(b"\n") {
        output.extend_from_slice(b"\r\n");
    }
    output.extend_from_slice(OVERLAY_LINE_BYTES);
    output.extend_from_slice(b"\r\n");
    output
}

fn insert_marker_line(data: &[u8]) -> Vec<u8> {
    if data.is_empty() {
        let mut output = Vec::with_capacity(OVERLAY_LINE_BYTES.len() + 2);
        output.extend_from_slice(OVERLAY_LINE_BYTES);
        output.extend_from_slice(b"\r\n");
        return output;
    }
    let lines = split_lines(data);
    let anchor = last_hotchunk_index(&lines).or_else(|| last_nonblank_index(&lines, true));
    let Some(anchor) = anchor else {
        let mut output = Vec::with_capacity(OVERLAY_LINE_BYTES.len() + 2 + data.len());
        output.extend_from_slice(OVERLAY_LINE_BYTES);
        output.extend_from_slice(b"\r\n");
        output.extend_from_slice(data);
        return output;
    };
    if anchor == lines.len() - 1 {
        let mut output = Vec::with_capacity(data.len() + OVERLAY_LINE_BYTES.len() + 4);
        output.extend_from_slice(data);
        output.extend_from_slice(b"\r\n");
        output.extend_from_slice(OVERLAY_LINE_BYTES);
        output.extend_from_slice(b"\r\n");
        return output;
    }
    let mut output = Vec::with_capacity(data.len() + OVERLAY_LINE_BYTES.len() + 3);
    for (index, line) in lines.iter().enumerate() {
        if index > 0 {
            output.push(b'\n');
        }
        if index == anchor + 1 {
            output.extend_from_slice(OVERLAY_LINE_BYTES);
            output.extend_from_slice(b"\r\n");
        }
        output.extend_from_slice(line);
    }
    output
}

pub fn archcfg_state(data: &[u8], strategy: ArchCfgStrategy) -> ArchCfgState {
    let lines = split_lines(data);
    let marker_indices: Vec<usize> = lines
        .iter()
        .enumerate()
        .filter_map(|(index, line)| is_marker_line(line).then_some(index))
        .collect();
    let lf_only_lines = if lines.len() > 1 {
        lines[..lines.len() - 1]
            .iter()
            .filter(|line| !line.ends_with(b"\r"))
            .count()
    } else {
        0
    };
    let crlf_ok = lf_only_lines == 0;
    let present = !marker_indices.is_empty();

    let (anchor_index, expected_index, active) = match strategy {
        ArchCfgStrategy::AppendEnd => {
            let last_nonblank = last_nonblank_index(&lines, false);
            let active = marker_indices.len() == 1 && last_nonblank == Some(marker_indices[0]);
            let anchor_index = last_nonblank_index(&lines, true);
            let expected_index = if active {
                marker_indices[0]
            } else {
                let base = if present {
                    strip_marker_lines(data).0
                } else {
                    data.to_vec()
                };
                append_marker_position(&base)
            };
            (anchor_index, expected_index, active)
        }
        ArchCfgStrategy::InsertAfterHotChunk => {
            let hotchunk = last_hotchunk_index(&lines);
            let anchor_index = hotchunk.or_else(|| last_nonblank_index(&lines, true));
            let expected_index = anchor_index.map(|anchor| anchor + 1).unwrap_or(0);
            let after_hotchunk = match hotchunk {
                None => true,
                Some(index) => marker_indices.first().is_some_and(|marker| *marker > index),
            };
            let active =
                marker_indices.len() == 1 && marker_indices[0] == expected_index && after_hotchunk;
            (anchor_index, expected_index, active)
        }
    };

    ArchCfgState {
        present,
        active,
        marker_indices,
        anchor_index,
        expected_index,
        crlf_ok,
        lf_only_lines,
    }
}

pub fn strip_marker_lines(data: &[u8]) -> (Vec<u8>, usize) {
    let lines = split_lines(data);
    let kept: Vec<&[u8]> = lines
        .iter()
        .copied()
        .filter(|line| !is_marker_line(line))
        .collect();
    let removed = lines.len() - kept.len();
    let mut output = Vec::with_capacity(data.len());
    for (index, line) in kept.iter().enumerate() {
        if index > 0 {
            output.push(b'\n');
        }
        output.extend_from_slice(line);
    }
    (output, removed)
}

pub fn archcfg_install_bytes(original: &[u8], strategy: ArchCfgStrategy) -> Vec<u8> {
    let state = archcfg_state(original, strategy);
    if state.active {
        return original.to_vec();
    }
    let base = if state.present {
        strip_marker_lines(original).0
    } else {
        original.to_vec()
    };
    match strategy {
        ArchCfgStrategy::AppendEnd => append_marker_line(&base),
        ArchCfgStrategy::InsertAfterHotChunk => insert_marker_line(&base),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marker_and_hotchunk_matching_trims_and_ignores_case() {
        assert!(is_marker_line(b"..\\el_overlay\r"));
        assert!(is_marker_line(b"../el_overlay"));
        assert!(is_marker_line(b"  ..\\EL_OVERLAY \t\r"));
        assert!(is_marker_line(b"..\\el_overlay\r\r"));
        assert!(!is_marker_line(b"..\\el_overlay_extra"));
        assert!(!is_marker_line(b"; ..\\el_overlay"));
        assert!(is_hotchunk_line(b"..\\HotChunk.Arch06\r"));
        assert!(is_hotchunk_line(b"  ../HOTCHUNK.ARCH06\t"));
        assert!(!is_hotchunk_line(b"..\\HotChunk.Arch05"));
    }

    #[test]
    fn state_reports_markers_anchor_and_boundaries() {
        let som = concat!("..\\Game\r\n", "..\\x64\r\n", "\r\n").as_bytes();
        let state = archcfg_state(som, ArchCfgStrategy::AppendEnd);
        assert!(!state.present);
        assert!(!state.active);
        assert!(state.marker_indices.is_empty());
        assert_eq!(state.anchor_index, Some(1));
        assert_eq!(state.expected_index, 3);
        assert!(state.crlf_ok);
        assert_eq!(state.lf_only_lines, 0);

        let sow = concat!(
            "..\\Game\r\n",
            "..\\HotChunk.Arch06\r\n",
            "..\\el_overlay\r\n",
            "..\\HighMip.Arch06\r\n",
        )
        .as_bytes();
        let state = archcfg_state(sow, ArchCfgStrategy::InsertAfterHotChunk);
        assert!(state.present);
        assert!(state.active);
        assert_eq!(state.marker_indices, vec![2]);
        assert_eq!(state.anchor_index, Some(1));
        assert_eq!(state.expected_index, 2);
        assert!(state.crlf_ok);
    }

    #[test]
    fn crlf_counting_matches_legacy_lines_slice() {
        let state = archcfg_state(b"a\r\nb\nc", ArchCfgStrategy::AppendEnd);
        assert!(!state.crlf_ok);
        assert_eq!(state.lf_only_lines, 1);
        let state = archcfg_state(b"\n", ArchCfgStrategy::AppendEnd);
        assert!(!state.crlf_ok);
        assert_eq!(state.lf_only_lines, 1);
        let state = archcfg_state(b"", ArchCfgStrategy::AppendEnd);
        assert!(state.crlf_ok);
        assert_eq!(state.lf_only_lines, 0);
        let state = archcfg_state(b"a\n", ArchCfgStrategy::InsertAfterHotChunk);
        assert!(!state.crlf_ok);
        assert_eq!(state.lf_only_lines, 1);
    }

    #[test]
    fn strip_removes_only_marker_lines_and_preserves_other_bytes() {
        let data = b"a\r\n  ..\\EL_OVERLAY \r\nb\n../el_overlay\r\nc";
        let (stripped, removed) = strip_marker_lines(data);
        assert_eq!(removed, 2);
        assert_eq!(stripped, b"a\r\nb\nc");
        let (stripped, removed) = strip_marker_lines(b"..\\el_overlay\r\n");
        assert_eq!(removed, 1);
        assert!(stripped.is_empty());
    }
}
