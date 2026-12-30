import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import sharp from "sharp";
import {
  HICOLOR_SIZES,
  renderIconPng,
  validateIconSource,
} from "./build_icons.ts";

const ROOT = resolve(import.meta.dir, "../..");
const ICON_SOURCE = join(ROOT, "assets", "brand", "icon-1024.png");
const ICONS_DIR = join(ROOT, "src-tauri", "icons");
const PKGBUILD = join(ROOT, "packaging", "aur", "ellinify-bin", "PKGBUILD");

const scratch = mkdtempSync(join(tmpdir(), "ellinify-brand-refine-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("brand icons freshness", () => {
  test("committed scale-1 icons match a fresh render of the source icon", async () => {
    await validateIconSource(ICON_SOURCE);
    for (const size of HICOLOR_SIZES) {
      const rendered = await sharp(await renderIconPng(ICON_SOURCE, size))
        .raw()
        .toBuffer();
      const committed = await sharp(join(ICONS_DIR, `${size}x${size}.png`))
        .raw()
        .toBuffer();
      expect(committed.equals(rendered), `${size}x${size}.png is stale`).toBe(true);
    }
  });

  test("icon source validation rejects small, non-square and missing sources", async () => {
    const small = join(scratch, "small.png");
    await sharp({
      create: { width: 128, height: 128, channels: 4, background: "#000000" },
    })
      .png()
      .toFile(small);
    await expect(validateIconSource(small)).rejects.toThrow(/at least 512/);

    const wide = join(scratch, "wide.png");
    await sharp({
      create: { width: 1024, height: 512, channels: 4, background: "#000000" },
    })
      .png()
      .toFile(wide);
    await expect(validateIconSource(wide)).rejects.toThrow(/square/);

    await expect(validateIconSource(join(scratch, "missing.png"))).rejects.toThrow();
  });
});

describe("AUR PKGBUILD icon mapping", () => {
  const pkgbuild = readFileSync(PKGBUILD, "utf8");

  test("every scale-2 install copies the matching double-resolution file", () => {
    const mapping =
      /install -Dm644 "\$\{src_icons\}\/(\d+)x(\d+)\/apps\/ellinify-app\.png" "\$\{icons\}\/(\d+)x(\d+)@2\/apps\/ellinify-app\.png"/g;
    const matches = [...pkgbuild.matchAll(mapping)];
    expect(matches).toHaveLength(5);
    for (const [, srcW, srcH, destW, destH] of matches) {
      expect(Number(srcW)).toBe(Number(srcH));
      expect(Number(destW) * 2).toBe(Number(srcW));
      expect(Number(destH) * 2).toBe(Number(srcH));
      expect([...HICOLOR_SIZES, 512]).toContain(Number(srcW));
    }
    expect(pkgbuild).toContain(
      'install -Dm644 "${srcdir}/ellinify-1024.png" "${icons}/512x512@2/apps/ellinify-app.png"',
    );
  });
});

const hasBashTar = Bun.which("bash") !== null && Bun.which("tar") !== null;

describe.skipIf(!hasBashTar)("AUR PKGBUILD prepare()", () => {
  function runPrepare({ withMember }: { withMember: boolean }): {
    exitCode: number;
    srcdir: string;
  } {
    const work = mkdtempSync(join(scratch, "prepare-"));
    const srcdir = join(work, "src");
    const stage = join(work, "stage");
    const shimDir = join(work, "bin");
    Bun.spawnSync(["mkdir", "-p", srcdir, join(stage, "usr", "share"), shimDir]);
    writeFileSync(join(stage, "usr", "share", "marker.txt"), "ellinify\n");
    // Real bsdtar ships with makepkg on Arch; locally delegate to GNU tar,
    // which also auto-detects the archive compression by content.
    writeFileSync(join(shimDir, "bsdtar"), '#!/bin/sh\nexec tar -xf "$2" -C "$4"\n', {
      mode: 0o755,
    });
    if (withMember) {
      // Deliberately named .xz: prepare() must not hardcode data.tar.gz.
      const tar = Bun.spawnSync(
        ["tar", "-czf", join(srcdir, "data.tar.xz"), "-C", stage, "usr"],
        {},
      );
      expect(tar.exitCode).toBe(0);
    }
    const result = Bun.spawnSync(
      [
        "bash",
        "-c",
        'set -e; srcdir="$1"; source "$2"; prepare',
        "_",
        srcdir,
        PKGBUILD,
      ],
      { env: { ...process.env, PATH: `${shimDir}:${process.env.PATH}` } },
    );
    return { exitCode: result.exitCode, srcdir };
  }

  test("PKGBUILD is valid bash and does not hardcode data.tar.gz", () => {
    expect(Bun.spawnSync(["bash", "-n", PKGBUILD]).exitCode).toBe(0);
    expect(readFileSync(PKGBUILD, "utf8")).not.toContain("data.tar.gz");
  });

  test("prepare extracts a non-gzip-named data.tar member", () => {
    const { exitCode, srcdir } = runPrepare({ withMember: true });
    expect(exitCode).toBe(0);
    expect(existsSync(join(srcdir, "usr", "share", "marker.txt"))).toBe(true);
    expect(readFileSync(join(srcdir, "usr", "share", "marker.txt"), "utf8")).toBe(
      "ellinify\n",
    );
  });

  test("prepare fails clearly when the deb has no data.tar member", () => {
    const { exitCode } = runPrepare({ withMember: false });
    expect(exitCode).not.toBe(0);
  });
});
