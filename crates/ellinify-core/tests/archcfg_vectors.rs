use ellinify_core::archcfg::{
    archcfg_install_bytes, archcfg_state, is_hotchunk_line, is_marker_line, strip_marker_lines,
};
use ellinify_core::testkit;
use ellinify_core::types::ArchCfgStrategy::{AppendEnd, InsertAfterHotChunk};

struct InstallVector {
    name: &'static str,
    input: &'static [u8],
    expected: &'static [u8],
    present: bool,
    active: bool,
    markers: &'static [usize],
    crlf_ok: bool,
    lf_only: usize,
}

const SOM_VECTORS: &[InstallVector] = &[
    InstallVector {
        name: "empty",
        input: b"",
        expected: b"..\\el_overlay\r\n",
        present: false,
        active: false,
        markers: &[],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "no_trailing_newline",
        input: b"..\\Game",
        expected: b"..\\Game\r\n..\\el_overlay\r\n",
        present: false,
        active: false,
        markers: &[],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "trailing_crlf",
        input: b"..\\Game\r\n",
        expected: b"..\\Game\r\n..\\el_overlay\r\n",
        present: false,
        active: false,
        markers: &[],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "blank_last_line",
        input: b"..\\Game\r\n\r\n",
        expected: b"..\\Game\r\n\r\n..\\el_overlay\r\n",
        present: false,
        active: false,
        markers: &[],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "already_active",
        input: b"..\\Game\r\n..\\el_overlay\r\n",
        expected: b"..\\Game\r\n..\\el_overlay\r\n",
        present: true,
        active: true,
        markers: &[1],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "active_with_trailing_blank",
        input: b"..\\Game\r\n..\\el_overlay\r\n\r\n",
        expected: b"..\\Game\r\n..\\el_overlay\r\n\r\n",
        present: true,
        active: true,
        markers: &[1],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "duplicate_markers",
        input: b"..\\Game\r\n..\\el_overlay\r\n..\\el_overlay\r\n",
        expected: b"..\\Game\r\n..\\el_overlay\r\n",
        present: true,
        active: false,
        markers: &[1, 2],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "marker_moved",
        input: b"..\\el_overlay\r\n..\\Game\r\n",
        expected: b"..\\Game\r\n..\\el_overlay\r\n",
        present: true,
        active: false,
        markers: &[0],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "marker_uppercase_whitespace",
        input: b"..\\Game\r\n  ..\\EL_OVERLAY \t\r\n",
        expected: b"..\\Game\r\n  ..\\EL_OVERLAY \t\r\n",
        present: true,
        active: true,
        markers: &[1],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "marker_forward_slash",
        input: b"../el_overlay\r\n..\\Game\r\n",
        expected: b"..\\Game\r\n..\\el_overlay\r\n",
        present: true,
        active: false,
        markers: &[0],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "marker_at_end_no_newline",
        input: b"..\\Game\r\n..\\el_overlay",
        expected: b"..\\Game\r\n..\\el_overlay",
        present: true,
        active: true,
        markers: &[1],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "marker_only_no_newline",
        input: b"..\\el_overlay",
        expected: b"..\\el_overlay",
        present: true,
        active: true,
        markers: &[0],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "blank_lines_only",
        input: b"\r\n\r\n",
        expected: b"\r\n\r\n..\\el_overlay\r\n",
        present: false,
        active: false,
        markers: &[],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "lf_mixed",
        input: b"..\\Game\n..\\x64\r\n",
        expected: b"..\\Game\n..\\x64\r\n..\\el_overlay\r\n",
        present: false,
        active: false,
        markers: &[],
        crlf_ok: false,
        lf_only: 1,
    },
];

