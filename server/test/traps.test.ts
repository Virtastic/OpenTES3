// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-366: a trap disarmed or sprung is persisted on the cell doc, replayed in WorldCellState.traps,
// and forgotten with a deleted placed ref. OT3-1063 (finding 021): a human's removal is their own
// (doc.disarmed), as a hand unlock is; [economy] handUnlocksShared keeps it shared and relayed.

import test from 'node:test';
import assert from 'node:assert/strict';
import { CellStore, emptyCellDoc, pruneCharacters } from '../src/persist/cellstore';
import { cellStateBody, viewerFree } from '../src/core/worldstate';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const CHEST = { __refnum: { index: 4242, contentFile: 0 } };

async function boot(t: test.TestContext, shared: boolean) {
  const dataDir = tmpDataDir();
  const server: RunningServer = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { economy: { handUnlocksShared: shared } } as never });
  t.after(() => server.close());
  const mk = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('WorldCellState');
    return { c, playerId };
  };
  const a = await mk('Prober'), b = await mk('Looker');
  return { dataDir, server, a: a.c, aId: a.playerId, b: b.c };
}
const trapsOf = async (c: TestClient) => {
  c.inbox.events.length = 0;
  c.sendEvent('ResyncRequest', { cellKey: '0,0' });
  return ((await c.waitEvent('WorldCellState')).value as { traps?: Record<string, boolean> }).traps;
};

// OT3-1063 (finding 021): as a hand unlock is the character's own (OT3-381, decision OT3-420), so is a
// disarmed or sprung trap: A's probe takes the trap off the chest for A, not for B or anyone after.
test('a trap one character disarmed or sprung is gone for them only: kept, replayed to them, relayed to nobody (finding 021)', async (t) => {
  const { dataDir, server, a, b } = await boot(t, false);
  const charA = server.roster.inWorld().find((p) => p.name === 'Prober')!.charId;
  a.sendEvent('ObjectTrap', { ref: CHEST, cellKey: '0,0' });
  a.sendEvent('ObjectTrap', { ref: CHEST, cellKey: '0,0' }); // the poll and a repeat: one entry
  a.sendEvent('ChatSend', { text: 'trap-fence' });
  await b.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'trap-fence');
  assert.equal(b.inbox.events.filter((e) => e.name === 'ObjectTrap').length, 0, 'A\'s disarm reached B\'s engine');
  assert.equal(await trapsOf(b), undefined, 'the trap is gone for B too');
  assert.deepEqual(await trapsOf(a), { 'c:4242:0': true }, 'not replayed to the one who disarmed it');
  await server.flush();
  const doc = await new CellStore(dataDir).get('0,0');
  assert.equal(doc.traps, undefined, 'shared on disk');
  assert.deepEqual(doc.disarmed, { 'c:4242:0': [charA] });
});

test('[economy] handUnlocksShared keeps the old rule: a removal is shared, persisted, relayed once and replayed (OT3-366)', async (t) => {
  const { dataDir, server, a, aId, b } = await boot(t, true);
  a.sendEvent('ObjectTrap', { ref: CHEST, cellKey: '0,0' });
  assert.deepEqual((await b.waitEvent('ObjectTrap')).value, { ref: CHEST, cellKey: '0,0', byId: aId });
  b.sendEvent('ObjectTrap', { ref: CHEST, cellKey: '0,0' }); // the same removal from a second client
  a.sendEvent('ChatSend', { text: 'trap-fence' });
  await b.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'trap-fence');
  assert.equal(a.inbox.events.filter((e) => e.name === 'ObjectTrap').length, 1, 'a repeated removal was relayed again');
  assert.deepEqual(await trapsOf(b), { 'c:4242:0': true });
  await server.flush();
  assert.deepEqual((await new CellStore(dataDir).get('0,0')).traps, { 'c:4242:0': true }, 'the removal is not on disk');
});

test('a cell without a removed trap sends no traps section (OT3-366)', () => {
  const body = cellStateBody('0,0', emptyCellDoc(), [], false);
  assert.equal('traps' in body, false);
  const doc = emptyCellDoc();
  doc.traps = { 'c:1:0': true };
  assert.deepEqual(cellStateBody('0,0', doc, [], false)['traps'], { 'c:1:0': true });
});

test("cellStateBody replays a character's own disarms with the shared removals, and prune forgets them (finding 021)", () => {
  const doc = emptyCellDoc();
  doc.traps = { 'c:1:0': true };
  doc.disarmed = { 'c:2:0': ['x'], 'c:3:0': ['y'] };
  assert.deepEqual(cellStateBody('0,0', doc, [], false, 'x')['traps'], { 'c:1:0': true, 'c:2:0': true });
  assert.deepEqual(cellStateBody('0,0', doc, [], false)['traps'], { 'c:1:0': true }, 'nobody\'s view: the shared removals');
  assert.equal(viewerFree(doc, 'x', undefined, undefined, undefined), false, 'a disarm is the viewer\'s own state');
  assert.equal(pruneCharacters(doc, (id) => id === 'y'), 1);
  assert.deepEqual(doc.disarmed, { 'c:2:0': ['x'] });
});
