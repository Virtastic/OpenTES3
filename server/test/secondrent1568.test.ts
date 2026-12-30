// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1568 (OT3-3300): TWO FRIENDS RENT AT THE SAME INN. The leader has paid, so the door stands open on the friend's
// screen too. The friend pays as well: the script's Unlock changed nothing there and was told to nobody, and with the leader's day
// the room was shut for the friend.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { groupWorld, settle, contentRef, GROUP_CELL as CELL, type Friend } from './partygroup';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'openmw', 'apps', 'openmw'), RULE = join(APP, 'mwmp', 'unlocknews.hpp');
const CXX = process.env.CXX ?? 'c++', noCxx = spawnSync(CXX, ['--version']).status !== 0;
const DRIVER = `#include "unlocknews.hpp"
#include <cstdio>
struct Page { // one door, as OpUnlock and OpLock treat it
    MWMP::UnlockNews<int> mNews; bool mLocked = true; int mTold = 0;
    void unlock() { const bool locked = mLocked; mLocked = false; if (mNews.unlock(7, locked)) ++mTold; }
    void lock() { mLocked = true; mNews.lock(7); }
};
int main() {
    int bad = 0;
    const auto is = [&](const char* what, int got, int want) { if (got != want) { ++bad; std::printf("%s: %d, not %d\\n", what, got, want); } };
    { Page p; p.unlock(); is("a room paid for alone", p.mTold, 1); p.unlock(); is("said again on the next frame", p.mTold, 1); }
    { Page p; p.mLocked = false; p.unlock(); is("a room the leader has paid for", p.mTold, 1); for (int i = 0; i < 600; ++i) p.unlock(); is("said on every frame", p.mTold, 1); }
    { Page p; p.mLocked = false; p.unlock(); p.lock(); p.mLocked = false; p.unlock(); is("the next day, beside the leader again", p.mTold, 2); }
    { Page p; p.unlock(); p.mLocked = true; p.unlock(); is("locked again by the server, and paid again", p.mTold, 2); }
    { Page p; p.mNews.unlock(8, false); p.mLocked = false; p.unlock(); is("another door is another matter", p.mTold, 1); }
    std::printf("%d wrong\\n", bad); return bad;
}
`;
test('finding 1568: a script that unlocks a door the leader has open is told once, and once more after its own Lock', { skip: !existsSync(APP) || noCxx }, () => {
  const out = mkdtempSync(join(tmpdir(), 'omw-rent-'));
  try {
    writeFileSync(join(out, 't.cpp'), DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', dirname(RULE), '-o', join(out, 't'), join(out, 't.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
    assert.equal(spawnSync(join(out, 't'), [], { encoding: 'utf8', timeout: 20_000 }).stdout, '0 wrong\n');
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('finding 1568: the engine asks for every Unlock of a script, not only where the door is locked on the screen', { skip: !existsSync(APP) }, () => {
  const cpp = readFileSync(join(APP, 'mwscript', 'miscextensions.cpp'), 'utf8');
  const op = (name: string): string => { const at = cpp.indexOf(`class ${name} : public`); assert.ok(at > 0, name); return cpp.slice(at, cpp.indexOf('\n        };', at)); };
  assert.match(op('OpUnlock'), /const bool locked = ptr\.getCellRef\(\)\.isLocked\(\);\s*if \(locked\)\s*ptr\.getCellRef\(\)\.unlock\(\);[^{}]*if \(MWMP::scriptUnlockIsNews\(ptr, locked\) && MWMP::notesEffectOn\(ptr\)\)\s*\{\s*MWMP::ScriptNote note = MWMP::effectNote\("unlock", ptr\);/);
  assert.match(op('OpLock'), /lock\(lockLevel\);\s*MWMP::scriptLocked\(ptr\);/);
});

// The server's half, there since finding 1567: what the page now says is enough.
test('finding 1568: both have paid; the leader\'s day ends, and the room stays the friend\'s', async (t) => {
  const REFS = { [CELL]: { 'c:51:0': { id: 'rent_inn_door', ops: ['lock', 'unlock'] } } };
  const w = await groupWorld(t, {}, REFS, { 'phase-locks.json': { [CELL]: { 'c:51:0': { level: 20 } } } });
  const leader = await w.join('Avis'), friend = await w.join('Brannoc');
  const script = async (f: Friend, kind: 'unlock' | 'lock'): Promise<void> => {
    f.c.sendEvent('ScriptEffect', { ref: contentRef(51), cellKey: CELL, kind, args: { level: kind === 'lock' ? 50 : 0 }, script: 'pub_inn' });
    await settle(300);
  };
  const swings = async (f: Friend): Promise<boolean> => {
    const seen = w.peer.inbox.events.length;
    f.c.sendEvent('DoorState', { ref: contentRef(51), cellKey: CELL, open: true });
    await settle(300);
    return w.peer.inbox.events.slice(seen).some((e) => e.name === 'DoorState');
  };
  w.party(leader, friend);
  await script(leader, 'unlock');
  assert.equal(await swings(friend), true, 'open for the friend beside the leader');
  await script(friend, 'unlock');
  await script(leader, 'lock');
  assert.equal(await swings(leader), false, "the leader's day is over");
  assert.equal(await swings(friend), true, 'the friend has paid');
  await script(friend, 'lock');
  assert.equal(await swings(friend), false, 'until their own day is over');
});
