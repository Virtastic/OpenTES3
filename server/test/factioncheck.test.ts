// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278: faction rank is client-declared (FactionUpdate). The server now checks it can be
// real: the faction exists in content, the rank is within its ranks, a rise is one step, and a
// join / promotion / reinstatement comes with a dialogue or a journal write. "observe" (the
// default) counts and stores but does not show the rank as a title; "enforce" refuses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';
import { topFaction } from '../src/core/titles';

const NPC_REF = { __refnum: { index: 300, contentFile: 0 } };
const settle = () => new Promise((r) => setTimeout(r, 200));

async function boot(t: { after(fn: () => unknown): void }, mode: 'observe' | 'enforce') {
  const dataDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ factions: { 'fighters guild': 10, 'mages guild': 10 } }));
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { factionCheck: mode } } as never });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { welcome } = await c.joinAsNew('Guildie');
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await settle();
  return { server, dataDir, c, charId: String(welcome['characterId']) };
}
type Doc = { factions?: Record<string, { rank: number; expelled?: boolean }>; factionsUnverified?: Record<string, number> };
const talk = async (c: TestClient) => {
  c.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '0,0', want: true });
  await c.waitEvent('DialogueLockResult');
};

test('enforce: an honest join and promotions in dialogue land; a jump, an invented faction and a raise with no cause do not', async (t) => {
  const { server, dataDir, c, charId } = await boot(t, 'enforce');
  c.sendEvent('FactionUpdate', { factionId: 'mages guild', rank: 1 }); // no dialogue, no journal write
  await settle();
  await talk(c);
  c.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 1, reputation: 0 }); // PCJoinFaction
  c.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 2, reputation: 5 }); // PCRaiseRank
  c.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 9, reputation: 5 }); // +7: clamped to +1
  c.sendEvent('FactionUpdate', { factionId: 'made up guild', rank: 1 });
  c.sendEvent('FactionUpdate', { factionId: 'mages guild', rank: 11 }); // past its ranks
  await settle();
  // Expulsion and demotion need no cause (they only ever lose standing).
  c.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 2, reputation: 5, expelled: true });
  await settle();
  await server.flush();
  const doc = readPlayerDoc(dataDir, charId) as Doc;
  assert.deepEqual(doc.factions?.['fighters guild'], { rank: 2, reputation: 5, expelled: true });
  assert.equal(doc.factions?.['made up guild'], undefined, 'an invented faction was stored');
  assert.equal(doc.factions?.['mages guild'], undefined, 'a join with no cause, or a rank past the faction, was stored');
});

test('observe (default): an implausible rank is stored for the owner but not shown as a title', async (t) => {
  const { server, dataDir, c, charId } = await boot(t, 'observe');
  c.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 10 }); // Grandmaster, out of nowhere
  await settle();
  await server.flush();
  let doc = readPlayerDoc(dataDir, charId) as Doc;
  assert.equal(doc.factions?.['fighters guild']?.rank, 10, 'observe must not refuse');
  assert.deepEqual(doc.factionsUnverified, { 'fighters guild': 0 });
  assert.equal(topFaction(doc.factions, doc.factionsUnverified), undefined, 'the unverified rank is shown as a title');
  // A plausible path afterwards (talk, join at 1) clears the mark.
  await talk(c);
  c.sendEvent('FactionUpdate', { factionId: 'fighters guild', rank: 1 });
  await settle();
  await server.flush();
  doc = readPlayerDoc(dataDir, charId) as Doc;
  assert.equal(doc.factionsUnverified, undefined);
  assert.deepEqual(topFaction(doc.factions, doc.factionsUnverified), { faction: 'fighters guild', rank: 1 });
});

test('topFaction caps a marked faction at its verified rank', () => {
  assert.deepEqual(topFaction({ a: { rank: 9 }, b: { rank: 4 } }, { a: 3 }), { faction: 'b', rank: 4 });
  assert.deepEqual(topFaction({ a: { rank: 9 }, b: { rank: 2 } }, { a: 3 }), { faction: 'a', rank: 3 });
});