const SOW_VECTORS: &[InstallVector] = &[
    InstallVector {
        name: "empty",
        input: b"",
        expected: b"..\\el_overlay\r\n",
        present: false,
        active: false,
        markers: &[],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "no_trailing_newline",
        input: b"..\\Game",
        expected: b"..\\Game\r\n..\\el_overlay\r\n",
        present: false,
        active: false,
        markers: &[],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "trailing_crlf",
        input: b"..\\Game\r\n",
        expected: b"..\\Game\r\n..\\el_overlay\r\n",
        present: false,
        active: false,
        markers: &[],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "hotchunk_with_lines_after",
        input: b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\HighMip.Arch06\r\n\r\n",
        expected:
            b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\el_overlay\r\n..\\HighMip.Arch06\r\n\r\n",
        present: false,
        active: false,
        markers: &[],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "hotchunk_lower_forward_whitespace",
        input: b"..\\Game\r\n ../hotchunk.arch06 \r\n..\\HighMip.Arch06\r\n",
        expected: b"..\\Game\r\n ../hotchunk.arch06 \r\n..\\el_overlay\r\n..\\HighMip.Arch06\r\n",
        present: false,
        active: false,
        markers: &[],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "duplicate_hotchunk",
        input: b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\HighMip.Arch06\r\n..\\HotChunk.Arch06\r\n..\\Last.Arch06\r\n",
        expected:
            b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\HighMip.Arch06\r\n..\\HotChunk.Arch06\r\n..\\el_overlay\r\n..\\Last.Arch06\r\n",
        present: false,
        active: false,
        markers: &[],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "already_active",
        input: b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\el_overlay\r\n..\\HighMip.Arch06\r\n",
        expected: b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\el_overlay\r\n..\\HighMip.Arch06\r\n",
        present: true,
        active: true,
        markers: &[2],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "active_with_trailing_blank",
        input: b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\el_overlay\r\n\r\n",
        expected: b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\el_overlay\r\n\r\n",
        present: true,
        active: true,
        markers: &[2],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "marker_before_hotchunk",
        input: b"..\\el_overlay\r\n..\\Game\r\n..\\HotChunk.Arch06\r\n..\\After.Arch06\r\n",
        expected: b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\el_overlay\r\n..\\After.Arch06\r\n",
        present: true,
        active: false,
        markers: &[0],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "no_hotchunk_marker_active",
        input: b"..\\Game\r\n..\\el_overlay\r\n\r\n",
        expected: b"..\\Game\r\n..\\el_overlay\r\n\r\n",
        present: true,
        active: true,
        markers: &[1],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "no_hotchunk_marker_moved",
        input: b"..\\el_overlay\r\n..\\Game\r\n",
        expected: b"..\\Game\r\n..\\el_overlay\r\n",
        present: true,
        active: false,
        markers: &[0],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "blank_lines_only",
        input: b"\r\n\r\n",
        expected: b"..\\el_overlay\r\n\r\n\r\n",
        present: false,
        active: false,
        markers: &[],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "marker_only",
        input: b"..\\el_overlay\r\n",
        expected: b"..\\el_overlay\r\n",
        present: true,
        active: true,
        markers: &[0],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "duplicate_markers",
        input: b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\el_overlay\r\n..\\el_overlay\r\n",
        expected: b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\el_overlay\r\n",
        present: true,
        active: false,
        markers: &[2, 3],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "no_trailing_newline_after_hotchunk",
        input: b"..\\Game\r\n..\\HotChunk.Arch06",
        expected: b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\el_overlay\r\n",
        present: false,
        active: false,
        markers: &[],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "no_trailing_newline_marker_after_hotchunk",
        input: b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\el_overlay",
        expected: b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\el_overlay",
        present: true,
        active: true,
        markers: &[2],
        crlf_ok: true,
        lf_only: 0,
    },
    InstallVector {
        name: "lf_mixed",
        input: b"..\\Game\n..\\HotChunk.Arch06\r\n",
        expected: b"..\\Game\n..\\HotChunk.Arch06\r\n..\\el_overlay\r\n",
        present: false,
        active: false,
        markers: &[],
        crlf_ok: false,
        lf_only: 1,
    },
];

#[test]
fn som_install_and_state_vectors_match_legacy_python() {
    for vector in SOM_VECTORS {
        let state = archcfg_state(vector.input, AppendEnd);
        assert_eq!(state.present, vector.present, "{}: present", vector.name);
        assert_eq!(state.active, vector.active, "{}: active", vector.name);
        assert_eq!(
            state.marker_indices.as_slice(),
            vector.markers,
            "{}: markers",
            vector.name
        );
        assert_eq!(state.crlf_ok, vector.crlf_ok, "{}: crlf_ok", vector.name);
        assert_eq!(
            state.lf_only_lines, vector.lf_only,
            "{}: lf_only_lines",
            vector.name
        );

        let installed = archcfg_install_bytes(vector.input, AppendEnd);
        assert_eq!(installed, vector.expected, "{}: install bytes", vector.name);
        let second = archcfg_install_bytes(&installed, AppendEnd);
        assert_eq!(second, installed, "{}: idempotent", vector.name);
        let installed_state = archcfg_state(&installed, AppendEnd);
        assert!(
            installed_state.active,
            "{}: installed state active",
            vector.name
        );
    }
}

