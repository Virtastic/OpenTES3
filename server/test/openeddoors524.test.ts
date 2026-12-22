// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 524: WHO WALKS WITH YOU PASSES THE DOOR YOU UNLOCKED. A lock opened by hand is that character's own
// (OT3-381), so on the sim peer, which walks every NPC, the door stays locked: a companion or an escort still on the
// other side when it was shut again stood before it for good. mwmp/openeddoors.hpp remembers on the peer who has opened
// which locked door; whoever follows, escorts or chases that character opens it too, and that swing is theirs, not the
// world's. The Lua half is in wasm-build/lua-tests/run.lua, "finding 524".
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const APPS = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const src = existsSync(join(APPS, 'mwmechanics', 'aipackage.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = 'skip' in src ? src : spawnSync('g++', ['--version']).status === 0 ? {} : { skip: 'no g++' };
const read = (p: string) => readFileSync(join(APPS, p), 'utf8');

test('finding 524: a door is open to the company of who opened it, while it has the lock it had then (host c++)', host, () => {
  const dir = tmpDir('openeddoors-');
  writeFileSync(join(dir, 't.cpp'), `#include "${join(APPS, 'mwmp', 'openeddoors.hpp')}"
#include <cstdio>
int main() {
  MWMP::OpenedDoors<int> d;
  d.note(7, "anna", 50);
  std::printf("%d %d %d\\n", d.opened(7, "anna", 50), d.opened(7, "bert", 50), d.opened(8, "anna", 50));
  std::printf("locked again by a script: %d\\n", d.opened(7, "anna", 100));
  d.note(7, "anna", 100);
  std::printf("opened again: %d\\n", d.opened(7, "anna", 100));
  d.rename("anna", "carl");
  std::printf("%d %d\\n", d.opened(7, "anna", 100), d.opened(7, "carl", 100));
  for (int i = 0; i < 100000; ++i) d.note(i, "bert", 1);
  std::printf("%d %d\\n", d.size() <= 4096, d.opened(99999, "bert", 1));
}`);
  execFileSync('g++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-o', join(dir, 't'), join(dir, 't.cpp')]);
  assert.deepEqual(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim().split('\n'),
    ['1 0 0', 'locked again by a script: 0', 'opened again: 1', '0 1', '1 1']);
});

test('finding 524: a walker before a locked door asks whether somebody it walks with, or after, has opened it', src, () => {
  const a = read('mwmechanics/aipackage.cpp');
  srcMatch(a, /AiPackage::openDoors\([\s\S]{0,1500}?isOpenToCompany\(actor, door\)[\s\S]{0,300}?activateDoor\(door, MWWorld::DoorState::Opening\);/);
  srcMatch(a, /bool isOpenToCompany\([\s\S]{0,900}?MWMP::isSimPeer\(\)[\s\S]{0,900}?getAiSequence\(\)[\s\S]{0,500}?MWMP::doorOpenedBy\(/);
  srcMatch(read('mwmp/luabindings.cpp'), /api\["noteDoorOpened"\] = /);
});

test('finding 524: the swing of a door that is locked for others is heard, and not kept for the world', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: 'peer-pass-524' } } as never });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Leader');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('WorldCellState');
  const peer = await TestClient.simPeer(server.port, 'peer-pass-524');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('WorldCellState');
  const swing = async (index: number, own?: true) => {
    peer.sendEvent('DoorState', { ref: { __refnum: { index, contentFile: 0 } }, cellKey: '0,0', open: true, ...(own ? { own } : {}) });
    await a.waitEvent('DoorState', (v) => (v as { ref: { __refnum: { index: number } } }).ref.__refnum.index === index);
  };
  await swing(701, true); // the companion opens it because the Leader has: the door is still locked on the peer
  await swing(702);
  a.inbox.events.length = 0;
  a.sendEvent('ResyncRequest', { cellKey: '0,0' });
  const { doors } = (await a.waitEvent('WorldCellState')).value as { doors: Record<string, boolean> };
  assert.equal(doors['c:702:0'], true, 'control: a door the peer opens for anybody is everybody\'s');
  assert.equal(doors['c:701:0'], undefined, 'the next one to come finds it shut and locked');
});
