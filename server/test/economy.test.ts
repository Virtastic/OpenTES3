// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Phase 3/4 content rules: quest items never deplete from a container (so a second
// player can still complete the same quest), and in a resetting public world a unique
// NPC's corpse is stripped (an infinite-respawn world must not mint artifacts).

import test from 'node:test';
const PEER_PASS = 'peer-secret-1'; // the peer's credential; players cannot hold cells
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ContentTable } from '../src/core/content-table';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import type { JsLike } from '../src/proto/lser';

// THE HONEST BARTER FLOW (economy fix 1): the purse op comes from a player in conversation
// with the merchant, and a fall of the purse follows that player's own BarterDone.
async function talk(c: TestClient, ref: JsLike, cellKey = '0,0'): Promise<void> {
  c.sendEvent('DialogueLock', { ref, cellKey, want: true });
  await c.waitEvent('DialogueLockResult');
}
function sold(c: TestClient, ref: JsLike, gold: number, cellKey = '0,0'): void {
  c.sendEvent('BarterDone', { ref, cellKey, got: [], gave: [{ id: 'iron_dagger', n: 1 }], gold });
}

test('content table: defaults classify, a file overrides, a missing file is permissive', async () => {
  const defaults = ContentTable.defaults();
  assert.ok(defaults.isQuestItem('Dwemer Puzzle Box'), 'case-insensitive vanilla default');
  assert.ok(defaults.isUniqueActor('vivec_god'));
  assert.ok(defaults.isNotableItem('Sunder'));
  // OT3-445: the defaults name records, not display names (Goldbrand's record is katana_goldbrand_unique).
  assert.ok(defaults.isNotableItem('katana_goldbrand_unique') && defaults.isNotableItem('mace of molag bal_unique'));
  assert.ok(defaults.rewardArtifacts.has('katana_goldbrand_unique') && defaults.rewardArtifacts.has('bm_ring_hircine'));
  assert.ok(!defaults.isQuestItem('iron_dagger'));

  const dir = tmpDataDir();
  writeFileSync(join(dir, 'content-table.json'), JSON.stringify({ questItems: ['my_mod_macguffin'] }));
  const loaded = await ContentTable.load(dir);
  assert.ok(loaded.isQuestItem('my_mod_macguffin'), 'a declared list is used');
  assert.ok(!loaded.isQuestItem('Dwemer Puzzle Box'), 'and REPLACES the default for that list');
  assert.ok(loaded.isUniqueActor('vivec_god'), 'undeclared lists keep their defaults');

  // A malformed file must not take the world down — rules degrade permissive.
  const bad = tmpDataDir();
  writeFileSync(join(bad, 'content-table.json'), '{not json');
  const fallback = await ContentTable.load(bad);
  assert.ok(fallback.isQuestItem('Dwemer Puzzle Box'));
});

