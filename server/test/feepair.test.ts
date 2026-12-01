// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-668: a service fee (a travel fare, training, a spell, a repair) raises an NPC's purse with
// no BarterDone behind it, and every travel NPC in Morrowind.esm starts with 0 barter gold, so
// every honest trip was noted as merchant_gold_delta. A fee is now excused when the server sees
// the payer's own pack fall by as much within FEE_PAIR_MS, in either order, and noted otherwise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FEE_PAIR_MS, packGoldFell, purseRose, unpaidFee } from '../src/core/feepair';
import type { Player } from '../src/core/players';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import type { JsLike } from '../src/proto/lser';

const AT = { cellKey: '-2,-9', goldDelta: 15, goldOrigin: 0 };
const fresh = () => ({ accountKey: 'a', name: 'A' }) as Player;

test('a fee and the pack\'s fall pair in either order; an unpaid fee is due once its window passes', () => {
  // The op first, then the declaration showing the payment.
  let p = fresh();
  purseRose(p, 0, 15, AT, 1000);
  assert.equal(unpaidFee(p, 1000 + FEE_PAIR_MS), undefined, 'inside the window nothing is due');
  packGoldFell(p, 15, 2000);
  assert.equal(p.feeOwed, undefined, 'paid');
  assert.equal(unpaidFee(p, 1000 + FEE_PAIR_MS + 1), undefined);
  // The declaration first, then the op.
  p = fresh();
  packGoldFell(p, 15, 1000);
  purseRose(p, 0, 15, AT, 2000);
  assert.deepEqual([p.feeOwed, p.goldCredit], [undefined, undefined], 'the fall pays the fee; nothing left over');
  // A fall too old is no payment.
  p = fresh();
  packGoldFell(p, 15, 1000);
  purseRose(p, 0, 15, AT, 1000 + FEE_PAIR_MS + 1);
  assert.equal(p.feeOwed?.fee, 15);
  // Unpaid: due once, with what it was.
  p = fresh();
  purseRose(p, 0, 15, AT, 1000);
  packGoldFell(p, 5, 1500);
  const due = unpaidFee(p, 1000 + FEE_PAIR_MS + 1);
  assert.deepEqual([due?.fee, due?.cellKey, due?.goldDelta], [10, '-2,-9', 15], 'the unpaid part');
  assert.equal(unpaidFee(p, 1000 + FEE_PAIR_MS + 2), undefined, 'noted once');
});

test('a purchase\'s own fall cannot excuse a later fee; a purchase is never due', () => {
  // The purchase's purse op lands first (BarterDone explains it), then its fall, then a fee.
  let p = fresh();
  purseRose(p, 100, 0, AT, 1000);
  packGoldFell(p, 100, 1200);
  assert.deepEqual([p.feeOwed, p.goldCredit], [undefined, undefined], 'the fall paid the purchase');
  purseRose(p, 0, 15, AT, 1300);
  assert.equal(p.feeOwed?.fee, 15, 'the fee is still owed');
  // The fall first, then the purchase and the fee.
  p = fresh();
  packGoldFell(p, 100, 1000);
  purseRose(p, 100, 0, AT, 1100);
  purseRose(p, 0, 15, AT, 1200);
  assert.equal(p.feeOwed?.fee, 15, 'the purchase used the fall up');
  // A purchase whose fall never shows is not a fee: not due.
  p = fresh();
  purseRose(p, 100, 0, AT, 1000);
  assert.equal(unpaidFee(p, 1000 + FEE_PAIR_MS + 1), undefined);
  assert.equal(p.feeOwed, undefined);
});

// Over the wire, under the shipped rules: an honest fare to a 0-gold travel NPC is no anomaly in
// either order; a fare the pack never paid is noted when its window has passed; a fare bigger
// than any gold the server has seen in the pack is noted at once.
test('OT3-668: an honest fare to a 0-gold travel NPC is not an anomaly; an unpaid one is', async (t) => {
  const TOKEN = 'dash-token';
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { admin: { dashboardToken: TOKEN } } });
  t.after(() => server.close());
  const REF: JsLike = { __refnum: { index: 97, contentFile: 0 } };
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Alice');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  const me = server.roster.findByName('Alice')!;
  const anomalies = async () => {
    const overview = await (await fetch(`http://127.0.0.1:${server.port}/admin/api/overview`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    })).json() as { players: { account: string; anomalies: Record<string, number> }[] };
    return overview.players.find((p) => p.account === 'alice')?.anomalies ?? {};
  };
  // A chat line rides the same socket: once it is back, the declaration before it was handled.
  let fenceNo = 0;
  const pack = async (gold: number) => {
    a.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: gold }] });
    const text = `fence-${++fenceNo}`;
    a.sendEvent('ChatSend', { text });
    await a.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
    assert.equal((server.playerStore.getCached(me.charId)?.inventory ?? []).find((i) => i.id === 'gold_001')?.n, gold, `the pack shows ${gold}`);
  };
  let opId = 0;
  const fare = async (n: number) => {
    const id = ++opId;
    a.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId: id, op: 'gold', goldDelta: n });
    return ((await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === id)).value as { ok: boolean }).ok;
  };
  await pack(200);
  a.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', contents: [], gold: 0 }); // retail: 0
  await a.waitEvent('ContainerState');
  await talk(a, REF);
  // The op before the declaration (the window closes, the 2 s beat follows).
  assert.equal(await fare(15), true);
  assert.equal(me.feeOwed?.fee, 15, 'owed until the pack shows it');
  await pack(185);
  assert.equal(me.feeOwed, undefined, 'paid');
  // The declaration before the op.
  await pack(170);
  assert.equal(await fare(15), true);
  assert.equal(me.feeOwed, undefined, 'paid already');
  assert.deepEqual(await anomalies(), {}, 'two honest fares from a 0-gold NPC are not anomalies');

  // A fare the pack never pays: owed, then noted when its window has passed (at the next
  // declaration, or the 5 s sweep for a client that declares nothing more).
  assert.equal(await fare(15), true, 'the op still lands: the anomaly is a note');
  assert.deepEqual(await anomalies(), {}, 'not yet: the declaration may still come');
  const owed = (me as Player).feeOwed; // narrowed to undefined by the asserts above; the op since set it
  assert.equal(owed?.fee, 15, 'owed');
  owed!.at -= FEE_PAIR_MS + 1;
  await pack(170); // an unchanged pack: no payment
  assert.equal((await anomalies()).merchant_gold_delta, 1, 'a fare the pack never paid is noted');
  // More than the pack ever held: noted at once.
  assert.equal(await fare(5000), true);
  assert.equal((await anomalies()).merchant_gold_delta, 2, 'a 170-gold pack cannot have paid 5,000');
});

async function talk(c: TestClient, ref: JsLike, cellKey = '0,0'): Promise<void> {
  c.sendEvent('DialogueLock', { ref, cellKey, want: true });
  await c.waitEvent('DialogueLockResult');
}
