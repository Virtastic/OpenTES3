// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1738 (OT3-1063 finding 290): a quest body's gold is every character's. Processus Vitellius's
// journal (MV_DeadTaxman 10) tells each friend he carried 200 gold. The finding read "gold is never
// a quest item" as "his purse is first-come", but no quest-item rule is needed: OT3-82
// (containerView) loots every corpse from the character's own copy, so each friend finds the 200
// (and the tax record) on their own look at the body. Only a merchant's row (a purse) and the
// peer's are shared. This pins that, for his body and for any other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const BODY = { __refnum: { index: 77, contentFile: 0 } };
const SHOP = { __refnum: { index: 78, contentFile: 0 } };

async function world(t: test.TestContext) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    return c;
  };
  const a = await join('Alice');
  const b = await join('Bob');
  // Processus's body as the holder seeds it, and a merchant's row (a purse: one shop for everyone).
  peer.sendEvent('ContainerOpen', { ref: BODY, cellKey: '0,0', contents: [{ id: 'gold_001', n: 200 }, { id: 'bk_seydaneentaxrecord', n: 1 }] });
  peer.sendEvent('ContainerOpen', { ref: SHOP, cellKey: '0,0', gold: 100, contents: [{ id: 'iron_dagger', n: 1 }] });
  await new Promise((r) => setTimeout(r, 200));
  return { a, b };
}

let opSeq = 500;
async function take(c: TestClient, ref: typeof BODY, itemId: string, n: number): Promise<{ ok: boolean; reason?: string }> {
  const opId = ++opSeq;
  c.sendEvent('ContainerOpRequest', { ref, cellKey: '0,0', opId, op: 'take', itemId, n });
  return (await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
}

test('two characters at Processus\'s body: each takes his 200 gold and the tax record, once', async (t) => {
  const { a, b } = await world(t);
  const ra = await take(a, BODY, 'gold_001', 200);
  assert.equal(ra.ok, true, 'Alice takes the 200: ' + ra.reason);
  assert.equal((await take(a, BODY, 'bk_seydaneentaxrecord', 1)).ok, true);
  const rb = await take(b, BODY, 'gold_001', 200);
  assert.equal(rb.ok, true, 'Bob finds the journal\'s 200 on his own copy of the body: ' + rb.reason);
  assert.equal((await take(b, BODY, 'bk_seydaneentaxrecord', 1)).ok, true);
  const again = await take(a, BODY, 'gold_001', 200);
  assert.equal(again.ok, false, 'Alice\'s own copy is empty: no second 200');
  // The contrast: a merchant's row is one shop, first-come.
  assert.equal((await take(a, SHOP, 'iron_dagger', 1)).ok, true);
  assert.equal((await take(b, SHOP, 'iron_dagger', 1)).ok, false, 'a merchant\'s stock stays shared');
});