test('quest items never deplete: two players can each take the Puzzle Box', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());

  const a = await TestClient.connect(server.port);
  await a.joinAsNew('Alice');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  const b = await TestClient.connect(server.port);
  await b.joinAsNew('Bob');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);

  // Establish canonical container state holding one quest item and one ordinary item.
  a.sendEvent('ContainerOpen', {
    ref: { __refnum: { index: 77, contentFile: 0 } },
    cellKey: '0,0',
    contents: [{ id: 'dwemer puzzle box', n: 1 }, { id: 'iron_dagger', n: 1 }],
  });
  await new Promise((r) => setTimeout(r, 200));

  // Alice takes the quest item: accepted, and NO ContainerUpdate is relayed (nothing
  // changed for anyone else — that is the whole point).
  a.sendEvent('ContainerOpRequest', {
    ref: { __refnum: { index: 77, contentFile: 0 } }, cellKey: '0,0',
    opId: 1, op: 'take', itemId: 'dwemer puzzle box', n: 1,
  });
  const r1 = await a.waitEvent('ContainerOpResult');
  assert.equal((r1.value as { ok: boolean }).ok, true, 'the taker gets their copy');

  // Bob takes the SAME quest item afterwards: still there.
  b.sendEvent('ContainerOpRequest', {
    ref: { __refnum: { index: 77, contentFile: 0 } }, cellKey: '0,0',
    opId: 2, op: 'take', itemId: 'dwemer puzzle box', n: 1,
  });
  const r2 = await b.waitEvent('ContainerOpResult');
  assert.equal((r2.value as { ok: boolean }).ok, true,
    'a quest item must still be there for the next eligible player (the TES3MP break)');

  // OT3-278: but not again for the same character -- their own copy lost it.
  a.sendEvent('ContainerOpRequest', {
    ref: { __refnum: { index: 77, contentFile: 0 } }, cellKey: '0,0',
    opId: 5, op: 'take', itemId: 'dwemer puzzle box', n: 1,
  });
  const r5 = await a.waitEvent('ContainerOpResult');
  assert.equal((r5.value as { ok: boolean }).ok, false, 'the same character took the quest item twice');

  // An ORDINARY item still depletes -- for its taker (OT3-82: each character loots its own
  // copy): the rule is narrow, not "containers are infinite".
  a.sendEvent('ContainerOpRequest', {
    ref: { __refnum: { index: 77, contentFile: 0 } }, cellKey: '0,0',
    opId: 3, op: 'take', itemId: 'iron_dagger', n: 1,
  });
  assert.equal(((await a.waitEvent('ContainerOpResult')).value as { ok: boolean }).ok, true);
  a.sendEvent('ContainerOpRequest', {
    ref: { __refnum: { index: 77, contentFile: 0 } }, cellKey: '0,0',
    opId: 4, op: 'take', itemId: 'iron_dagger', n: 1,
  });
  const r4 = await a.waitEvent('ContainerOpResult');
  assert.equal((r4.value as { ok: boolean; reason?: string }).ok, false, 'ordinary loot is still finite');
  // OT3-278 (quest-solvability R19): an item a quest checks but no table names -- a unique book in
  // one chest -- is still there once for the next character: the chest is per character.
  b.sendEvent('ContainerOpRequest', {
    ref: { __refnum: { index: 77, contentFile: 0 } }, cellKey: '0,0',
    opId: 6, op: 'take', itemId: 'iron_dagger', n: 1,
  });
  assert.equal(((await b.waitEvent('ContainerOpResult')).value as { ok: boolean }).ok, true, "Alice's take emptied Bob's chest");
  a.close();
  b.close();
});

test('public no-drop: a unique NPC corpse is stripped for the whole cell', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false,
    dataDir, port: 0, host: '127.0.0.1',

    configOverride: { economy: { noDrop: true }, server: { password: PEER_PASS } },
  });
  t.after(() => server.close());

  // Actor events are holder-only and epoch-guarded, and only the sim peer can hold — so the
  // sender of those events is the peer, not a player.
  const a = await TestClient.simPeer(server.port, PEER_PASS, 'Alice');
  a.sendCellChange('0,0', 0, 0, 0);
  const grant = await a.waitEvent('ActorAuthorityGrant');
  const epoch = (grant.value as { epoch: number }).epoch;
  const b = await TestClient.connect(server.port);
  await b.joinAsNew('Bob');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);

  // A unique dies: everyone in the cell is told to strip the corpse.
  a.sendEvent('ActorDeath', {
    ref: { __refnum: { index: 5, contentFile: 0 } }, cellKey: '0,0', epoch,
    deathNo: 1, killedRecordId: 'vivec_god',
  });
  const strip = await b.waitEvent('ActorStripLoot');
  assert.equal((strip.value as { reason: string }).reason, 'unique');
  // ...and the server's copy of the corpse is empty too. The holder snapshots a fresh corpse
  // (ContainerOpen) before its own strip has landed; that full inventory used to become the
  // canonical contents, and the next looter's ContainerState put the uniques back.
  a.sendEvent('ContainerOpen', { ref: { __refnum: { index: 5, contentFile: 0 } }, cellKey: '0,0',
    contents: [{ id: 'vivec_artifact', n: 1 }] });
  b.sendEvent('ContainerOpen', { ref: { __refnum: { index: 5, contentFile: 0 } }, cellKey: '0,0' });
  const state = await b.waitEvent('ContainerState');
  assert.deepEqual((state.value as { items: unknown[] }).items, [], 'the stripped corpse came back full');

  // OT3-278: but a quest item stays on the body -- in the strip every engine runs, and in the
  // canonical corpse the holder's seed makes.
  assert.ok(((strip.value as { keep?: string[] }).keep ?? []).includes('dwemer puzzle box'), 'the strip does not name the quest items to keep');
  a.sendEvent('ActorDeath', { ref: { __refnum: { index: 7, contentFile: 0 } }, cellKey: '0,0', epoch, deathNo: 1, killedRecordId: 'vivec_god' });
  await b.waitEvent('ActorStripLoot');
  a.sendEvent('ContainerOpen', { ref: { __refnum: { index: 7, contentFile: 0 } }, cellKey: '0,0',
    contents: [{ id: 'vivec_artifact', n: 1 }, { id: 'dwemer puzzle box', n: 1 }] });
  await a.waitEvent('ContainerState');
  b.sendEvent('ContainerOpen', { ref: { __refnum: { index: 7, contentFile: 0 } }, cellKey: '0,0' });
  const kept = await b.waitEvent('ContainerState');
  assert.deepEqual((kept.value as { items: unknown[] }).items, [{ id: 'dwemer puzzle box', n: 1 }], 'the no-drop strip took the quest item');

  // An ordinary creature is untouched — the rule targets farmable uniques only.
  a.sendEvent('ActorDeath', {
    ref: { __refnum: { index: 6, contentFile: 0 } }, cellKey: '0,0', epoch,
    deathNo: 1, killedRecordId: 'rat',
  });
  await b.waitEvent('WorldKillCount', (v) => (v as { refId: string }).refId === 'rat');
  assert.equal(b.inbox.events.filter((e) => e.name === 'ActorStripLoot').length, 0,
    'ordinary creatures still drop their loot');
  a.close();
  b.close();
});

