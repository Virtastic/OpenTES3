// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2733: a copy's thrown weapon leaves its hand at the release and the next one comes at the key for it, or at the
// latest when the throw is over. The two pieces of character.cpp are taken out of it and run on the host.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const CHAR = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwmechanics', 'character.cpp');
const CXX = process.env.CXX || 'c++';
const opts = !existsSync(CHAR) ? { skip: 'openmw/ is not part of the server image' }
  : spawnSync(CXX, ['--version']).status !== 0 ? { skip: `no host C++ compiler (${CXX})` } : {};

const between = (s: string, a: string, b: string): string => {
  const i = s.indexOf(a), j = s.indexOf(b, i);
  assert.ok(i > 0 && j > i, `character.cpp has "${a}"`);
  return s.slice(i, j);
};

test('OT3-2733: thrown: the hand is empty until the next one is fetched, and never stays empty', opts, () => {
  const s = readFileSync(CHAR, 'utf8');
  const keys = between(s, 'if (action == "shoot release")', '// Make sure this key is actually for the RangeType');
  const frame = between(s, '// OT3-2733: the key that brings', 'return forcestateupdate;');
  const dir = tmpDir('copythrow-');
  try {
    writeFileSync(join(dir, 'd.cpp'), `
#include <cstdio>
#include <string>
#include <string_view>
namespace ESM { struct Weapon { enum { MarksmanBow, MarksmanThrown }; }; }
enum class UpperBodyState { None, WeaponEquipped };
struct Num {}; struct Ref { Num getRefNum() const { return {}; } }; struct Ptr { Ref getCellRef() const { return {}; } } mPtr;
static bool copy = true;
namespace MWMP { bool isPuppet(Num) { return copy; } }
struct Anim {
  bool shown = true, playing = false; float now = 0; int sounds = 0;
  void showWeapons(bool b) { shown = b; }
  void detachArrow() {} void releaseArrow(float) { shown = false; }
  void attachArrow() { shown = true; ++sounds; }
  bool getInfo(const std::string&) { return playing; }
  float getCurrentTime(const std::string&) { return playing ? now : -1.f; }
  float getTextKeyTime(const std::string&) { return 312.0f; }
} anim, *mAnimation = &anim;
static bool mReadyToHit = false, mCopyThrew = false; static float mAttackStrength = 1;
static int mWeaponType = ESM::Weapon::MarksmanThrown; static UpperBodyState mUpperBodyState = UpperBodyState::WeaponEquipped;
static std::string mCurrentWeapon = "throwweapon";
static void key(std::string_view action) { ${keys} }
static void frame() { ${frame} }
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
static void release() { anim.playing = true; anim.now = 312.0f; key("shoot release"); frame(); }
int main() {
  release(); CHECK(!anim.shown);                                   // it flies
  anim.now = 312.2f; frame(); CHECK(!anim.shown);                  // the arm follows through
  key("shoot follow attach"); frame(); CHECK(anim.shown && anim.sounds == 1 && !mCopyThrew);
  release(); anim.playing = false; frame(); CHECK(anim.shown);     // the follow never came
  release(); anim.now = 311.0f; frame(); CHECK(anim.shown);        // the next throw began first
  release(); anim.playing = false; mUpperBodyState = UpperBodyState::None; frame(); CHECK(!anim.shown && !mCopyThrew); // put away
  mUpperBodyState = UpperBodyState::WeaponEquipped; anim.shown = true;
  mWeaponType = ESM::Weapon::MarksmanBow; release(); CHECK(anim.shown); // a bow stays in the hand
  mWeaponType = ESM::Weapon::MarksmanThrown; copy = false; release(); CHECK(anim.shown && !mCopyThrew); // not a copy: as it was
  if (!failed) std::printf("OK\\n");
  return failed ? 1 : 0;
}
`);
    const cc = spawnSync(CXX, ['-std=c++20', join(dir, 'd.cpp'), '-o', join(dir, 'd')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(join(dir, 'd'), [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