#[test]
fn sow_install_and_state_vectors_match_legacy_python() {
    for vector in SOW_VECTORS {
        let state = archcfg_state(vector.input, InsertAfterHotChunk);
        assert_eq!(state.present, vector.present, "{}: present", vector.name);
        assert_eq!(state.active, vector.active, "{}: active", vector.name);
        assert_eq!(
            state.marker_indices.as_slice(),
            vector.markers,
            "{}: markers",
            vector.name
        );
        assert_eq!(state.crlf_ok, vector.crlf_ok, "{}: crlf_ok", vector.name);
        assert_eq!(
            state.lf_only_lines, vector.lf_only,
            "{}: lf_only_lines",
            vector.name
        );

        let installed = archcfg_install_bytes(vector.input, InsertAfterHotChunk);
        assert_eq!(installed, vector.expected, "{}: install bytes", vector.name);
        let second = archcfg_install_bytes(&installed, InsertAfterHotChunk);
        assert_eq!(second, installed, "{}: idempotent", vector.name);
        let installed_state = archcfg_state(&installed, InsertAfterHotChunk);
        assert!(
            installed_state.active,
            "{}: installed state active",
            vector.name
        );
    }
}

#[test]
fn som_state_anchor_and_expected_index_are_consistent() {
    let state = archcfg_state(b"", AppendEnd);
    assert_eq!(state.anchor_index, None);
    assert_eq!(state.expected_index, 0);

    let state = archcfg_state(b"..\\Game\r\n", AppendEnd);
    assert_eq!(state.anchor_index, Some(0));
    assert_eq!(state.expected_index, 1);

    let state = archcfg_state(b"..\\Game\r\n\r\n", AppendEnd);
    assert_eq!(state.anchor_index, Some(0));
    assert_eq!(state.expected_index, 2);

    let state = archcfg_state(b"..\\el_overlay\r\n..\\Game\r\n", AppendEnd);
    assert_eq!(state.anchor_index, Some(1));
    assert_eq!(state.expected_index, 1);

    let state = archcfg_state(b"..\\Game\r\n..\\el_overlay\r\n", AppendEnd);
    assert_eq!(state.anchor_index, Some(0));
    assert_eq!(state.expected_index, 1);
}

#[test]
fn sow_state_anchor_and_expected_index_match_legacy() {
    let cases: &[(&[u8], Option<usize>, usize)] = &[
        (b"", None, 0),
        (b"..\\Game\r\n", Some(0), 1),
        (
            b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\HighMip.Arch06\r\n",
            Some(1),
            2,
        ),
        (
            b"..\\Game\r\n..\\HotChunk.Arch06\r\n..\\HighMip.Arch06\r\n..\\HotChunk.Arch06\r\n..\\Last.Arch06\r\n",
            Some(3),
            4,
        ),
        (
            b"..\\el_overlay\r\n..\\Game\r\n..\\HotChunk.Arch06\r\n..\\After.Arch06\r\n",
            Some(2),
            3,
        ),
        (b"..\\Game\r\n..\\el_overlay\r\n\r\n", Some(0), 1),
    ];
    for (input, expected_anchor, expected_index) in cases {
        let state = archcfg_state(input, InsertAfterHotChunk);
        assert_eq!(state.anchor_index, *expected_anchor);
        assert_eq!(state.expected_index, *expected_index);
    }
}