test("a merchant's purse is canonical and shared, and deltas from two traders both land", async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { economy: { merchantPurse: 'shared' } } });
  t.after(() => server.close());

  const a = await TestClient.connect(server.port);
  await a.joinAsNew('Alice');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  const b = await TestClient.connect(server.port);
  await b.joinAsNew('Bob');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);

  // Alice opens the trader first, so her reading of the purse becomes canonical.
  a.sendEvent('ContainerOpen', {
    ref: { __refnum: { index: 91, contentFile: 0 } },
    cellKey: '0,0',
    contents: [{ id: 'iron_dagger', n: 1 }],
    gold: 500,
  });
  await new Promise((r) => setTimeout(r, 200));

  // Bob opens the SAME trader. Before this change he was told nothing about the purse and
  // his client kept its own full 500 -- the half of merchant duplication c58f5ad left open.
  b.sendEvent('ContainerOpen', {
    ref: { __refnum: { index: 91, contentFile: 0 } },
    cellKey: '0,0',
    contents: [{ id: 'iron_dagger', n: 1 }],
    gold: 500,
  });
  const bState = await b.waitEvent('ContainerState');
  assert.equal((bState.value as { gold?: number }).gold, 500,
    'the second opener is told the canonical purse rather than trusting his own');

  // Alice sells 200 worth: the purse drops for EVERYONE, not just her.
  const M91 = { __refnum: { index: 91, contentFile: 0 } };
  await talk(a, M91); await talk(b, M91);
  sold(a, M91, 200);
  a.sendEvent('ContainerOpRequest', {
    ref: { __refnum: { index: 91, contentFile: 0 } }, cellKey: '0,0',
    opId: 1, op: 'gold', goldDelta: -200,
  });
  assert.equal(((await a.waitEvent('ContainerOpResult')).value as { ok: boolean }).ok, true);

  // Bob sells 200 too. A client sending an ABSOLUTE would send 300 here from its stale
  // view and erase Alice's trade; a delta composes, so the purse lands on 100.
  sold(b, M91, 200);
  b.sendEvent('ContainerOpRequest', {
    ref: { __refnum: { index: 91, contentFile: 0 } }, cellKey: '0,0',
    opId: 2, op: 'gold', goldDelta: -200,
  });
  assert.equal(((await b.waitEvent('ContainerOpResult')).value as { ok: boolean }).ok, true);

  // NEGATIVE CONTROL, sent BEFORE the only fresh observer opens: griefing is bounded, so a
  // client cannot move more gold in one op than any vendor in the game holds. It is a
  // POSITIVE delta on purpose -- a negative one would floor to 0 and read the same whether
  // the cap held or not, which is no control at all. An invalid body is logged and dropped,
  // never replied to, so there is nothing to await; the canonical purse is the observable.
  b.sendEvent('ContainerOpRequest', {
    ref: { __refnum: { index: 91, contentFile: 0 } }, cellKey: '0,0',
    opId: 3, op: 'gold', goldDelta: 100000000,
  });
  await new Promise((r) => setTimeout(r, 300));

  // A third opener, who has never seen this container, is the honest observer: an existing
  // client would replay its own buffered ContainerState from its first open. Her single
  // reading proves both properties at once -- both deltas composed, and the over-cap one
  // was refused. 500 would mean nothing applied; 300 would mean one trade erased the other;
  // anything enormous would mean the cap does not hold.
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Cassia');
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  c.sendEvent('ContainerOpen', {
    ref: { __refnum: { index: 91, contentFile: 0 } },
    cellKey: '0,0', contents: [{ id: 'iron_dagger', n: 1 }], gold: 500,
  });
  const cState = await c.waitEvent('ContainerState');
  assert.equal((cState.value as { gold?: number }).gold, 100,
    'both deltas landed (500 - 200 - 200) and the over-cap delta moved nothing');

  // And the purse floors at zero rather than going negative.
  await talk(c, M91); sold(c, M91, 9999);
  c.sendEvent('ContainerOpRequest', {
    ref: { __refnum: { index: 91, contentFile: 0 } }, cellKey: '0,0',
    opId: 4, op: 'gold', goldDelta: -9999,
  });
  assert.equal(((await c.waitEvent('ContainerOpResult')).value as { ok: boolean }).ok, true);

  a.close(); b.close(); c.close();
});

