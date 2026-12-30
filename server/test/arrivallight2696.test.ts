// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2696 (finding 2508): who arrives by Divine or Almsivi Intervention stands in light on the screens of those who see
// them arrive, not on their own alone. The mover's page says it with its cell change, the server passes it on.
// The two pages are the Lua runner's: run.lua OT3-2696.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { srcMatch } from './srcassert';

const PEER_PASS = 'peer-secret-light';
const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
type Said = { cellKey?: string; light?: unknown; alone?: unknown };

test('OT3-2696: who sees them arrive is told of the light, and nobody else', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { server: { password: PEER_PASS } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const come = async (name: string, cellKey: string, x: number, y: number): Promise<TestClient> => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(cellKey, x, y, 0);
    return c;
  };
  const there = await come('There', '-2,2', -10000, 17000);
  const behind = await come('Behind', '-2,-9', -12400, -67900);
  const mover = await come('Mover', '-2,-9', -12412, -67944);
  await new Promise((r) => setTimeout(r, 300));
  const all = [there, behind, mover, peer];
  const go = async (cellKey: string, x: number, y: number, more: object): Promise<(Said | undefined)[]> => {
    for (const c of all) c.inbox.events.length = 0;
    mover.sendEvent('PlayerCellChange', { cellKey, x, y, z: 0, ...more });
    const sim = (await peer.waitEvent('PlayerCellChange', (v) => (v as Said).cellKey === cellKey)).value as Said; // (it takes it out of the inbox)
    await new Promise((r) => setTimeout(r, 150));
    return all.map((c) => c === peer ? sim : c.inbox.events.find((e) => e.name === 'PlayerCellChange' && (e.value as Said).cellKey === cellKey)?.value as Said | undefined);
  };
  let [a, b, own, sim] = await go('-2,2', -10100, 17000, { alone: true, light: true });
  assert.ok(a, 'whoever stands there is told that they came');
  assert.equal(a.light, true, 'and of the light');
  assert.equal(b?.light, undefined, 'whoever stands where they left sees none');
  assert.equal(own?.light, undefined, 'their own engine has shown it');
  assert.equal(sim?.light, undefined, 'the simulator shows nothing');
  assert.equal(sim?.alone, true, 'the followers stay, as before (finding 025)');
  await go('-2,-9', -12412, -67944, {});
  [a] = await go('-2,2', -10100, 17000, { alone: true });
  assert.ok(a);
  assert.equal(a.light, undefined, 'Recall has none');
  await go('-2,-9', -12412, -67944, {});
  [a] = await go('-2,2', -10100, 17000, { light: true });
  assert.equal(a?.light, undefined, 'nor has a door');
  await go('-2,-9', -12412, -67944, {});
  [a] = await go('-2,2', -10100, 17000, { alone: true, light: 'yes' });
  assert.equal(a?.light, undefined, 'and only true is true');
});

test('OT3-2696: the engine says it of the Interventions alone', existsSync(APP) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const s = readFileSync(join(APP, 'mwmechanics', 'spelleffects.cpp'), 'utf8');
  assert.equal(s.split('noteSelfTeleportLight()').length - 1, 1);
  srcMatch(s, /world->teleportToClosestMarker\(target, [^\n]*\);\s*if \(!caster\.isEmpty\(\)\)\s*\{\s*MWMP::noteSelfTeleportLight\(\);/);
  const p = readFileSync(join(APP, 'mwmp', 'puppets.cpp'), 'utf8');
  srcMatch(p, /void noteSelfTeleport\([\s\S]{0,500}sSelfTeleport\.mLight = false;/, 'the next teleport starts without');
  srcMatch(readFileSync(join(APP, 'mwmp', 'luabindings.cpp'), 'utf8'), /api\["takeSelfTeleport"\][\s\S]{0,400}out\["light"\] = move\.mLight;/);
});
