// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-381 (decision OT3-420): a lock opened by hand (lockpick, key) stays open for that
// character only. The shared row and every other client are left alone; a script's unlock
// (no `hand`) stays shared as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { docLockFor } from '../src/core/worldstate';
import { emptyCellDoc, pruneCharacters } from '../src/persist/cellstore';

const ref = (index: number) => ({ __refnum: { index, contentFile: 0 } });
const open = (v: unknown) => v !== undefined && Object.keys(v as object).length === 0; // an empty Lua table decodes as []
const locksOf = async (c: TestClient) => {
  c.inbox.events.length = 0;
  c.sendEvent('ResyncRequest', { cellKey: '0,0' });
  return ((await c.waitEvent('WorldCellState')).value as { locks: Record<string, unknown> }).locks;
};

async function boot(t: test.TestContext, shared = false) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { economy: { handUnlocksShared: shared } } });
  t.after(() => server.close());
  const mk = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('WorldCellState');
    return c;
  };
  return { server, a: await mk('Picker'), b: await mk('Latecomer') };
}

test('a hand unlock opens the lock for the one who picked it, in every session, and nobody else', async (t) => {
  const { server, a, b } = await boot(t);
  a.sendEvent('ObjectLock', { ref: ref(301), cellKey: '0,0', hand: true });
  // A script's (or an old client's) unlock has no `hand`: shared, relayed, the fence for the above.
  a.sendEvent('ObjectLock', { ref: ref(302), cellKey: '0,0' });
  await b.waitEvent('ObjectLock', (v) => (v as { ref?: { __refnum?: { index: number } } }).ref?.__refnum?.index === 302);
  assert.equal(b.inbox.events.filter((e) => e.name === 'ObjectLock' && (e.value as { ref?: { __refnum?: { index: number } } }).ref?.__refnum?.index === 301).length, 0, 'not relayed');
  const bLocks = await locksOf(b);
  assert.equal(bLocks['c:301:0'], undefined, 'still locked (the content default) for the latecomer');
  assert.ok(open(bLocks['c:302:0']), 'the scripted unlock is shared');
  assert.ok(open((await locksOf(a))['c:301:0']), 'open for the picker on every entry');
  // The picker comes back in a new session.
  a.close();
  const a2 = await TestClient.connect(server.port);
  t.after(() => a2.close());
  await a2.joinExisting('Picker');
  await a2.waitEvent('PlayerList');
  a2.sendCellChange('0,0', 0, 0, 0);
  const st = (await a2.waitEvent('WorldCellState')).value as { locks: Record<string, unknown> };
  assert.ok(open(st.locks['c:301:0']), 'and after a relog');
});

test('a relock of the shared row forgets the hand unlocks; handUnlocksShared keeps the old rule', async (t) => {
  const doc = emptyCellDoc();
  doc.unlocked = { 'c:1:0': ['x', 'y'], 'c:2:0': ['y'] };
  doc.locks['c:1:0'] = 50;
  assert.equal(docLockFor(doc, 'c:1:0', 'x'), null);
  assert.equal(docLockFor(doc, 'c:1:0', 'z'), 50);
  assert.equal(pruneCharacters(doc, (id) => id === 'y'), 2, 'an erased character takes its unlocks with it');
  assert.deepEqual(doc.unlocked, { 'c:1:0': ['x'] });

  const { b, a } = await boot(t, true);
  a.sendEvent('ObjectLock', { ref: ref(303), cellKey: '0,0', hand: true });
  await b.waitEvent('ObjectLock', (v) => (v as { ref?: { __refnum?: { index: number } } }).ref?.__refnum?.index === 303);
  assert.ok(open((await locksOf(b))['c:303:0']), 'shared when the operator asks for it');
});