test("a merchant restocks on the 24-hour rule, including across a month boundary", async (t) => {
  // The restock is fBarterGoldResetDelay: the purse comes back every 24 GAME hours. To
  // compare two readings the server collapses the calendar to a single hour count -- and
  // that collapse assumed twelve 28-day months while the clock that produces the readings
  // rolls the real Morrowind lengths (31/28/31/30/...). Crossing out of a 31-day month
  // therefore made the count go BACKWARDS by up to three days, and a merchant whose restock
  // fell due around the boundary stayed drained until the calendar caught up.
  //
  // Frozen scale: the only thing that may move the clock here is the explicit advance.
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16 }, economy: { merchantPurse: 'shared' } },
  });
  t.after(() => server.close());
  const REF = { __refnum: { index: 92, contentFile: 0 } };

  // Sun's Height has 31 days. Park the clock on the last one, so one more day crosses over.
  server.api.world.advanceTime(351);
  const before = server.api.world.time();
  assert.deepEqual({ day: before.day, month: before.month }, { day: 31, month: 7 },
    'the fixture depends on landing on the last day of a 31-day month');

  const a = await TestClient.connect(server.port);
  await a.joinAsNew('Trader');
  await a.waitEvent('PlayerList');
  // Integration (OT3-278): the yam sold below must be in the server's copy of the pack. With
  // the durability journal a take now lands in that copy at once, so the copy exists and an
  // unheld put into merchant stock is refused (refuseUnownedPuts), as it should be.
  a.sendEvent('PlayerInventory', { items: [{ id: 'ash_yam', n: 1 }] });
  a.sendCellChange('0,0', 0, 0, 0);
  a.sendEvent('ContainerOpen', {
    ref: REF, cellKey: '0,0', contents: [{ id: 'iron_dagger', n: 1 }], gold: 500,
  });
  assert.equal(((await a.waitEvent('ContainerState')).value as { gold?: number }).gold, 500);

  await talk(a, REF); sold(a, REF, 200);
  a.sendEvent('ContainerOpRequest', {
    ref: REF, cellKey: '0,0', opId: 1, op: 'gold', goldDelta: -200,
  });
  assert.equal(((await a.waitEvent('ContainerOpResult')).value as { ok: boolean }).ok, true);
  // ...and buys the dagger and sells a yam. Stock used to be canonical-forever: the potions
  // and arrows bought on day one were gone from the world for good.
  a.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId: 2, op: 'take', itemId: 'iron_dagger', n: 1 });
  assert.equal(((await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === 2)).value as { ok: boolean }).ok, true);
  a.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId: 3, op: 'put', itemId: 'ash_yam', n: 1 });
  assert.equal(((await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === 3)).value as { ok: boolean }).ok, true);

  server.api.world.advanceTime(24);
  const after = server.api.world.time();
  assert.deepEqual({ day: after.day, month: after.month }, { day: 1, month: 8 },
    'one day past the 31st must be the first of the next month');

  // A fresh observer: an existing client would replay its own buffered ContainerState.
  const b = await TestClient.connect(server.port);
  await b.joinAsNew('Customer');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);
  b.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', contents: [], gold: 500 });
  const state = (await b.waitEvent('ContainerState')).value as { gold?: number; items: { id: string; n: number }[] };
  // Backlog 165 / OT3-126: no `restocking` list was sent at open, so only the purse restocks;
  // stock restocks only for entries the record marks (merchant-restock.test.ts).
  assert.deepEqual(state.items.map((i) => i.id + ':' + i.n).sort(), ['ash_yam:1'],
    'the bought dagger stays bought and the sold yam stays');
  assert.equal(state.gold, 500,
    `exactly 24 game hours passed, so the purse must be back; 300 means the restock was`
    + ' skipped because the two halves of the server disagree about how long a month is');
  a.close();
  b.close();
});

