// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3667: what a touch spell or a blade that casts when it strikes shows on the body it lands on. The simulator notes it
// (mwmp/bodyflash.hpp), the server sends it to whoever sees that body (core/bodyflash.ts), the page draws it once although
// it may have drawn it already (FlashBook).
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { startServer } from '../src/server';
import { FLASH_REACH, BodyFlashes, parseFlash } from '../src/core/bodyflash';
import { TestClient, tmpDataDir } from './helpers';
import { jsToL, type JsLike, type LTable } from '../src/proto/lser';
import type { Player } from '../src/core/players';

const MWMP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwmp');
const CXX = process.env.CXX || 'c++';
const opts = !existsSync(join(MWMP, 'bodyflash.hpp')) ? { skip: 'openmw/ is not part of the server image' }
  : spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status !== 0 ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "bodyflash.hpp"
#include <cstdio>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
using namespace MWMP;
int main()
{
    FlashNotes<int> notes;
    // One spell of two effects is one note; the same effect twice is one; a second caster, a blade: notes of their own.
    notes.add(7, 1, FlashKind::Spell, true, "firedamage", 10.0);
    notes.add(7, 1, FlashKind::Spell, true, "drainhealth", 10.0);
    notes.add(7, 1, FlashKind::Spell, true, "drainhealth", 10.0);
    notes.add(7, 2, FlashKind::Spell, true, "firedamage", 10.0);
    notes.add(7, 1, FlashKind::Strike, false, "firedamage", 10.0);
    auto got = notes.take(10.1);
    CHECK(got.size() == 3 && got[0].mEffects.size() == 2 && got[0].mDrawn && got[1].mCaster == 2);
    CHECK(got[2].mKind == FlashKind::Strike && !got[2].mDrawn);
    CHECK(flashWord(FlashKind::Spell) == nullptr && std::string(flashWord(FlashKind::Strike)) == "strike");
    // OT3-3668: a soul that is caught has no effects, and is a note all the same.
    notes.add(7, 1, FlashKind::Catch, false, {}, 10.1);
    const auto soul = notes.take(10.1);
    CHECK(std::string(flashWord(FlashKind::Absorb)) == "absorb" && std::string(flashWord(FlashKind::Reflect)) == "reflect" // OT3-3607
        && std::string(flashWord(FlashKind::Back)) == "back");
    CHECK(soul.size() == 1 && soul[0].mEffects.empty() && std::string(flashWord(soul[0].mKind)) == "catch");
    CHECK(notes.take(10.1).empty());
    // Nobody takes them: they are gone after a second, and there are never more than sMax.
    for (int i = 0; i < 1000; ++i)
        notes.add(i, 1, FlashKind::Spell, false, "light", 20.0);
    CHECK(notes.size() == FlashNotes<int>::sMax);
    notes.add(5, 1, FlashKind::Spell, false, "light", 21.5);
    CHECK(notes.size() == 1);
    CHECK(notes.take(23.0).empty());
    for (int i = 0; i < 20; ++i)
        notes.add(5, 1, FlashKind::Spell, false, "e" + std::to_string(i), 30.0);
    CHECK(notes.take(30.0).at(0).mEffects.size() == FlashNotes<int>::sMaxEffects);

    // The bolt strikes on this page and the word comes after it, or before it: one light.
    FlashBook<int> book;
    CHECK(book.draw(7, "fire", false, 1.0) && !book.draw(7, "fire", true, 1.2));
    CHECK(book.draw(7, "fire", true, 2.0) && !book.draw(7, "fire", false, 2.3));
    // The word alone (a touch; a bolt that missed on this page), another body, another effect.
    CHECK(book.draw(7, "fire", true, 3.0) && book.draw(8, "fire", false, 3.0) && book.draw(7, "cold", false, 3.0));
    // Two fireballs in a second are two lights, whichever way the four pictures and words come.
    FlashBook<int> two;
    CHECK(two.draw(7, "fire", false, 1.0) && two.draw(7, "fire", false, 1.1) && !two.draw(7, "fire", true, 1.2) && !two.draw(7, "fire", true, 1.3));
    CHECK(two.draw(7, "fire", true, 1.4));
    // Later than that they have nothing to do with each other.
    FlashBook<int> late;
    CHECK(late.draw(7, "fire", false, 1.0) && late.draw(7, "fire", true, 3.5));
    std::printf("done, %d failed\\n", failed);
    return failed == 0 ? 0 : 1;
}
`;

test('OT3-3667: the notes of the simulator are bounded and forgotten; a page draws one light once', opts, () => {
  const dir = tmpDir('bodyflash-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', MWMP, join(dir, 'main.cpp'), '-o', join(dir, 'a.out')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2_000));
    const run = spawnSync(join(dir, 'a.out'), { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('OT3-3667: the page leaves a blade\'s flash to the simulator only when the server says it comes, and a bolt\'s light is one', opts, () => {
  const app = join(MWMP, '..');
  const fx = readFileSync(join(app, 'mwmechanics', 'spelleffects.cpp'), 'utf8'), bolt = readFileSync(join(app, 'mwworld', 'projectilemanager.cpp'), 'utf8');
  srcMatch(fx, /Flag_Lua\) && !\(onStrike && MWMP::strikesTold\(\)\)\)\s*playEffects\(/);
  srcMatch(fx, /playEffects\(target, \*magicEffect, \(isTemporary \|\| \(isEquipment && playNonLooping\)\)\);\s*if \(isTemporary\)\s*tellFlash\(/);
  srcMatch(bolt, /plan\.hitOnTarget[^;]*flashDue\([^;]*false\)\)\s*MWMechanics::playEffects/);
  srcMatch(readFileSync(join(app, 'mwmechanics', 'actors.cpp'), 'utf8'), /conjuration hit"\), 1\.f, 1\.f\);[^;]*FlashKind::Catch, false, \{\}\);\s*return;/); // OT3-3668
  srcMatch(fx, /VFX_Absorb[\s\S]{0,900}FlashKind::Absorb, false, \{\}\)/); // OT3-3607
  srcMatch(readFileSync(join(app, 'mwmechanics', 'activespells.cpp'), 'utf8'), /VFX_Reflect[\s\S]{0,1100}FlashKind::Reflect, false, \{\}\)/);
  const net = readFileSync(join(app, '..', '..', 'files', 'data', 'scripts', 'mp', 'net.lua'), 'utf8');
  srcMatch(net, /setStrikesTold, net\.flags\.flashes == true\)/);
});

type Body = Record<string, JsLike>;
const table = (b: Body): LTable => jsToL(b) as LTable;

test('OT3-3667: a malformed light is refused, and a crowd does not drown one player', () => {
  assert.deepEqual(parseFlash(table({ fx: ['firedamage'], by: 3, own: true, x: 1, y: 2, z: 3, k: 'strike', extra: 1 }), 5),
    { by: 3, own: true, at: { x: 1, y: 2, z: 3 }, out: { fx: ['firedamage'], k: 'strike', t: 5 } });
  for (const bad of [{}, { fx: [] }, { fx: ['a'.repeat(49)] }, { fx: ['<b>'] }, { fx: [1] }, { fx: Array(9).fill('light') }, { fx: ['light'], k: 'banana' }, { fx: ['light'], k: 'catch' }, { fx: ['light'], k: 'reflect' }, { k: 'back' }, { k: 'strike' }]) {
    assert.equal(parseFlash(table(bad as Body)), undefined, JSON.stringify(bad));
  }
  assert.deepEqual(parseFlash(table({ k: 'catch', by: 3, x: 1, y: 2, z: 3 }), 5)?.out, { k: 'catch', t: 5 }, 'OT3-3668: a soul caught names no effect');
  const flashes = new BodyFlashes();
  const f = parseFlash(table({ fx: ['firedamage'], by: 9, own: false, x: 0, y: 0, z: 0 }))!;
  const at = (id: number, x: number): Player => ({ id, inWorld: true, pose: { x, y: 0, z: 0 } }) as unknown as Player;
  const near = at(1, 100), far = at(2, FLASH_REACH + 1), striker = at(9, 0);
  let got = 0;
  for (let i = 0; i < 500; i++) if (flashes.to(near, f)) got++;
  assert.ok(got >= 60 && got <= 70, `${got} of 500 at once`);
  assert.equal(flashes.to(far, f), false, 'too far to see it');
  for (let i = 0; i < 100; i++) assert.equal(flashes.to(striker, f), true, 'one\'s own blow always passes');
  assert.equal(flashes.to(striker, { ...f, own: true }), false, 'their page drew it as they cast');
  assert.equal(flashes.to(near, f, near.id), false, 'their own body: shown with the spell itself');
  let body = 0;
  for (let i = 0; i < 100; i++) if (flashes.body('c50')) body++;
  assert.ok(body >= 24 && body <= 26, `${body} of 100 on one body`);
});

test('OT3-3667: a light on a body reaches everybody beside it, and only the simulator can say one', async (t) => {
  const PASS = 'peer-pass', CELL = '0,0', REF = { __refnum: { index: 50, contentFile: 0 } };
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { harness: true } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const epoch = (grant.value as { epoch: number }).epoch;
  const join = async (name: string): Promise<TestClient> => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.playerId = (await c.joinAsNew(name)).playerId;
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    return c;
  };
  const a = await join('Avis'), b = await join('Brannoc'), c = await join('Cassia');
  const all = [a, b, c];
  const lights = (who: TestClient, name: string): Body[] => who.inbox.events.filter((e) => e.name === name).map((e) => {
    const { t: at, ...rest } = e.value as Body;
    assert.ok(typeof at === 'number' && Math.abs(Date.now() - at) < 60_000, 'stamped with the server\'s clock');
    return rest;
  });
  const place = { x: 4100, y: 4100, z: 0 };
  // A's touch on an NPC: B and C are told, A drew it. A's blade: A is told too.
  peer.sendEvent('ActorFlash', { ref: REF, cellKey: CELL, epoch, fx: ['absorbhealth'], by: a.playerId, own: true, ...place });
  peer.sendEvent('ActorFlash', { ref: REF, cellKey: CELL, epoch, fx: ['absorbhealth'], k: 'strike', by: a.playerId, ...place });
  // OT3-3668: a soul goes into A's gem: A sees it too, for their page knows nothing of it.
  peer.sendEvent('ActorFlash', { ref: REF, cellKey: CELL, epoch, k: 'catch', by: a.playerId, ...place });
  // On B's body: A and C.
  peer.sendEvent('AvatarFlash', { pid: b.playerId, fx: ['restorehealth'], by: c.playerId, ...place });
  // OT3-3607: B takes C's spell in, throws one back, and it lands on C: all three see each, B on their own body and C too.
  peer.sendEvent('AvatarFlash', { pid: b.playerId, k: 'absorb', by: c.playerId, ...place });
  peer.sendEvent('AvatarFlash', { pid: b.playerId, k: 'reflect', by: c.playerId, ...place });
  peer.sendEvent('AvatarFlash', { pid: c.playerId, fx: ['firedamage'], k: 'back', by: b.playerId, ...place });
  // Not from a player, and nothing malformed.
  a.sendEvent('ActorFlash', { ref: REF, cellKey: CELL, epoch, fx: ['forged'], ...place });
  a.sendEvent('AvatarFlash', { pid: b.playerId, fx: ['forged'], ...place });
  peer.sendEvent('ActorFlash', { ref: REF, cellKey: CELL, epoch, fx: ['x'.repeat(99)], ...place });
  await a.waitUntil(() => lights(a, 'PlayerFlash').length >= 4 && lights(c, 'PlayerFlash').length >= 4 && lights(b, 'PlayerFlash').length >= 3 && lights(b, 'ActorFlash').length >= 3, 'the lights arrive');
  await new Promise((r) => setTimeout(r, 200));
  const spell = { ref: REF, cellKey: CELL, epoch, fx: ['absorbhealth'] }, strike = { ...spell, k: 'strike' }, soul = { ref: REF, cellKey: CELL, epoch, k: 'catch' };
  const onB = { pid: b.playerId, fx: ['restorehealth'] };
  const turned = [{ pid: b.playerId, k: 'absorb' }, { pid: b.playerId, k: 'reflect' }, { pid: c.playerId, fx: ['firedamage'], k: 'back' }];
  assert.deepEqual(all.map((x) => lights(x, 'ActorFlash')), [[strike, soul], [spell, strike, soul], [spell, strike, soul]]);
  assert.deepEqual(all.map((x) => lights(x, 'PlayerFlash')), [[onB, ...turned], turned, [onB, ...turned]]);
});
