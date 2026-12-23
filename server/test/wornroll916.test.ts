// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 916: an item enchanted with a constant effect of a range (Fortify Strength 1 to 25) was rolled by the owner's
// engine and again by the sim peer's body. The owner's roll travels with the worn items now, is held to the
// enchantment's range, and is there again at the next login.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import type { JsLike } from '../src/proto/lser';
import { TestClient, tmpDataDir } from './helpers';

const LEFT = 11, RIGHT = 12;
type Roll = { s: number; e: number; m: number };
type Eq = { id: number; slots: unknown; rolls?: Roll[] };

test('the owner\'s rolls reach the others with the worn items, in range only, and the next login', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(t), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port), b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await a.joinAsNew('Enchanter'); await b.joinAsNew('Beside');
  for (const c of [a, b]) { c.sendCellChange('0,0', 0, 0, 0); await c.waitEvent('PlayerCellChange'); }
  a.sendEvent('PlayerAppearance', { name: 'Enchanter', race: 'dark elf', isMale: true, head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_01', class: 'warrior' });
  // The enchantment and the ring, as the game registers them: Fortify Strength 1 to 25, and a fixed Light 5.
  const made = async (tempId: number, kind: string, data: JsLike): Promise<string> => {
    a.sendEvent('RecordCreate', { tempId, kind, data });
    return ((await a.waitEvent('RecordCreateAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { recordNetId: string }).recordNetId;
  };
  const ench = await made(1, 'enchantment', { type: 3, isAutocalc: true, cost: 1, charge: 0, effects: [
    { id: 'fortifyattribute', affectedAttribute: 'strength', range: 0, magnitudeMin: 1, magnitudeMax: 25, duration: 1, area: 0 },
    { id: 'light', range: 0, magnitudeMin: 5, magnitudeMax: 5, duration: 1, area: 0 }] });
  const ring = await made(2, 'clothing', { name: 'Ring of Luck', type: 8, enchant: ench });
  a.sendEvent('PlayerInventory', { items: [{ id: ring, n: 2 }] });
  const wear = async (rolls: Roll[] | undefined): Promise<Roll[]> => {
    b.inbox.events.length = 0;
    a.sendEvent('PlayerEquipment', { slots: new Map([[LEFT, ring], [RIGHT, ring]]), ...(rolls ? { rolls } : {}) });
    const got = (await b.waitEvent('PlayerEquipment')).value as Eq;
    return (got.rolls ?? []).map(({ s, e, m }) => ({ s, e, m }));
  };
  // Two equal rings, a size each.
  const good = [{ s: LEFT, e: 0, m: 23 }, { s: RIGHT, e: 0, m: 7 }];
  assert.deepEqual(await wear(good), good);
  // Put on again until the roll is good: each wearing is told.
  assert.deepEqual(await wear([{ s: LEFT, e: 0, m: 25 }, good[1]!]), [{ s: LEFT, e: 0, m: 25 }, good[1]]);
  // More than the enchantment can give, an effect it has not, a slot with nothing in it, not a number.
  assert.deepEqual(await wear([{ s: LEFT, e: 0, m: 26 }, { s: LEFT, e: 5, m: 9 }, { s: 3, e: 0, m: 9 }, { s: RIGHT, e: 0, m: 0 }]), []);
  assert.deepEqual(await wear(undefined), []);
  assert.deepEqual(await wear(good), good);
  // Whoever comes later is told too, and the character's own next login gets them back.
  const late = await TestClient.connect(server.port); t.after(() => late.close());
  await late.joinAsNew('Later'); late.sendCellChange('0,0', 0, 0, 0);
  assert.deepEqual(((await late.waitEvent('PlayerEquipment')).value as Eq).rolls?.map(({ s, e, m }) => ({ s, e, m })), good);
  a.ws.terminate(); await a.closed;
  const again = await TestClient.connect(server.port); t.after(() => again.close());
  const rec = (await again.joinExisting('Enchanter'))['playerRecord'] as { wornRolls?: Roll[] };
  assert.deepEqual(rec.wornRolls, good, 'a relog is not another wearing');
});

const ROOT = join(import.meta.dirname, '..', '..');
const ENGINE = join(ROOT, 'openmw', 'apps', 'openmw'), MWMP = join(ENGINE, 'mwmp');
const here = existsSync(join(MWMP, 'puppets.cpp'));
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const DRIVER = `
#include "wornroll.hpp"
#include <cmath>
#include <cstdio>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
using namespace MWMP;
int main()
{
    const std::vector<WornRoll> told{ { 11, "Generated:0x1a", 0, 23 }, { 12, "Generated:0x1a", 0, 7 }, { 12, "generated:0x1a", 1, NAN } };
    CHECK(wornRoll(told, 11, "generated:0x1A", 0, 1, 25) == 23.f);
    CHECK(wornRoll(told, 12, "Generated:0x1a", 0, 1, 25) == 7.f); // two equal rings, a size each
    CHECK(!wornRoll(told, 11, "Generated:0x1b", 0, 1, 25)); // another item in the slot
    CHECK(!wornRoll(told, 11, "Generated:0x1a", 1, 1, 25)); // another effect
    CHECK(!wornRoll(told, 11, "Generated:0x1a", 0, 1, 20)); // more than this record gives
    CHECK(!wornRoll(told, 12, "Generated:0x1a", 1, 1, 25)); // not a number
    CHECK(!wornRoll({}, 11, "Generated:0x1a", 0, 1, 25));
    return failed;
}
`;
test('the engine uses the told size for that slot, item and effect, within its own range', here && haveCxx ? {} : { skip: 'no engine tree or no host compiler' }, () => {
  const dir = tmpDir('wornroll-');
  try {
    writeFileSync(join(dir, 'd.cpp'), DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', MWMP, join(dir, 'd.cpp'), '-o', join(dir, 'd')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(join(dir, 'd'), [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout.slice(0, 2000));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the roll of a worn item asks for the told size first', here ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const fx = readFileSync(join(ENGINE, 'mwmechanics', 'spelleffects.cpp'), 'utf8');
  const from = fx.indexOf('if (const auto told = MWMechanics::toldWornRoll(target, spellParams, effect))');
  const body = from < 0 ? '' : fx.slice(from, fx.indexOf('\n    }\n', from)); // to the end of rollFor
  assert.ok(/^[^\n]*\n\s*return \*told;/.test(body), 'the told size is returned');
  assert.ok(body.includes('return roll(effect);'), '...before anything is rolled'); // finding 1520 keeps a curse's roll between the two
});