// THE FARE. A travel service moves the player and closes its window in the same breath; the
// strider's purse delta goes out one frame after the cell change, from a cell the player is
// no longer near, and the reach gate dropped it -- every fare paid to a caravaner was lost
// to the world. The purse op alone may name the cell just left.
test("a travel fare lands on the caravaner's purse from the destination cell", async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const REF = { __refnum: { index: 93, contentFile: 0 } };
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Traveller');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  a.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', contents: [], gold: 100 });
  await a.waitEvent('ContainerState');
  await talk(a, REF); // the travel window is a dialogue service; its lock is released as it moves
  a.sendCellChange('40,40', 0, 0, 0); // Balmora is far away
  await a.waitEvent('PlayerCellChange', (v) => (v as { cellKey: string }).cellKey === '40,40');
  a.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId: 7, op: 'gold', goldDelta: 30 });
  const r = (await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === 7, 3000)).value as { ok: boolean };
  assert.equal(r.ok, true, 'the fare from the cell just left is accepted');
  // Anything else from afar is still refused, and says so (finding 1501: the page puts it back).
  a.inbox.events.length = 0;
  a.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId: 8, op: 'take', itemId: 'gold_001', n: 1 });
  const far = (await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === 8, 3000)).value as { ok: boolean };
  assert.equal(far.ok, false, 'a take from afar is still out of reach');
});

// A purse op the trade window cannot produce: a fall beyond what the purse holds, or a rise no
// BarterDone paid for beyond the whole starting purse. The cap stands (it is not refused); it is
// NOTED against the account, so a client zeroing or filling a purse by hand shows on the
// moderation ledger (backlog 166).
test('an unpaid gold delta beyond the merchant\'s starting purse is counted as an anomaly, a real trade is not', async (t) => {
  const TOKEN = 'dash-token';
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { admin: { dashboardToken: TOKEN } } });
  t.after(() => server.close());
  const REF = { __refnum: { index: 94, contentFile: 0 } };
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Alice');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  a.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', contents: [], gold: 500 });
  await a.waitEvent('ContainerState');
  const anomalies = async () => {
    const overview = await (await fetch(`http://127.0.0.1:${server.port}/admin/api/overview`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    })).json() as { players: { account: string; anomalies: Record<string, number> }[] };
    return overview.players.find((p) => p.account === 'alice')?.anomalies ?? {};
  };
  await talk(a, REF); sold(a, REF, 500);
  a.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId: 1, op: 'gold', goldDelta: -500 });
  assert.equal(((await a.waitEvent('ContainerOpResult')).value as { ok: boolean }).ok, true);
  assert.deepEqual(await anomalies(), {}, 'selling the merchant out of his whole purse is a trade, not a flag');
  a.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId: 2, op: 'gold', goldDelta: 5000 });
  assert.equal(((await a.waitEvent('ContainerOpResult')).value as { ok: boolean }).ok, true, 'the cap is unchanged: still applied');
  assert.equal((await anomalies()).merchant_gold_delta, 1, 'a delta ten times the purse is noted against the account');
});

