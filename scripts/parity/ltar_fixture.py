#!/usr/bin/env python3
"""LTAR v3 fixture builder / inspector for the A14 parity harness.

Python stdlib only. Writes synthetic Shadow of Mordor archives and prints
JSON descriptions of archive entries (data + raw chunk-stream hashes).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import struct
import sys
import zlib
from pathlib import Path

LTAR_HEADER = 48
LTAR_MAX_CHUNK = 65536
LTAR_PAD = 0x58

STOCK_ARCHCFG = (
    b"..\\global.arch05\r\n"
    b"..\\ui_assets.arch05\r\n"
    b"..\\ui_assets_patch.arch05\r\n"
    b"..\\hotchunk.arch05\r\n"
    b"..\\hotchunk_Patch.arch05\r\n"
    b"..\\patch_1.arch05\r\n"
    b"..\\Game\r\n"
)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def noise(seed: int, size: int) -> bytes:
    rng = random.Random(seed)
    return bytes(rng.getrandbits(8) for _ in range(size))


def _name_blob(names: list[str]) -> tuple[bytes, dict[str, int]]:
    out = bytearray()
    offsets: dict[str, int] = {}
    for name in names:
        if name in offsets:
            continue
        offsets[name] = len(out)
        out += name.encode("utf-8") + b"\x00"
        while len(out) % 4:
            out += b"\x00"
    return bytes(out), offsets


def build_ltar(entries: list[tuple[str, bytes]], flags: int = 9) -> bytes:
    root = {"files": [], "children": {}}
    file_data: dict[tuple[tuple[str, ...], str], bytes] = {}
    for full, data in entries:
        parts = [p for p in full.replace("/", "\\").split("\\") if p]
        if not parts:
            raise ValueError("empty entry path")
        node = root
        for part in parts[:-1]:
            node = node["children"].setdefault(part, {"files": [], "children": {}})
        base = parts[-1]
        node["files"].append(base)
        file_data[(tuple(parts[:-1]), base)] = data

    folders: list[dict] = []
    file_order: list[tuple[tuple[str, ...], str]] = []

    def count(node: dict) -> int:
        return 1 + sum(count(child) for child in node["children"].values())

    def walk(node: dict, path: tuple[str, ...], idx: int, next_sib: int) -> None:
        folders.append(
            {
                "path": "\\".join(path),
                "files": list(node["files"]),
                "child_idx": idx + 1 if node["children"] else -1,
                "sib_idx": next_sib,
                "file_count": len(node["files"]),
            }
        )
        for base in node["files"]:
            file_order.append((path, base))
        children = list(node["children"].items())
        cur = idx + 1 if node["children"] else -1
        for ci, (cname, cnode) in enumerate(children):
            cur_next = -1 if ci == len(children) - 1 else cur + count(cnode)
            walk(cnode, path + (cname,), cur, cur_next)
            cur += count(cnode)

    walk(root, (), 0, -1)

    names: list[str] = []
    for f in folders:
        names.append(f["path"])
        for base in f["files"]:
            names.append(base)
    paths_blob, name_off = _name_blob(names)

    file_count = len(file_order)
    folder_count = len(folders)
    table_end = LTAR_HEADER + len(paths_blob) + file_count * 32 + folder_count * 16
    pos = table_end
    file_entries = bytearray()
    streams: list[bytes] = []
    for path, base in file_order:
        data = file_data[(path, base)]
        stream = bytearray()
        for off in range(0, len(data), LTAR_MAX_CHUNK):
            chunk = data[off : off + LTAR_MAX_CHUNK]
            comp = zlib.compress(chunk, 9)
            body = comp if len(comp) < len(chunk) else chunk
            stream += struct.pack("<II", len(body), len(chunk))
            stream += body
            while len(stream) % 4:
                stream += bytes([LTAR_PAD])
        raw = bytes(stream)
        streams.append(raw)
        file_entries += struct.pack("<IQQQI", name_off[base], pos, len(raw), len(data), flags)
        pos += len(raw)

    folder_entries = bytearray()
    for f in folders:
        folder_entries += struct.pack(
            "<Iiii", name_off[f["path"]], f["child_idx"], f["sib_idx"], f["file_count"]
        )

    header = bytearray(b"LTAR")
    header += struct.pack("<5I", 3, len(paths_blob), folder_count, file_count, 1)
    header += b"\x00" * 24
    assert len(header) == LTAR_HEADER
    return bytes(header) + paths_blob + bytes(file_entries) + bytes(folder_entries) + b"".join(streams)


def decode_chunks(raw: bytes, size: int) -> bytes:
    if size == 0:
        return b""
    out = bytearray()
    pos = 0
    while len(out) < size:
        if pos + 8 > len(raw):
            raise ValueError("truncated chunk header")
        csize, usize = struct.unpack_from("<II", raw, pos)
        pos += 8
        body = raw[pos : pos + csize]
        if len(body) != csize:
            raise ValueError("truncated chunk body")
        pos += csize
        pos = (pos + 3) & ~3
        if csize < usize:
            chunk = zlib.decompress(body)
        else:
            chunk = body
        if len(chunk) != usize:
            raise ValueError("chunk size mismatch")
        out += chunk
    if len(out) != size:
        raise ValueError("entry size mismatch")
    return bytes(out)


def inspect_archive(path: Path) -> dict:
    data = path.read_bytes()
    if data[:4] != b"LTAR":
        raise ValueError(f"{path}: bad magic {data[:4]!r}")
    version, paths_size, folder_count, file_count, unk14 = struct.unpack_from("<5I", data, 4)
    if version != 3:
        raise ValueError(f"{path}: unsupported LTAR version {version}")
    paths_blob = data[LTAR_HEADER : LTAR_HEADER + paths_size]

    def cstr(off: int) -> str:
        end = paths_blob.index(b"\x00", off)
        return paths_blob[off:end].decode("utf-8", "replace")

    pos = LTAR_HEADER + paths_size
    files = []
    for _ in range(file_count):
        name_off, offset, csize, usize, flags = struct.unpack_from("<IQQQI", data, pos)
        pos += 32
        files.append(
            {
                "name": cstr(name_off),
                "offset": offset,
                "compressed_size": csize,
                "size": usize,
                "flags": flags,
            }
        )
    folders = []
    for _ in range(folder_count):
        name_off, child_idx, sib_idx, fcount = struct.unpack_from("<Iiii", data, pos)
        pos += 16
        folders.append(
            {
                "name": cstr(name_off),
                "child_idx": child_idx,
                "sib_idx": sib_idx,
                "file_count": fcount,
            }
        )

    entries = []
    fi = 0
    for folder_idx, folder in enumerate(folders):
        for _ in range(folder["file_count"]):
            f = files[fi]
            full = folder["name"] + "\\" + f["name"] if folder["name"] else f["name"]
            raw = data[f["offset"] : f["offset"] + f["compressed_size"]]
            decoded = decode_chunks(raw, f["size"])
            entries.append(
                {
                    "index": fi,
                    "folder_index": folder_idx,
                    "folder": folder["name"],
                    "name": f["name"],
                    "path": full,
                    "flags": f["flags"],
                    "offset": f["offset"],
                    "compressed_size": f["compressed_size"],
                    "size": f["size"],
                    "raw_sha256": sha256_bytes(raw),
                    "data_sha256": sha256_bytes(decoded),
                }
            )
            fi += 1
    if fi != file_count:
        raise ValueError(f"{path}: folder file counts ({fi}) != file_count ({file_count})")
    return {
        "path": str(path),
        "bytes": len(data),
        "sha256": sha256_bytes(data),
        "unk14": unk14,
        "folders": folders,
        "entries": entries,
    }


def make_som_archive_game(game_dir: Path) -> None:
    game_dir.mkdir(parents=True, exist_ok=True)
    (game_dir / "x64").mkdir(exist_ok=True)
    (game_dir / "x64" / "ShadowOfMordor.exe").write_bytes(
        b"MZ synthetic parity fixture exe - not a real executable\n"
    )
    (game_dir / "x64" / "default.archcfg").write_bytes(STOCK_ARCHCFG)

    stock_strings = b"PARITY-STOCK-GLOBAL-EMBB\n" + noise(101, 12_000)
    stock_strings_xml = (
        b'<?xml version="1.0" encoding="UTF-8"?>\r\n<ResourceBundle><BundleAsset>'
        b"<Name>stock_global</Name><Size>999</Size></BundleAsset></ResourceBundle>\r\n"
    ) + noise(102, 240)
    stock_font = b"PARITY-STOCK-FONT-EMBB\n" + noise(103, 22_000)
    stock_font_xml = (
        b'<?xml version="1.0" encoding="UTF-8"?>\r\n<ResourceBundle><BundleAsset>'
        b"<Name>stock_font</Name><Size>999</Size></BundleAsset></ResourceBundle>\r\n"
    ) + noise(104, 220)

    archives = {
        "global.arch05": [
            (r"globalbundles\globalresources_fr.embb", noise(1, 30_000)),
            (r"globalbundles\globalresources_de.embb", noise(2, 12_000)),
            (r"database\string\french\string.strdb", noise(3, 5_001)),
            (r"database\misc.bin", noise(4, 150_000)),
            (r"globalbundles\tiny.txt", b"tiny"),
        ],
        "hotchunk_Patch.arch05": [
            (r"globalbundles\globalresources_es.embb", noise(5, 8_000)),
            (r"globalbundles\globalresources_en.embb", stock_strings),
            (r"globalbundles\globalresources_en.bndlxml05", stock_strings_xml),
            (r"database\hotchunk.dat", noise(6, 70_000)),
        ],
        "ui_assets.arch05": [
            (r"interface\bundles\gfx\font_latin_ko.embb", noise(7, 40_000)),
            (r"interface\bundles\gfx\font_latin.embb", stock_font),
            (r"interface\bundles\gfx\font_latin.bndlxml05", stock_font_xml),
            (r"interface\ui\start_screen.gfx", noise(8, 90_000)),
        ],
        "patch_1.arch05": [
            (r"database\patchdata.bin", noise(9, 20_000)),
            (r"globalbundles\globalresources_pl.embb", noise(10, 4_000)),
            (r"empty.dat", b""),
        ],
        "ui_assets_patch.arch05": [
            (r"interface\ui\tiny.gfx", b"x" * 10),
        ],
    }
    for name, entries in archives.items():
        (game_dir / name).write_bytes(build_ltar(entries))

    # Loose decoys (no target loose files in this fixture: targets live in archives).
    decoys = {
        "game/globalbundles/globalresources_fr.embb": noise(21, 3_000),
        "game/interface/bundles/gfx/font_latin_ko.embb": noise(22, 3_000),
        "game/database/string/english/string.strdb": noise(23, 1_000),
    }
    for rel, data in decoys.items():
        path = game_dir / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(dest="command", required=True)
    make = sub.add_parser("make-som-game")
    make.add_argument("game_dir")
    inspect = sub.add_parser("inspect")
    inspect.add_argument("archive")
    args = ap.parse_args(argv)

    if args.command == "make-som-game":
        make_som_archive_game(Path(args.game_dir))
        print(json.dumps({"ok": True, "game_dir": args.game_dir}))
        return 0
    if args.command == "inspect":
        print(json.dumps(inspect_archive(Path(args.archive)), indent=2))
        return 0
    raise SystemExit(f"unknown command: {args.command}")


if __name__ == "__main__":
    sys.exit(main())
