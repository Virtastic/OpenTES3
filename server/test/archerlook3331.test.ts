// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3331: an archer who rises or sinks in the air was bent straight up or down on every other screen. A copy that flies
// is held at the pitch it moves along (finding 380), and the lean of OT3-2705 read that one. mwmp/puppets.cpp keeps the
// pitch its player looks by beside it: its functions, cut out and compiled here, and the two places that ask. What
// puppet.lua says to it: wasm-build/lua-tests/otherplayers.lua.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const PUPPETS = join(APP, 'mwmp', 'puppets.cpp');
const CXX = process.env.CXX || 'c++';
const srcOpts = existsSync(PUPPETS) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(PUPPETS) ? srcOpts
  : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };

/** The function of puppets.cpp that starts with `head` (four spaces in), whole. */
function cut(src: string, head: string): string {
  const a = src.indexOf(`    ${head}`);
  assert.ok(a >= 0, `puppets.cpp has no ${head}`);
  return src.slice(a, src.indexOf('\n    }\n', a) + 7);
}

test('OT3-3331: a copy leans by the look of its player while it is moved along another pitch', opts, () => {
  const src = readFileSync(PUPPETS, 'utf8');
  const driver = `
#include <cstdio>
#include <map>
#include <optional>
#include <set>
namespace ESM { using RefNum = int; }
static std::set<int> marked;
bool isPuppet(ESM::RefNum r) { return marked.count(r) != 0; }
std::map<int, float>& puppetLooks() { static std::map<int, float> s; return s; }
${cut(src, 'void setPuppetLook(')}
${cut(src, 'float leanPitch(')}
static int bad = 0;
#define CHECK(c) do { if (!(c)) { ++bad; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
    const float up = -1.553f;
    marked = { 1, 2 };
    CHECK(leanPitch(1, up) == up);          // nobody was told anything: its own pitch, as ever
    setPuppetLook(1, -0.3f);
    CHECK(leanPitch(1, up) == -0.3f);       // rising, aiming a little up
    CHECK(leanPitch(2, up) == up);          // another copy
    CHECK(leanPitch(9, 0.2f) == 0.2f);      // the player's own body
    setPuppetLook(1, 0.f);
    CHECK(leanPitch(1, up) == 0.f);         // aiming level is an aim too
    setPuppetLook(1, std::nullopt);
    CHECK(leanPitch(1, -0.2f) == -0.2f);    // on the ground again
    setPuppetLook(9, -0.3f);
    CHECK(leanPitch(9, 0.1f) == 0.1f);      // no copy: never
    CHECK(puppetLooks().empty());
    return bad ? 1 : 0;
}
`;
  const dir = tmpDir('archerlook-');
  writeFileSync(join(dir, 'd.cpp'), driver);
  const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Werror', '-o', join(dir, 'd'), join(dir, 'd.cpp')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr?.slice(0, 2000));
  const run = spawnSync(join(dir, 'd'), [], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout?.slice(0, 1500));
});

test('OT3-3331: it is said with the controls, asked by both kinds of archer, and forgotten with the copy', srcOpts, () => {
  const p = readFileSync(PUPPETS, 'utf8');
  assert.ok(cut(p, 'void setPuppet(').includes('puppetLooks().erase(ref);'), 'an unmarked body keeps the look');
  assert.ok(cut(p, 'void clearPuppets()').includes('puppetLooks().clear();'), 'the next session keeps the looks');
  srcMatch(readFileSync(join(APP, 'mwmp', 'luabindings.cpp'), 'utf8'),
    /api\["puppetControls"\] = [\s\S]{0,1600}setPuppetLook\(self\.id\(\), look \?/, 'with every order');
  for (const f of ['npcanimation.cpp', 'creatureanimation.cpp']) {
    const s = readFileSync(join(APP, 'mwrender', f), 'utf8');
    srcMatch(s, /const float lean = MWMP::leanPitch\(mPtr\.getCellRef\(\)\.getRefNum\(\), mPtr\.getRefData\(\)\.getPosition\(\)\.rot\[0\]\);\s*WeaponAnimation::configureControllers\(lean \+ getBodyPitchRadians\(\)\);/, f);
  }
});