// OT3-379: the anomaly fired on |delta| > the STARTING purse, so an honest purchase from a
// merchant who starts at 0 (Seyda Neen's outdoor NPCs) was flagged: the player pays, the
// purse RISES. A purchase -- the rise matched by the player's own BarterDone paying as much --
// is never an anomaly; a sale beyond what the purse holds (start + what players paid in) is.
test('OT3-379: a purchase from a merchant who starts at 0 gold is not an anomaly; a sale beyond his purse is', async (t) => {
  const TOKEN = 'dash-token';
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { admin: { dashboardToken: TOKEN } } });
  t.after(() => server.close());
  const REF = { __refnum: { index: 95, contentFile: 0 } };
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Alice');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  a.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', contents: [], gold: 0 });
  assert.equal(((await a.waitEvent('ContainerState')).value as { gold?: number }).gold, 0);
  const anomalies = async () => {
    const overview = await (await fetch(`http://127.0.0.1:${server.port}/admin/api/overview`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    })).json() as { players: { account: string; anomalies: Record<string, number> }[] };
    return overview.players.find((p) => p.account === 'alice')?.anomalies ?? {};
  };
  const op = async (opId: number, goldDelta: number): Promise<boolean> => {
    a.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId, op: 'gold', goldDelta });
    return ((await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean }).ok;
  };
  await talk(a, REF);
  // Buys 1,000 arrows for 1,000 gold: the pack paid (BarterDone gold -1000), the purse rose.
  a.sendEvent('BarterDone', { ref: REF, cellKey: '0,0', got: [{ id: 'iron arrow', n: 1000 }], gave: [], gold: -1000 });
  assert.equal(await op(1, 1000), true);
  assert.deepEqual(await anomalies(), {}, 'a paid purchase from a 0-gold merchant is a trade, not a flag');
  // Sells them back for what he now holds: the purse paid in covers it.
  sold(a, REF, 1000);
  assert.equal(await op(2, -1000), true);
  assert.deepEqual(await anomalies(), {}, 'a sale the purse (start + paid in) covers is a trade, not a flag');
  // One more sale, from an empty purse: the merchant paid out gold he did not have.
  sold(a, REF, 50);
  assert.equal(await op(3, -50), true, 'the op still lands (floored at 0): the anomaly is a note, not a refusal');
  assert.equal((await anomalies()).merchant_gold_delta, 1, 'a sale beyond the purse is noted against the account');
});

// OT3-539: the paid-in amount that excuses a purse rise came from the client's own BarterDone,
// so a modified client could claim any payment and silence merchant_gold_delta. It now counts
// only up to gold the server saw in the pack (now, or just before a snapshot showed it fall).
test('OT3-539: a BarterDone claiming more gold than the pack held does not excuse a purse rise', async (t) => {
  const TOKEN = 'dash-token';
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { admin: { dashboardToken: TOKEN } } });
  t.after(() => server.close());
  const REF = { __refnum: { index: 96, contentFile: 0 } };
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    c.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', contents: [], gold: 0 });
    await c.waitEvent('ContainerState');
    return c;
  };
  const anomalies = async (account: string) => {
    const overview = await (await fetch(`http://127.0.0.1:${server.port}/admin/api/overview`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    })).json() as { players: { account: string; anomalies: Record<string, number> }[] };
    return overview.players.find((p) => p.account === account)?.anomalies ?? {};
  };
  const op = async (c: TestClient, opId: number, goldDelta: number): Promise<boolean> => {
    c.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId, op: 'gold', goldDelta });
    return ((await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean }).ok;
  };
  const pack = async (name: string, gold: number) => {
    const p = server.roster.findByName(name)!;
    const c = name === 'Cheat' ? cheat : honest;
    c.sendEvent('PlayerInventory', { items: gold > 0 ? [{ id: 'gold_001', n: gold }] : [] });
    for (let i = 0; i < 100; i++) {
      const inv = server.playerStore.getCached(p.charId)?.inventory ?? [];
      if ((inv.find((s) => s.id === 'gold_001')?.n ?? 0) === gold) return;
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.fail(`${name}'s pack never showed ${gold} gold`);
  };
  const cheat = await join('Cheat');
  const honest = await join('Honest');
  await pack('Cheat', 10);
  await talk(cheat, REF);
  cheat.sendEvent('BarterDone', { ref: REF, cellKey: '0,0', got: [{ id: 'iron arrow', n: 1 }], gave: [], gold: -1000 });
  assert.equal(await op(cheat, 1, 1000), true, 'the op still lands: the anomaly is a note');
  assert.equal((await anomalies('cheat')).merchant_gold_delta, 1, 'a 10-gold pack cannot have paid 1,000');

  // Honest: 1,000 gold, and the snapshot showing the payment lands BEFORE the purse op.
  await pack('Honest', 1000);
  await pack('Honest', 0);
  await talk(honest, REF);
  honest.sendEvent('BarterDone', { ref: REF, cellKey: '0,0', got: [{ id: 'iron arrow', n: 1000 }], gave: [], gold: -1000 });
  assert.equal(await op(honest, 2, 1000), true);
  assert.deepEqual(await anomalies('honest'), {}, 'what the pack held before the payment covers it');
});
