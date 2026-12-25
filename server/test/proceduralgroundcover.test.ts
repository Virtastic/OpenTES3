// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1065 round 4 row 45: procedural groundcover from the player's own vanilla flora. OFF by default
// ([Groundcover] procedural = false); the page writes it only for ?grass=1, and 'grass' is on the [fx]
// off kill list and in fx= telemetry. The placement (mwrender/proceduralgroundcover.cpp, std only) is
// compiled on the host and checked: same seed -> same field, road textures -> none, density superset.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FX_EFFECTS } from '../src/config';

const root = fileURLToPath(new URL('../../', import.meta.url));
const pg = join(root, 'openmw/apps/openmw/mwrender/proceduralgroundcover.cpp');
const engine = existsSync(pg) ? {} : { skip: 'openmw/ is not part of the server image' };
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const host = existsSync(pg) && hasGxx ? {} : { skip: existsSync(pg) ? 'no host g++' : 'openmw/ is not part of the server image' };
const indexPath = join(root, 'play/index.html');
const page = existsSync(indexPath) ? {} : { skip: 'play/ is not part of the server image' };
const read = (p: string): string => readFileSync(join(root, p), 'utf8');

test('row 45: [Groundcover] procedural exists, defaults to false, and wires the terrain storage in', engine, () => {
  const cfg = read('openmw/files/settings-default.cfg');
  const section = /^\[Groundcover\]$([\s\S]*?)^\[/m.exec(cfg);
  assert.ok(section, '[Groundcover] section');
  srcMatch(section[1], /^procedural = false$/m, 'procedural defaults to false');
  srcMatch(read('openmw/components/settings/categories/groundcover.hpp'),
    /SettingValue<bool> mProcedural\{ mIndex, "Groundcover", "procedural" \}/);
  const rm = read('openmw/apps/openmw/mwrender/renderingmanager.cpp');
  srcMatch(rm, /\(Settings::groundcover\(\)\.mEnabled \|\| proceduralGroundcover\)/, 'procedural turns the path on by itself');
  srcMatch(rm, /proceduralGroundcover \? mTerrainStorage\.get\(\) : nullptr/, 'terrain storage only when procedural');
  const gc = read('openmw/apps/openmw/mwrender/groundcover.cpp');
  srcMatch(gc, /if \(mProceduralTerrain != nullptr\)\s+collectProcedural\(/);
  srcMatch(gc, /!storeCell->mName\.empty\(\)/, 'named (town) cells get none');
  // Same instanced path as plugin groundcover: same shader prefix, so no new WGSL permutation.
  srcMatch(gc, /recreateShaders\(group, "groundcover", mProgramTemplate\)/);
  srcMatch(read('wasm-build/webgpu/permutations.mjs'), /program\('groundcover', materialDefines\(m\)/, 'groundcover is in the WGSL corpus');
  srcMatch(read('wasm-build/webgpu/permutations.mjs'), /groundcoverFadeEnd: f\(6144\)/, 'corpus fade = the default rendering distance');
  srcMatch(read('openmw/apps/openmw/CMakeLists.txt'), /objectpaging groundcover proceduralgroundcover\n/);
});

test('row 45: only small vanilla flora meshes, each present in the retail Morrowind.bsa when available', engine, () => {
  const src = read('openmw/apps/openmw/mwrender/proceduralgroundcover.cpp');
  const list = /sMeshes = \{([\s\S]*?)\};/.exec(src);
  assert.ok(list);
  const meshes = [...(list[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(meshes, ['meshes/f/flora_grass_02.nif', 'meshes/f/flora_grass_03.nif', 'meshes/f/flora_grass_04.nif',
    'meshes/f/flora_bc_fern_03.nif', 'meshes/f/flora_bc_fern_04.nif']);
  const bsa = join(process.env.OMW_MWDATA ?? join(root, 'play/mwdata'), 'Morrowind.bsa');
  if (!existsSync(bsa)) return;
  const d = readFileSync(bsa);
  const n = d.readUInt32LE(8), names = 12 + 8 * n, base = names + 4 * n, have = new Set<string>();
  for (let i = 0; i < n; i++) {
    const o = base + d.readUInt32LE(names + 4 * i);
    have.add(d.subarray(o, d.indexOf(0, o)).toString('latin1').toLowerCase().replace(/\\/g, '/'));
  }
  for (const m of meshes) assert.ok(have.has(m), `${m} is in Morrowind.bsa`);
});

test('row 45: page: off unless ?grass=1, density per tier, rendering distance untouched; grass on the kill list and fx=', page, () => {
  const html = readFileSync(indexPath, 'utf8');
  const lines = html.split('\n').filter((l) => /procedural = true/.test(l));
  assert.equal(lines.length, 1, 'one setting line writes procedural');
  const line = lines[0] ?? '';
  srcMatch(line, /\(\/\[\?&\]grass=1\(\?:&\|\$\)\/\.test\(__fxQ\) \? '\[Groundcover\]\\nprocedural = true\\ndensity = ' \+ \(\+TIER\.vd >= 16384 \? '0\.6' : \+TIER\.vd >= 12288 \? '0\.3' : '0\.15'\) \+ '\\n' : ''\)/);
  assert.doesNotMatch((line.split('//')[0] ?? ''), /rendering distance =/, 'the WGSL corpus bakes fade 6144: the page must not move it');
  assert.ok((FX_EFFECTS as readonly string[]).includes('grass'), 'server FX_EFFECTS has grass');
  const m = /\/\*RENDERER\*\/([\s\S]*?)\/\*END RENDERER\*\//.exec(html);
  assert.ok(m);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const lib: any = new Function(`${m[1]}; return { OMW_FX_EFFECTS, omwFxFromSettings, omwFxSearch, omwFxTelemetry };`)();
  assert.ok(lib.OMW_FX_EFFECTS.includes('grass'));
  assert.equal(lib.omwFxFromSettings('[Groundcover]\nprocedural = true\ndensity = 0.3\n').grass, true);
  assert.equal(lib.omwFxFromSettings('[Water]\nshader = true\n').grass, false);
  srcMatch(lib.omwFxTelemetry({ grass: true }, 'chrome'), / fx=grass /);
  // the kill list adds grass=0, which the setting line ignores (only grass=1 turns it on)
  assert.equal(lib.omwFxSearch('?grass=1', ['grass']), '?grass=1', 'a player ?grass=1 still wins');
  assert.equal(lib.omwFxSearch('', ['grass']), '?grass=0');
});

const DRIVER = String.raw`
#include "apps/openmw/mwrender/proceduralgroundcover.hpp"
#include <cstdio>
#include <cmath>
using namespace MWRender::ProceduralGroundcover;
static int fails = 0;
#define CHECK(c, msg) do { if (c) std::printf("ok   %s\n", msg); else { std::printf("FAIL %s\n", msg); ++fails; } } while (0)
static CellInput fill(int x, int y, Biome b) { CellInput in; in.mCellX = x; in.mCellY = y; in.mBiomes.fill(b); return in; }
int main() {
  auto flat = [](float, float) { return 100.f; };
  CellInput grass = fill(-2, -9, Biome::Grass);
  auto a = place(grass, 0.6f, flat), b = place(grass, 0.6f, flat);
  bool same = a.size() == b.size();
  for (size_t i = 0; same && i < a.size(); ++i)
    same = a[i].mX == b[i].mX && a[i].mY == b[i].mY && a[i].mMesh == b[i].mMesh && a[i].mRotZ == b[i].mRotZ && a[i].mScale == b[i].mScale;
  CHECK(!a.empty() && same, "same cell + seed -> same positions");
  std::printf("count %zu\n", a.size());
  auto other = place(fill(-3, -9, Biome::Grass), 0.6f, flat);
  CHECK(other.size() > 0 && (other[0].mX != a[0].mX + 8192.f || other[0].mY != a[0].mY), "another cell -> another field");
  bool inside = true;
  for (auto& p : a) inside = inside && p.mX >= -2 * 8192.f && p.mX < -1 * 8192.f && p.mY >= -9 * 8192.f && p.mY < -8 * 8192.f && p.mZ == 100.f && p.mMesh < meshes().size();
  CHECK(inside, "every instance inside its cell, on the ground, a listed mesh");
  CHECK(place(fill(0, 0, Biome::Blocked), 1.f, flat).empty(), "blacklisted (road) texture -> none");
  CHECK(place(fill(0, 0, Biome::None), 1.f, flat).empty(), "texture not in the grass list -> none");
  CHECK(place(grass, 0.f, flat).empty(), "density 0 -> none");
  CHECK(place(grass, 1.f, [](float, float) { return -50.f; }).empty(), "underwater land -> none");
  CHECK(place(grass, 1.f, [](float x, float) { return 100.f + x * 2.f; }).empty(), "steep slope -> none");
  auto lo = place(grass, 0.3f, flat), hi = place(grass, 0.6f, flat);
  size_t j = 0;
  for (auto& p : lo) { while (j < hi.size() && (hi[j].mX != p.mX || hi[j].mY != p.mY)) ++j; }
  CHECK(lo.size() < hi.size() && j < hi.size(), "density 0.3 is a subset of 0.6");
  CellInput road = grass; for (int x = 0; x < 16; ++x) road.mBiomes[8 * 16 + x] = Biome::Blocked;
  bool offRoad = true;
  for (auto& p : place(road, 1.f, flat)) { float ly = p.mY + 9 * 8192.f; offRoad = offRoad && (ly < 7 * 512.f + 256.f || ly >= 9 * 512.f + 256.f); }
  CHECK(offRoad, "a road row keeps grass off itself and the half texel either side");
  CellInput door = grass; door.mExclusions.push_back({ -2 * 8192.f + 4096.f, -9 * 8192.f + 4096.f, 512.f });
  bool clear = true;
  for (auto& p : place(door, 1.f, flat)) clear = clear && std::hypot(p.mX - door.mExclusions[0].mX, p.mY - door.mExclusions[0].mY) >= 512.f;
  CHECK(clear, "nothing within a door's exclusion radius");
  std::array<char, 64> buf;
  CHECK(classifyTexture(textureStem("Textures\\Tx_Grass_01.tga", buf)) == Biome::Grass, "LTEX path -> stem -> Ascadian Isles grass");
  CHECK(classifyTexture(textureStem("tx_ai_mainroad_01.dds", buf)) == Biome::Blocked, "main road is blacklisted");
  CHECK(classifyTexture(textureStem("tx_bc_moss.tga", buf)) == Biome::Swamp, "Bitter Coast moss -> swamp");
  CHECK(classifyTexture(textureStem("tx_rock_wg_01.tga", buf)) == Biome::None, "rock -> none");
  std::printf("%d failure(s)\n", fails);
  return fails ? 1 : 0;
}
`;

test('row 45: the placement function, compiled on the host', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'pgc-'));
  try {
    const src = join(dir, 'driver.cpp'), exe = join(dir, 'pgc');
    writeFileSync(src, DRIVER);
    execFileSync('g++', ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-I', join(root, 'openmw'), src, pg, '-o', exe],
      { stdio: ['ignore', 'pipe', 'pipe'] });
    const run = spawnSync(exe, [], { encoding: 'utf8', maxBuffer: 1 << 20 });
    const out = String(run.stdout ?? '');
    assert.equal(run.status, 0, `placement host test failed:\n${out.split('\n').filter((l) => l.startsWith('FAIL')).join('\n') || out.slice(-2000)}`);
    srcMatch(out, /0 failure\(s\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
