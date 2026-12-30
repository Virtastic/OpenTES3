// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2430: [rules] respawnGraceSeconds, how long nobody attacks a respawned player on their own account. 5 as before unless set;
// longer, it ends at the player's own first blow or hostile spell (mwmp/avatarbusy.hpp, compiled here with the host c++), or when they take
// something. The simulator's half is in the Lua runner ("finding 2430").
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { loadConfig } from '../src/config';
import { helpFor } from '../src/net/admin/help';
import { srcMatch } from './srcassert';
import { TestClient, tmpDataDir } from './helpers';
import { contentRef, eventsOf, groupWorld, settle, until, GROUP_CELL } from './partygroup';

const APPS = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const HDR = join(APPS, 'mwmp', 'avatarbusy.hpp');
const CXX = process.env.CXX || 'c++';
const src = existsSync(APPS) ? {} : { skip: 'openmw/ is not part of the server image' };
const cxx = !existsSync(APPS) ? src : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };

test('finding 2430: the mark: a plain one stands whatever they do, one "until a blow" ends at theirs and nobody else\'s', cxx, () => {
  assert.ok(existsSync(HDR), 'avatarbusy.hpp');
  const dir = tmpDir('avatarbusy-');
  try {
    writeFileSync(join(dir, 'main.cpp'), `
#include "avatarbusy.hpp"
#include <cstdio>
#include <functional>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
    MWMP::BusyAvatars<int, std::hash<int>, std::equal_to<int>> b;
    CHECK(!b.busy(1) && !b.struck(1));
    b.blow(1);
    CHECK(!b.busy(1) && !b.struck(1)); // nobody marked them
    b.set(1, false);
    b.blow(1);
    CHECK(b.busy(1) && !b.struck(1));
    b.set(2, true);
    b.blow(1);
    CHECK(b.busy(2) && !b.struck(2)); // another's blow
    b.blow(2);
    CHECK(!b.busy(2) && b.struck(2));
    b.blow(2);
    CHECK(!b.busy(2) && b.struck(2));
    b.set(2, true); // the next respawn
    CHECK(b.busy(2) && !b.struck(2));
    b.erase(2);
    b.blow(2);
    CHECK(!b.busy(2) && !b.struck(2));
    return failed;
}
`);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++17', '-Wall', '-Werror', '-I', join(APPS, 'mwmp'), join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr);
    const run = spawnSync(bin, [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finding 2430: every blow and harmful spell of a player\'s body says so, whether or not the threat rule is on', src, () => {
  const read = (...p: string[]) => readFileSync(join(APPS, ...p), 'utf8');
  srcMatch(read('mwmp', 'puppets.cpp'), /void noteAvatarHit\(ESM::RefNum victim, ESM::RefNum avatar\)\s*\{\s*busyAvatars\(\)\.blow\(avatar\);/);
  for (const f of ['npc.cpp', 'creature.cpp']) srcMatch(read('mwclass', f), /if \(MWMP::isAvatar\(attacker\.getCellRef\(\)\.getRefNum\(\)\)\)\s*MWMP::noteAvatarHit\(/, f);
  srcMatch(read('mwmechanics', 'spelleffects.cpp'), /isHarmful\)\s*target\.getClass\(\)\.onHit\(target, \{\}, \{\}, caster, true,/);
});

test('finding 2430: the number: 5 unless set, 0 to 60', () => {
  const dir = tmpDataDir();
  const of = (line: string) => { writeFileSync(join(dir, 'config.toml'), `[rules]\n${line}\n`); return loadConfig(dir).rules.respawnGraceSeconds; };
  assert.equal(of(''), 5);
  assert.equal(of('respawnGraceSeconds = 30'), 30);
  assert.equal(of('respawnGraceSeconds = 0'), 0);
  for (const bad of ['-1', '61', '"long"']) assert.throws(() => of(`respawnGraceSeconds = ${bad}`), bad);
});

test('finding 2430: only the simulator hears of it, and only when it is not the 5 it knows', async (t) => {
  for (const s of [undefined, 5, 30]) {
    const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: 'peer-secret-grace' }, ...(s === undefined ? {} : { rules: { respawnGraceSeconds: s } }) } });
    t.after(() => server.close());
    const peer = await TestClient.connect(server.port);
    peer.system = true;
    peer.hello();
    await peer.waitJson('SessionHelloOk');
    peer.sendJson({ t: 'SessionRegister', account: 'simpeer-world', password: 'peer-secret-grace', serverPassword: 'peer-secret-grace' });
    const said = await peer.waitJson('SessionWelcome');
    const c = await TestClient.connect(server.port);
    t.after(() => { c.close(); peer.close(); });
    const { welcome } = await c.joinAsNew('Walker');
    const flags = (w: unknown) => (w as { flags: Record<string, unknown> }).flags;
    assert.equal('respawnGrace' in flags(welcome), false, 'a player is not told');
    assert.equal(flags(said)['respawnGrace'], s === 30 ? 30 : undefined);
  }
});

test('finding 2430: whoever takes something is no longer left alone: said once for a respawn, not with the 5 seconds, not afterwards', async (t) => {
  for (const s of [5, 30]) {
    const w = await groupWorld(t, { rules: { respawnGraceSeconds: s } }), a = await w.join('Avis'), b = await w.join('Brannoc');
    const over = () => eventsOf(w.peer, 'AvatarGraceOver').map((e) => e['id']);
    let op = 0;
    const take = (f: typeof a) => f.c.sendEvent('ObjectTakeRequest', { opId: ++op, ref: contentRef(900 + op), cellKey: GROUP_CELL });
    take(a);
    await settle(300);
    assert.deepEqual(over(), [], 'nobody has died');
    a.me.respawnAt = Date.now();
    take(b);
    a.c.sendEvent('ContainerOpen', { ref: contentRef(950), cellKey: GROUP_CELL });
    await settle(300);
    assert.deepEqual(over(), [], 'a friend takes something; they look into a chest');
    take(a); take(a);
    if (s === 30) await until(() => over().length > 0, 'they take something');
    await settle(300);
    assert.deepEqual(over(), s === 30 ? [a.id] : []);
    a.me.respawnAt = Date.now() - 31_000;
    take(a);
    await settle(300);
    assert.equal(over().length, s === 30 ? 1 : 0, 'long ago');
    await w.stop();
  }
});

test('finding 2430: the dashboard says what the setting does', () => {
  assert.match(helpFor('rules', 'respawnGraceSeconds')?.text ?? '', /default 5, at most 60/);
});
