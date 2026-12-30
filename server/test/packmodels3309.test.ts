// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3309, finding 2169: our repairs go by the hash of the original's file, so they did nothing for a model the asset pack brings
// its own copy of. 24 of those still show their fault: they come from the original's archive (openmw/components/vfs/assetpack.hpp).
// The header is compiled with g++ against small archives; with the retail files and the pack here, the list itself is checked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
// @ts-expect-error plain ESM tool, no types
import { nifHashHex, openArchives } from '../tools/mesh-cost.mjs';
// @ts-expect-error plain ESM tool, no types
import { openWorld } from '../tools/mesh-scene.mjs';

const ROOT = join(import.meta.dirname, '..', '..');
const HEADER = join(ROOT, 'openmw', 'components', 'vfs', 'assetpack.hpp');
const engine = { skip: !existsSync(HEADER) ? 'openmw/ is not part of the server image' : false };
const host = { skip: engine.skip || (spawnSync('g++', ['--version']).status !== 0 ? 'no g++' : false) };
const listed = () => [...readFileSync(HEADER, 'utf8').matchAll(/^\s+"(meshes\/\S+\.nif)",/gm)].map((m) => m[1]!);

const MAIN = `#include <components/vfs/assetpack.hpp>
#include <components/vfs/file.hpp>
#include <cstdio>
#include <vector>
using namespace VFS;
struct One : File { Files::IStreamPtr open() override { return nullptr; } std::filesystem::file_time_type getLastModified() const override { return {}; } std::string getStem() const override { return {}; } };
struct Fake : Archive { std::vector<std::string> names; std::string what; std::vector<One> files;
  Fake(std::string w, std::vector<std::string> n) : names(std::move(n)), what(std::move(w)), files(names.size()) {}
  void listResources(FileMap& out) override { for (std::size_t i = 0; i < names.size(); ++i) out[Path::Normalized(std::string_view(names[i]))] = &files[i]; }
  bool contains(Path::NormalizedView f) const override { for (const auto& n : names) if (n == f.value()) return true; return false; }
  std::string getDescription() const override { return what; } };
int main() {
  constexpr const char* own = "meshes/f/active_bubbles00.nif"; constexpr const char* tree = "meshes/x/tree.nif"; constexpr const char* stair = "meshes/i/in_hlaalu_hall_stairsl.nif";
  Fake original("original", { own, tree }), mod("mod", { own });
  auto inner = std::make_unique<Fake>("pack", std::vector<std::string>{ own, tree, stair }); Fake& p = *inner;
  AssetPackArchive pack(std::move(inner));
  for (int again = 0; again < 2; ++again) {
    FileMap index; original.listResources(index); pack.listResources(index);
    const auto at = [&](const char* n) { File* f = index.find(std::string_view(n))->second; return f >= &original.files.front() && f <= &original.files.back() ? "original" : f >= &p.files.front() && f <= &p.files.back() ? "pack" : "mod"; };
    std::printf("%s %s %s %d%d%d ", at(own), at(tree), at(stair), pack.contains(Path::NormalizedView(own)), pack.contains(Path::NormalizedView(tree)), pack.contains(Path::NormalizedView(stair)));
    mod.listResources(index); std::printf("%s %zu %s\\n", at(own), index.size(), pack.getDescription().c_str());
  }
}
`;

test('OT3-3309: a listed model comes from the original, everything else from the pack, and a mod goes over both', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'packmodels-'));
  try {
    writeFileSync(join(dir, 'main.cpp'), MAIN);
    const built = spawnSync('g++', ['-std=c++20', '-I', join(ROOT, 'openmw'), join(dir, 'main.cpp'), '-o', join(dir, 'a')], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr?.slice(0, 3000));
    // The stair is not in the original here: then the pack's is better than none.
    const line = 'original pack pack 011 mod 3 pack';
    assert.deepEqual(spawnSync(join(dir, 'a'), { encoding: 'utf8' }).stdout.trim().split('\n'), [line, line]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('OT3-3309: the page fetches the same models ahead from the original, and each has a repair that is seen', engine, (t) => {
  assert.equal(listed().length, 24);
  assert.match(readFileSync(join(ROOT, 'openmw', 'components', 'vfs', 'registerarchives.cpp'), 'utf8'), /ciEqual\(\*archive, sAssetPackName\)[^\n]*\n\s*bsa = std::make_unique<AssetPackArchive>\(std::move\(bsa\)\);/);
  const list = readFileSync(join(ROOT, 'openmw', 'files', 'data', 'meshfixes', 'meshfixes.yaml'), 'utf8').split(/^ {2}- mesh: /m).slice(1);
  for (const model of listed())
    assert.ok(list.some((e) => e.startsWith(model + '\n') && /drop_triangle:|patch:|hide:/.test(e)), `${model} has a repair in meshfixes.yaml`);
  const page = join(ROOT, 'play', 'streamfs.js');
  if (!existsSync(page)) return t.skip('no play/ here');
  const js = readFileSync(page, 'utf8'), own = /const OWN_MODELS = \[([^\]]+)\];/.exec(js);
  assert.deepEqual([...own![1]!.matchAll(/'([^']+)'/g)].map((m) => `meshes/${m[1]}.nif`), listed());
  assert.match(js, /openmw-web-assets\\\.bsa\$\/\.test\(path\)\) for \(const f of OWN_MODELS\) dir\.delete\(`meshes\/\$\{f\}\.nif`\);/);
});

const MWDATA = process.env['OMW_MWDATA'] ?? join(ROOT, 'play', 'mwdata');
const PACK = join(MWDATA, '..', 'moddata', 'openmw-web-assets.bsa');
const retail = { skip: engine.skip || (!existsSync(join(MWDATA, 'Morrowind.bsa')) || !existsSync(PACK) ? 'no retail files or no asset pack here' : false) };
test('OT3-3309: the pack has each of them with another hash, the original\'s is the one repaired, and none stands where a new game starts', retail, () => {
  const yaml = readFileSync(join(ROOT, 'openmw', 'files', 'data', 'meshfixes', 'meshfixes.yaml'), 'utf8');
  const original = openArchives(['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((n) => join(MWDATA, n))), pack = openArchives([PACK]);
  const world = openWorld(MWDATA);
  try {
    const models = listed(), old = models.map((m) => m.replaceAll('/', '\\'));
    const wrong = models.filter((m, i) => {
      const file = original.read(old[i]!), copy = pack.read(old[i]!);
      return !file || !copy || !yaml.includes(`- mesh: ${m}\n    hash: ${nifHashHex(file)}\n`) || nifHashHex(copy) === nifHashHex(file);
    });
    assert.deepEqual(wrong, []);
    // The bytes a start reads are on a list made with the pack's copies (OMW_START_BYTES): a model that is not on it would hold the first picture up.
    const start: string[] = [];
    for (const c of world.world.cells.values())
      if (/^(imperial prison ship|seyda neen)/i.test(c.name))
        for (const r of c.refs) if (old.includes(r.path)) start.push(`${c.name}: ${r.path}`);
    assert.deepEqual([...new Set(start)].slice(0, 8), []);
  } finally { original.close(); pack.close(); world.close?.(); }
});