#[test]
fn strip_marker_lines_removes_every_variant_and_preserves_other_bytes() {
    let cases: &[(&[u8], &[u8], usize)] = &[
        (b"", b"", 0),
        (b"..\\Game\r\n", b"..\\Game\r\n", 0),
        (b"..\\Game\r\n..\\el_overlay\r\n", b"..\\Game\r\n", 1),
        (
            b"..\\el_overlay\r\n..\\Game\r\n..\\el_overlay\r\n..\\x64\r\n",
            b"..\\Game\r\n..\\x64\r\n",
            2,
        ),
        (
            b"a\r\n  ..\\EL_OVERLAY \t\r\nb\n../el_overlay\r\nc",
            b"a\r\nb\nc",
            2,
        ),
        (b"..\\el_overlay\r\n", b"", 1),
        (b"..\\Game\r\n..\\el_overlay", b"..\\Game\r\n", 1),
        (b"..\\el_overlay\r\n..\\el_overlay", b"", 2),
        (b"a\r\n\r\n..\\Game\r\n", b"a\r\n\r\n..\\Game\r\n", 0),
    ];
    for (input, expected, expected_removed) in cases {
        let (stripped, removed) = strip_marker_lines(input);
        assert_eq!(stripped, *expected, "input={input:?}");
        assert_eq!(removed, *expected_removed, "input={input:?}");
    }
}

#[test]
fn crlf_counting_matches_legacy_for_both_strategies() {
    for strategy in [AppendEnd, InsertAfterHotChunk] {
        let state = archcfg_state(b"", strategy);
        assert!(state.crlf_ok);
        assert_eq!(state.lf_only_lines, 0);

        let state = archcfg_state(b"a\n", strategy);
        assert!(!state.crlf_ok);
        assert_eq!(state.lf_only_lines, 1);

        let state = archcfg_state(b"a\r\n", strategy);
        assert!(state.crlf_ok);
        assert_eq!(state.lf_only_lines, 0);

        let state = archcfg_state(b"a\r\nb\nc", strategy);
        assert!(!state.crlf_ok);
        assert_eq!(state.lf_only_lines, 1);

        let state = archcfg_state(b"a\r\nb", strategy);
        assert!(state.crlf_ok);
        assert_eq!(state.lf_only_lines, 0);

        let state = archcfg_state(b"a\r\nb\n\r\n", strategy);
        assert!(!state.crlf_ok);
        assert_eq!(state.lf_only_lines, 1);
    }
}

#[test]
fn testkit_stock_and_installed_configs_roundtrip() {
    let som_installed = archcfg_install_bytes(&testkit::som_stock_archcfg(), AppendEnd);
    assert_eq!(som_installed, testkit::som_installed_archcfg());
    assert!(archcfg_state(&som_installed, AppendEnd).active);
    let (stripped, removed) = strip_marker_lines(&som_installed);
    assert_eq!(removed, 1);
    assert_eq!(stripped, testkit::som_stock_archcfg());

    let sow_installed = archcfg_install_bytes(&testkit::sow_stock_archcfg(), InsertAfterHotChunk);
    assert_eq!(sow_installed, testkit::sow_installed_archcfg());
    assert!(archcfg_state(&sow_installed, InsertAfterHotChunk).active);
    let (stripped, removed) = strip_marker_lines(&sow_installed);
    assert_eq!(removed, 1);
    assert_eq!(stripped, testkit::sow_stock_archcfg());

    let sans_other_edit =
        archcfg_install_bytes(&testkit::sow_other_mod_archcfg(), InsertAfterHotChunk);
    let (restored, removed) = strip_marker_lines(&sans_other_edit);
    assert_eq!(removed, 1);
    assert_eq!(restored, testkit::sow_other_mod_archcfg());
}

#[test]
fn marker_and_hotchunk_predicates_accept_case_whitespace_and_slashes() {
    for line in [
        &b"..\\el_overlay\r"[..],
        b"..\\el_overlay",
        b"../el_overlay",
        b"../EL_OVERLAY\r",
        b" \t..\\El_Overlay \t\r",
    ] {
        assert!(is_marker_line(line), "line={line:?}");
    }
    assert!(!is_marker_line(b"..\\el_overlay_x"));
    assert!(!is_marker_line(b"; ..\\el_overlay"));

    for line in [
        &b"..\\HotChunk.Arch06\r"[..],
        b"..\\hotchunk.arch06",
        b"../HotChunk.Arch06",
        b"  ../HOTCHUNK.ARCH06 \t",
    ] {
        assert!(is_hotchunk_line(line), "line={line:?}");
    }
    assert!(!is_hotchunk_line(b"..\\HotChunk.Arch05"));
}
