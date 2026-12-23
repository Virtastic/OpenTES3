// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1220 follow-up: the holder's bar report may carry where the blow landed (`hit`), so a
// watcher's puppet bleeds at the contact point. Cosmetic, holder-only, and bounded: a finite
// in-world vec3, rounded to whole units; anything else is stripped, the bars still relay.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const ACTOR_REF = { __refnum: { index: 42, contentFile: 0 } };
const BARS = { hp: { c: 10, b: 20 }, mp: { c: 1, b: 2 }, ft: { c: 3, b: 4 } };

test('ActorStatsDynamic hit position: bounded, rounded, else stripped', async (t) => {
  const server: RunningServer = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } } });
  t.after(() => server.close());
  const a = await TestClient.simPeer(server.port, PEER_PASS, 'Alice');
  a.sendCellChange('0,0', 0, 0, 0);
  const grant = await a.waitEvent('ActorAuthorityGrant');
  const epoch = (grant.value as { epoch: number }).epoch;
  const b = await TestClient.connect(server.port);
  await b.joinAsNew('Bob');
  b.sendCellChange('0,0', 0, 0, 0);
  await b.waitEvent('ActorAuthorityInfo');

  const send = (hit: unknown): void => a.sendEvent('ActorStatsDynamic', { cellKey: '0,0', epoch, ref: ACTOR_REF, ...BARS, hit } as never);
  const next = async (): Promise<Record<string, unknown>> => {
    return (await b.waitEvent('ActorStatsDynamic')).value as Record<string, unknown>;
  };

  send({ x: 10.4, y: -20.6, z: 130.2 });
  assert.deepEqual((await next())['hit'], { x: 10, y: -21, z: 130 });

  send({ x: 1e9, y: 0, z: 0 }); // outside the world
  const far = await next();
  assert.equal(far['hit'], undefined);
  assert.deepEqual(far['hp'], BARS.hp); // the bars still relay

  send({ x: 1, y: 2 }); // not a vec3
  assert.equal((await next())['hit'], undefined);

  send({ x: 1, y: 2, z: 3, extra: 'x'.repeat(4000) }); // only x/y/z travel
  assert.deepEqual((await next())['hit'], { x: 1, y: 2, z: 3 });

  // Finding 633: the weapon an NPC struck with rides along (the watcher's script may ask HitOnMe), bounded.
  send({ x: 1, y: 2, z: 3, by: 'solvistapp' });
  assert.deepEqual((await next())['hit'], { x: 1, y: 2, z: 3, by: 'solvistapp' });
  for (const by of ['x'.repeat(200), 7, '', { a: 1 }]) {
    send({ x: 1, y: 2, z: 3, by });
    assert.deepEqual((await next())['hit'], { x: 1, y: 2, z: 3 }, `by ${JSON.stringify(by).slice(0, 20)} is dropped, the point kept`);
  }

  // Finding 639: what last wounded it, for who comes later: a record id or nothing.
  const was = async (v: unknown): Promise<unknown> => { a.sendEvent('ActorStatsDynamic', { cellKey: '0,0', epoch, ref: ACTOR_REF, ...BARS, was: v } as never); return (await next())['was']; };
  assert.equal(await was('solvistapp'), 'solvistapp');
  for (const v of ['x'.repeat(200), 7, '', { a: 1 }]) assert.equal(await was(v), undefined);

  // Finding 1978: the shield that stopped a blow: one of the engine's three sounds.
  const blk = async (v: unknown): Promise<unknown> => { a.sendEvent('ActorStatsDynamic', { cellKey: '0,0', epoch, ref: ACTOR_REF, ...BARS, blk: v } as never); return (await next())['blk']; };
  assert.equal(await blk('Heavy Armor Hit'), 'Heavy Armor Hit');
  for (const v of ['Thunderclap', 7, '', { a: 1 }]) assert.equal(await blk(v), undefined);

  // Finding 2100: the armour a blow met: one of the engine's three sounds.
  const arm = async (v: unknown): Promise<unknown> => { a.sendEvent('ActorStatsDynamic', { cellKey: '0,0', epoch, ref: ACTOR_REF, ...BARS, arm: v } as never); return (await next())['arm']; };
  assert.equal(await arm('Light Armor Hit'), 'Light Armor Hit');
  for (const v of ['Thunderclap', 7, '', { a: 1 }]) assert.equal(await arm(v), undefined);

  // Finding 1979: a punch landed.
  const pn = async (v: unknown): Promise<unknown> => { a.sendEvent('ActorStatsDynamic', { cellKey: '0,0', epoch, ref: ACTOR_REF, ...BARS, pn: v } as never); return (await next())['pn']; };
  assert.equal(await pn(true), true);
  for (const v of [false, 1, 'x']) assert.equal(await pn(v), undefined);

  // Finding 1977: a blow that threw it down says so, and nothing else travels under that name.
  const kd = async (v: unknown): Promise<unknown> => { a.sendEvent('ActorStatsDynamic', { cellKey: '0,0', epoch, ref: ACTOR_REF, ...BARS, kd: v } as never); return (await next())['kd']; };
  assert.equal(await kd(true), true);
  for (const v of [false, 1, 'x'.repeat(200), { a: 1 }]) assert.equal(await kd(v), undefined);
});
