// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2571: what stood in the way of people who ease from one movement into the next (?animblend=1, off): a shot leaves from
// where the hand is drawn, an old skeleton is let go of, somebody who lies dead already does not fall, and the root of a
// gesture does not jump by the gesture's first place.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const OMW = join(import.meta.dirname, '..', '..', 'openmw'), APP = join(OMW, 'apps', 'openmw');
const YAML = join(OMW, 'files', 'data', 'animations', 'animation-config.yaml');
const opts = existsSync(YAML) ? {} : { skip: 'openmw/ is not part of the server image' };
const CXX = process.env.CXX || 'c++';
const cxx = !existsSync(YAML) ? opts : spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status !== 0 ? { skip: `no host C++ compiler (${CXX})` } : {};
const src = (...f: string[]): string => readFileSync(join(APP, ...f), 'utf8');

interface Rule { from: string; to: string; duration: number }
/** The rules of the file, as AnimBlendRules::fromFile reads them. */
function rules(): Rule[] {
  const out: Partial<Rule>[] = [];
  for (const line of readFileSync(YAML, 'utf8').split('\n').map((l) => l.replace(/\s*#.*$/, ''))) {
    const m = /^\s*(- )?(from|to|duration|easing):\s*"?([^"]*)"?\s*$/.exec(line);
    if (!m) continue;
    if (m[1]) out.push({});
    if (m[2] === 'duration') out.at(-1)!.duration = Number(m[3]);
    else if (m[2] !== 'easing') out.at(-1)![m[2] as 'from' | 'to'] = m[3]!;
  }
  return out as Rule[];
}
/** AnimBlendRules::findBlendingRule: the last rule that fits. A movement is "group: start key". */
function eased(from: string, to: string): number | undefined {
  const parts = (s: string): [string, string] => { const i = s.indexOf(':'); return i < 0 ? [s.trim(), ''] : [s.slice(0, i).trim(), s.slice(i + 1).trim()]; };
  const fits = (s: string, r: string): boolean => r === '*' || s === r || (r.startsWith('*') && s.endsWith(r.slice(1))) || (r.endsWith('*') && s.startsWith(r.slice(0, -1)));
  const [fg, fk] = parts(from), [tg, tk] = parts(to);
  return rules().reverse().find((r) => {
    const [rfg, rfk] = parts(r.from), [rtg, rtk] = parts(r.to);
    return fits(fg, rfg) && (!rfk || fits(fk, rfk)) && fits(tg, rtg) && (!rtk || fits(tk, rtk));
  })?.duration;
}

test('OT3-2571: a shot leaves from the hand of today, and everything else eases as before', opts, () => {
  assert.ok(rules().length >= 14, 'the file is read');
  for (const weapon of ['throwweapon', 'bowandarrow', 'crossbow']) {
    for (const from of [`${weapon}: shoot start`, 'idle: start', 'walkforward: start']) assert.equal(eased(from, `${weapon}: shoot max attack`), 0, `${from} -> ${weapon}`);
    assert.equal(eased('idle: start', `${weapon}: shoot start`), 0.1, `${weapon} is drawn softly`);
  }
  assert.equal(eased('weapononehand: chop start', 'weapononehand: chop max attack'), 0.05);
  assert.equal(eased('idle: start', 'idlesneak: start'), 0.4);
  assert.equal(eased('idle: start', 'walkforward: start'), 0.25);
  assert.equal(eased('walkforward: start', 'death1: start'), 0.25, 'somebody who falls now is eased into the fall');
});

test('OT3-2571: a new skeleton lets go of the old one', opts, () => {
  const cpp = src('mwrender', 'animation.cpp');
  const at = cpp.indexOf('void Animation::setObjectRoot('), body = cpp.slice(at, cpp.indexOf('std::string defaultSkeleton;', at));
  assert.ok(at > 0 && body.length < 6_000, 'setObjectRoot is where it was');
  for (const map of ['mAnimBlendControllers', 'mBoneAnimBlendControllers']) assert.ok(body.includes(` ${map}.clear();`), map);
});

test('OT3-2571: who is put there at the end of a movement is not eased into it', opts, () => {
  const cpp = src('mwrender', 'animation.cpp');
  srcMatch(cpp, /state\.mPutThere = startpoint >= 1\.f && loops == 0;\s*mStates\[/);
  srcMatch(cpp, /\.mStartKey = active->second\.mStartKey,\s*\.mPutThere = active->second\.mPutThere \};/);
  srcMatch(src('mwrender', 'animblendcontroller.cpp'), /mBlendDuration = 0;\s*mEasingFn = &Easings::sineOut;\s*if \(blendRules && !newState\.mPutThere\)/);
  srcMatch(src('mwmechanics', 'character.cpp'), /if \(lies\)\s*\{\s*playRandomDeath\(1\.f\);/); // OT3-2679: who lies there is put at the end
});

const DRIVER = `
#include "puppetgesture.hpp"
#include <cmath>
#include <cstdio>
// The root on one axis: the keyframes give raw, the blend eases to it from where the picture had it, the picture takes its part off.
static float shown(float inPicture, float raw, float f, float first, bool moves, bool shows, bool mended)
{
    const float start = inPicture + (mended ? MWMP::rootTakenOff(first, moves, shows) : 0.f);
    return MWMP::rootInPicture(start + (raw - start) * f, first, moves, shows);
}
int main()
{
    // A gesture that begins 63 units off, from somebody who stands at 0: the first picture has them where they stood.
    const bool same = std::fabs(shown(0.f, 63.f, 0.f, 63.f, true, true, true)) < 1e-3f && std::fabs(shown(0.f, 70.f, 1.f, 63.f, true, true, true) - 7.f) < 1e-3f;
    const bool was = shown(0.f, 63.f, 0.f, 63.f, true, true, false) == -63.f;
    // Walking (the way is the body's) and the height are untouched.
    const bool rest = shown(0.f, 50.f, 0.5f, 63.f, true, false, true) == 0.f && shown(80.f, 90.f, 0.5f, 5.f, false, true, true) == 85.f;
    std::printf("%d %d %d\\n", same, was, rest);
}
`;
test('OT3-2571: the root of a gesture begins where the body stood', cxx, () => {
  const dir = tmpDir('animblend-');
  try {
    writeFileSync(join(dir, 'd.cpp'), DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', `-I${join(APP, 'mwmp')}`, join(dir, 'd.cpp'), '-o', join(dir, 'd')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2_000));
    assert.equal(spawnSync(join(dir, 'd'), { encoding: 'utf8' }).stdout.trim(), '1 1 1');
  } finally { rmSync(dir, { recursive: true, force: true }); }
  srcMatch(src('mwrender', 'animblendcontroller.cpp'), /dynamic_cast<const RootOutOfPicture\*>\(updateCb\)\)\s*mBlendStartTrans \+= root->getTakenOff\(\);/);
  srcMatch(src('mwrender', 'animation.cpp'), /off\[i\] = MWMP::rootTakenOff\(mFirst\[i\], mResetAxes\[i\] == 0\.f, mShowsWay\);/);
});
