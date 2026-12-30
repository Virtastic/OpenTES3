// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1124: a voice line whose file is still on the network waits for it; the game does not. The engine half: the
// sound manager's own functions, cut out of soundmanagerimp.cpp, run on the host with a fake page and world
// (wasm-build/soundwait-hosttest/test.cpp). voicesoon.test.ts has the page's half.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'openmw', 'apps', 'openmw', 'mwsound');
const IMP = join(DIR, 'soundmanagerimp.cpp');
const HOST = join(ROOT, 'wasm-build', 'soundwait-hosttest', 'test.cpp');
const present = existsSync(IMP) && existsSync(HOST);
const CXX = process.env.CXX || 'c++';
const opts = present && spawnSync(CXX, ['--version'], { stdio: 'ignore' }).status === 0 ? {} : { skip: present ? 'no host c++' : 'openmw/ is not part of the server image' };

/** The function whose first line holds `head`, from the engine's own source. */
function cut(src: string, head: string): string {
  const at = src.indexOf(head);
  assert.ok(at >= 0 && src.indexOf(head, at + 1) < 0, `one "${head}" in soundmanagerimp.cpp`);
  const from = src.lastIndexOf('\n', at) + 1;
  return src.slice(from, src.indexOf('\n    }\n', at) + 7);
}

const VOICE = ['::say(const MWWorld::ConstPtr& ptr,', '::sayNow(const MWWorld::ConstPtr& ptr,', '::say(VFS::Path::NormalizedView filename)',
  '::sayNow(VFS::Path::NormalizedView filename)', '::speakerNow(', '::deferSay(', '::updatePendingSays(', '::sayDone(', '::sayActive(', '::stopSay(',
  '::getSaySoundLoudness(', '::stopSound(const MWWorld::CellStore* cell)', '::updatePtr('];

function run(imp: string, extra: string[], args: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'soundwait-'));
  try {
    const parts = [...VOICE, ...extra].map((h) => cut(imp, 'SoundManager' + h));
    // updateSounds up to the point where it returns between two sound updates: the lines are every frame's.
    const upd = cut(imp, 'SoundManager::updateSounds('), stop = upd.indexOf('        mTimePassed += duration;');
    assert.ok(stop > 0, 'updateSounds: the lines come first');
    writeFileSync(join(dir, 'impl.inc'), parts.join('\n') + '\n' + upd.slice(0, stop) + '    }\n');
    const exe = join(dir, 'soundwait');
    const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', ...args, '-I', dir, '-I', DIR, '-I', join(HOST, '..'), HOST, '-o', exe], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 3000));
    const r = spawnSync(exe, [], { encoding: 'utf8', timeout: 20_000 });
    return (r.stdout + r.stderr).slice(0, 2000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('OT3-1124: a line waits for its bytes, and is said, done, dropped or replaced as if it were playing', opts, () => {
  assert.equal(run(readFileSync(IMP, 'utf8'), [], []), 'ok\n');
});

test('OT3-1657: a music track waits the same way, over the one that plays; the fade, the playlist and a script\'s music are as ever', opts, () => {
  const music = ['::stopMusic()', '::advanceMusic(', '::isMusicPlaying()', '::streamMusic(', '::updateMusic('];
  assert.equal(run(readFileSync(IMP, 'utf8'), music, ['-DMUSIC']), 'ok\n');
});

test('OT3-3685: an effect sound waits the same way: heard when its file is here, not a second later; a held loop is opened at once', opts, () => {
  const sfx = ['::deferSound(', '::updatePendingSounds(', '::playSound(\n        const ESM::RefId& soundId', '::playSound3D(const MWWorld::ConstPtr& ptr, const ESM::RefId& soundId',
    '::stopSound(SoundBuffer* sfx', '::stopSound3D(const MWWorld::ConstPtr& ptr, const ESM::RefId& soundId)', '::fadeOutSound3D(', '::getSoundPlaying(const MWWorld::ConstPtr& ptr, const ESM::RefId& soundId)'];
  const imp = readFileSync(IMP, 'utf8');
  assert.equal(run(imp, sfx, ['-DSFX']), 'ok\n');
  assert.ok(cut(imp, 'SoundManager::playSound3D(const osg::Vec3f& initialPos').includes('if (deferSound('), 'a burst at a place asks too');
  assert.ok(cut(imp, 'SoundManager::clear()\n').includes('mPendingSounds.clear();'), 'a loaded save forgets them');
  assert.ok(cut(imp, 'SoundManager::stopSound3D(const MWWorld::ConstPtr& ptr)\n').includes('mPendingSounds.erase(ptr.mRef);'));
  // The loops that may come late are those whose caller keeps no Sound.
  const src = (f: string) => readFileSync(join(DIR, '..', f), 'utf8');
  assert.ok(src('mwclass/light.cpp').includes('PlayMode::LoopMayComeLate'), 'a fire');
  for (const f of ['mwworld/weather.cpp', 'mwworld/projectilemanager.cpp', 'mwrender/npcanimation.cpp']) assert.ok(!src(f).includes('MayComeLate'), f);
});

test('OT3-1124: a new game or a loaded save forgets the waiting lines', opts, () => {
  assert.ok(cut(readFileSync(IMP, 'utf8'), 'SoundManager::clear()\n').includes('mPendingSays.clear();'));
});
