// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-381 (decision OT3-420): a lock opened by hand (lockpick, key) stays open for that
// character only. The shared row and every other client are left alone. OT3-576 (OT3-535
// decision 2): a human's unlock WITHOUT `hand` (its poll's report of a script Unlock, or a
// modified client) is never shared either: it is the sender's own. Only the peer's unlock (it
// runs the world's scripts) and an owner's unlock of its own drop change the shared row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { docLockFor } from '../src/core/worldstate';
import { emptyCellDoc, pruneCharacters } from '../src/persist/cellstore';
import { metrics } from '../src/metrics';

const PEER_PASS = 'peer-pass-handunlock';

const ref = (index: number) => ({ __refnum: { index, contentFile: 0 } });
const open = (v: unknown) => v !== undefined && Object.keys(v as object).length === 0; // an empty Lua table decodes as []
const locksOf = async (c: TestClient) => {
  c.inbox.events.length = 0;
  c.sendEvent('ResyncRequest', { cellKey: '0,0' });
  return ((await c.waitEvent('WorldCellState')).value as { locks: Record<string, unknown> }).locks;
};

async function boot(t: test.TestContext, shared = false) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, economy: { handUnlocksShared: shared } } as never });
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
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('WorldCellState');
  a.sendEvent('ObjectLock', { ref: ref(301), cellKey: '0,0', hand: true });
  // The peer's unlock (a world script) is shared and relayed: the fence for the above.
  peer.sendEvent('ObjectLock', { ref: ref(302), cellKey: '0,0' });
  await b.waitEvent('ObjectLock', (v) => (v as { ref?: { __refnum?: { index: number } } }).ref?.__refnum?.index === 302);
  assert.equal(b.inbox.events.filter((e) => e.name === 'ObjectLock' && (e.value as { ref?: { __refnum?: { index: number } } }).ref?.__refnum?.index === 301).length, 0, 'not relayed');
  const bLocks = await locksOf(b);
  assert.equal(bLocks['c:301:0'], undefined, 'still locked (the content default) for the latecomer');
  assert.ok(open(bLocks['c:302:0']), 'the peer\'s scripted unlock is shared');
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

test('OT3-576: a human unlock without `hand` is the sender\'s own, never the shared lock (even with handUnlocksShared)', async (t) => {
  for (const shared of [false, true]) {
    const { a, b } = await boot(t, shared);
    const before = metrics.unflaggedUnlocks.get({ result: 'own' }) ?? 0;
    a.sendEvent('ObjectLock', { ref: ref(310), cellKey: '0,0' }); // no hand: a poll report, or a modified client
    // Fence: a chat line from A is handled after the unlock.
    a.sendEvent('ChatSend', { text: 'fence-310' });
    await b.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'fence-310');
    assert.ok(open((await locksOf(a))['c:310:0']), `open for the sender, as its engine shows (shared=${shared})`);
    assert.equal(b.inbox.events.filter((e) => e.name === 'ObjectLock').length, 0, `not relayed (shared=${shared})`);
    assert.equal((await locksOf(b))['c:310:0'], undefined, `still locked for everyone else (shared=${shared})`);
    assert.equal((metrics.unflaggedUnlocks.get({ result: 'own' }) ?? 0) - before, 1, 'counted');
  }
});

test('OT3-1618 (finding 149): a Lock spell never relocks a friend\'s own unlock; it ends only the caster\'s own', async (t) => {
  const { a, b } = await boot(t);
  const fence = async (tag: string) => {
    a.sendEvent('ChatSend', { text: tag });
    await b.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === tag);
  };
  b.sendEvent('ObjectLock', { ref: ref(320), cellKey: '0,0', hand: true }); // B picks the chest
  b.sendEvent('ChatSend', { text: 'fence-320b' });
  await a.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'fence-320b');
  a.sendEvent('ObjectLock', { ref: ref(320), cellKey: '0,0', hand: true }); // so does A
  await fence('fence-320a');
  assert.ok(open((await locksOf(a))['c:320:0']), 'open for A after the pick');
  b.inbox.events.length = 0;
  a.sendEvent('ObjectLock', { ref: ref(320), cellKey: '0,0', lockLevel: 50 }); // A casts Lock on it
  await fence('fence-320c');
  assert.equal(b.inbox.events.filter((e) => e.name === 'ObjectLock').length, 0, 'B is not sent A\'s lock');
  assert.ok(open((await locksOf(b))['c:320:0']), 'still open for B, who opened it');
  assert.equal((await locksOf(a))['c:320:0'], undefined, 'locked again for the caster, as their engine shows (content default)');
});
