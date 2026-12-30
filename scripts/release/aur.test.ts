import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readlinkSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const AUR_DIR = join(ROOT, "packaging", "aur", "ellinify-bin");

function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function pkgbuildValue(pkgbuild: string, name: string): string {
  const match = new RegExp(`^${name}=(.+)$`, "m").exec(pkgbuild);
  if (!match?.[1]) throw new Error(`PKGBUILD is missing ${name}`);
  return match[1];
}

function checksumsFromPkgbuild(pkgbuild: string): string[] {
  const block = /^sha256sums=\(([\s\S]*?)\)/m.exec(pkgbuild)?.[1] ?? "";
  return [...block.matchAll(/'([0-9a-f]{64})'/g)].map((match) => match[1] ?? "");
}

function checksumsFromSrcinfo(srcinfo: string): string[] {
  return [...srcinfo.matchAll(/^\tsha256sums = ([0-9a-f]{64})$/gm)].map((match) => match[1] ?? "");
}

describe("AUR packaging (ellinify-bin)", () => {
  const pkgbuild = readFileSync(join(AUR_DIR, "PKGBUILD"), "utf8");
  const srcinfo = readFileSync(join(AUR_DIR, ".SRCINFO"), "utf8");
  const packageJson = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
    version: string;
  };
  const tauriConf = JSON.parse(
    readFileSync(join(ROOT, "src-tauri", "tauri.conf.json"), "utf8"),
  ) as { version: string };
  const version = packageJson.version;

  test("PKGBUILD and .SRCINFO stay in sync with the app version", () => {
    expect(tauriConf.version).toBe(version);
    expect(pkgbuildValue(pkgbuild, "pkgver")).toBe(version);
    const pkgrel = pkgbuildValue(pkgbuild, "pkgrel");
    expect(pkgrel).toMatch(/^\d+$/);
    expect(srcinfo).toContain(`\tpkgver = ${version}\n`);
    expect(srcinfo).toContain(`\tpkgrel = ${pkgrel}\n`);
    expect(srcinfo).toContain("pkgbase = ellinify-bin\n");
    expect(srcinfo).toContain("\npkgname = ellinify-bin\n");
  });

  test("sources point at the versioned GitHub release asset, tag LICENSE and icon files", () => {
    const debSource = `ellinify-${version}.deb::https://github.com/RemiZlatinis/ellinify/releases/download/v${version}/Ellinify_${version}_amd64.deb`;
    const licenseSource = `ellinify-LICENSE::https://raw.githubusercontent.com/RemiZlatinis/ellinify/v${version}/LICENSE`;
    const icon64Source = `ellinify-64.png::https://raw.githubusercontent.com/RemiZlatinis/ellinify/v${version}/src-tauri/icons/64x64.png`;
    const icon1024Source = `ellinify-1024.png::https://raw.githubusercontent.com/RemiZlatinis/ellinify/v${version}/assets/brand/icon-1024.png`;
    expect(pkgbuild).toContain("Ellinify_${pkgver}_amd64.deb");
    expect(pkgbuild).toContain(
      "https://raw.githubusercontent.com/RemiZlatinis/ellinify/v${pkgver}/LICENSE",
    );
    expect(pkgbuild).toContain("src-tauri/icons/64x64.png");
    expect(pkgbuild).toContain("assets/brand/icon-1024.png");
    expect(srcinfo).toContain(`\tsource = ${debSource}\n`);
    expect(srcinfo).toContain(`\tsource = ${licenseSource}\n`);
    expect(srcinfo).toContain(`\tsource = ${icon64Source}\n`);
    expect(srcinfo).toContain(`\tsource = ${icon1024Source}\n`);
  });

  test("checksums match .SRCINFO and upstream repo LICENSE", () => {
    const pkgbuildSums = checksumsFromPkgbuild(pkgbuild);
    const srcinfoSums = checksumsFromSrcinfo(srcinfo);
    expect(pkgbuildSums).toHaveLength(4);
    expect(srcinfoSums).toEqual(pkgbuildSums);
    expect(pkgbuildSums).toContain(sha256Hex(readFileSync(join(ROOT, "LICENSE"))));
  });

  test("PKGBUILD installs a spec-correct hicolor icon set", () => {
    for (const dir of [
      "16x16@2",
      "32x32",
      "32x32@2",
      "64x64",
      "64x64@2",
      "128x128",
      "128x128@2",
      "256x256",
      "256x256@2",
      "512x512",
      "512x512@2",
    ]) {
      expect(pkgbuild).toContain(`icons}/${dir}/apps/ellinify-app.png`);
    }
  });

  test("required AUR repo files and 0BSD packaging license are present", () => {
    for (const file of ["PKGBUILD", ".SRCINFO", "LICENSE", "REUSE.toml"]) {
      expect(existsSync(join(AUR_DIR, file)), file).toBe(true);
    }
    expect(readFileSync(join(AUR_DIR, "LICENSE"), "utf8")).toContain(
      "Copyright Arch Linux Contributors",
    );
    expect(readFileSync(join(AUR_DIR, "REUSE.toml"), "utf8")).toContain(
      'SPDX-License-Identifier = "0BSD"',
    );
    const licenseLink = join(AUR_DIR, "LICENSES", "0BSD.txt");
    expect(lstatSync(licenseLink).isSymbolicLink()).toBe(true);
    expect(readlinkSync(licenseLink)).toBe("../LICENSE");
  });

  test("PKGBUILD metadata follows the -bin package policy", () => {
    expect(pkgbuild).toContain("pkgname=ellinify-bin");
    expect(pkgbuild).toContain("license=('MIT')");
    expect(pkgbuild).toContain("arch=('x86_64')");
    expect(pkgbuild).toContain("provides=('ellinify')");
    expect(pkgbuild).toContain("conflicts=('ellinify')");
    expect(pkgbuild).toContain("webkit2gtk-4.1");
    expect(pkgbuild).toContain(
      'install -Dm644 "${srcdir}/ellinify-LICENSE" "${pkgdir}/usr/share/licenses/${pkgname}/LICENSE"',
    );
  });
});
