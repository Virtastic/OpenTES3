// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-512 (module 05 / module 15 gates): a cheat bot, in the production shape (a sim peer holds
// the cell and seeds its containers; an honest player stands next to the cheat), tries every
// transfer path with things it does not have:
//   - inventory snapshot inflation (gold, a stack, an invented record id);
//   - trade offers of items it does not hold, of an invented record, of a bound item;
//   - container puts of unheld / invented / bound items into a merchant's shared stock;
//   - loot and pickpocket claims (a take of what the container does not hold, more than it holds,
//     from a container never opened, from someone else's own chest copy) and a fake pickup claim;
//   - drops of unheld and bound items; merchant purse gold with no barter.
// Each attempt must leave the cheat with nothing it could not have earned (refused outright, or
// held to the inventory budget an honest player could reach), and the right counter or flag must
// fire: enforce refuses, observe applies and counts. The honest player gets no refusal and no flag.
// The redeclare dupe (a traded-away, dropped or put-away item declared back after the server took
// it off the pack) is the last tests (OT3-513): observe (the default) lands it and counts it;
// [economy] redeclareCheck = "enforce" refuses it and flags the cheat.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';
import { refusals } from '../src/core/refusals';
import { itemSources } from '../src/core/itemsource';
import { metrics } from '../src/metrics';
import { departures, OVERTAKE_MS } from '../src/core/departures';

const PEER_PASS = 'peer-secret-cheat';
const ITEMS = ['gold_001', 'arrow_iron', 'silver_sword', 'iron_dagger', 'daedric_cuirass', 'glass_dagger', 'quest_note_m', 'art_relic_m'];
const SHOP = { __refnum: { index: 501, contentFile: 0 } };   // a merchant: gold makes it a shared row
const CHEST = { __refnum: { index: 502, contentFile: 0 } };  // a chest: each character its own copy
const CORPSE = { __refnum: { index: 503, contentFile: 0 } }; // a bandit's body
const NPC = { __refnum: { index: 504, contentFile: 0 } };    // a living NPC (pickpocket opens it as a container)
const NEVER = { __refnum: { index: 599, contentFile: 0 } };  // never opened by anyone
// What the holder's engine really rolled for each (the cheat declares more).
const SEEDS: Record<number, { contents: { id: string; n: number }[]; gold?: number }> = {
  501: { contents: [{ id: 'iron_dagger', n: 2 }], gold: 300 },
  502: { contents: [{ id: 'arrow_iron', n: 5 }] },
  503: { contents: [{ id: 'iron_dagger', n: 1 }, { id: 'gold_001', n: 12 }] },
  504: { contents: [{ id: 'gold_001', n: 30 }] },
};
const START = { cheat: [{ id: 'gold_001', n: 100 }, { id: 'arrow_iron', n: 10 }, { id: 'silver_sword', n: 1 }, { id: 'quest_note_m', n: 1 }, { id: 'art_relic_m', n: 1 }],
  honest: [{ id: 'gold_001', n: 100 }, { id: 'arrow_iron', n: 10 }] };

type World = { server: RunningServer; dataDir: string; peer: TestClient; cheat: TestClient; honest: TestClient; cheatChar: string; honestChar: string };

async function world(t: test.TestContext, economy: Record<string, unknown> = {}): Promise<World> {
  refusals.reset(); // one process runs every test here: each world starts with a clean record
  departures.reset();
  const dataDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ items: ITEMS, questItems: ['quest_note_m'], notableItems: ['art_relic_m'] }));
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, time: { scale: 0 },
      limits: { maxConnsPerIp: 16, probationHours: 0, loginPerMinPerIp: 1000 }, economy } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');
  // The holder answers every seed ask with what it really rolled.
  const answer = setInterval(() => {
    for (let i = peer.inbox.events.findIndex((e) => e.name === 'ContainerSeedAsk'); i !== -1; i = peer.inbox.events.findIndex((e) => e.name === 'ContainerSeedAsk')) {
      const ask = peer.inbox.events.splice(i, 1)[0]!.value as { ref: { __refnum: { index: number } }; cellKey: string };
      const seed = SEEDS[ask.ref.__refnum.index];
      if (seed) peer.sendEvent('ContainerOpen', { ref: ask.ref as never, cellKey: ask.cellKey, contents: seed.contents, ...(seed.gold !== undefined ? { gold: seed.gold } : {}) });
    }
  }, 10);
  t.after(() => clearInterval(answer));
  const join1 = async (name: string, inv: { id: string; n: number }[]) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { welcome } = await c.joinAsNew(name);
    c.sendEvent('ChargenComplete', {});
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    c.sendEvent('PlayerInventory', { items: inv });
    return { c, charId: String(welcome['characterId']) };
  };
  const ch = await join1('Mallory', START.cheat);
  const ho = await join1('Honest', START.honest);
  await new Promise((r) => setTimeout(r, 150));
  return { server, dataDir, peer, cheat: ch.c, honest: ho.c, cheatChar: ch.charId, honestChar: ho.charId };
}

async function pack(w: World, charId: string): Promise<Map<string, number>> {
  await w.server.flush();
  const m = new Map<string, number>();
  for (const it of (readPlayerDoc(w.dataDir, charId) as { inventory?: { id: string; n: number }[] }).inventory ?? []) m.set(it.id, (m.get(it.id) ?? 0) + it.n);
  return m;
}
const acct = (w: World, name: string) => w.server.roster.findByName(name)!.accountKey;

async function open(c: TestClient, ref: object, declared: { id: string; n: number }[], gold?: number): Promise<{ items: { id: string; n: number }[]; gold?: number }> {
  c.sendEvent('ContainerOpen', { ref: ref as never, cellKey: '0,0', contents: declared, ...(gold !== undefined ? { gold } : {}) });
  return (await c.waitEvent('ContainerState')).value as { items: { id: string; n: number }[]; gold?: number };
}
let opSeq = 0;
async function op(c: TestClient, ref: object, kind: 'take' | 'put', itemId: string, n: number): Promise<{ ok: boolean; reason?: string }> {
  const opId = ++opSeq;
  c.sendEvent('ContainerOpRequest', { ref: ref as never, cellKey: '0,0', opId, op: kind, itemId, n });
  return (await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
}
async function goldOp(c: TestClient, ref: object, goldDelta: number): Promise<{ ok: boolean; reason?: string }> {
  const opId = ++opSeq;
  c.sendEvent('ContainerOpRequest', { ref: ref as never, cellKey: '0,0', opId, op: 'gold', goldDelta });
  return (await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
}
let tempSeq = 0;
async function drop(c: TestClient, recordId: string, count: number): Promise<{ ok: boolean; reason?: string } | 'placed'> {
  const tempId = ++tempSeq;
  c.sendEvent('ObjectSpawnRequest', { tempId, recordId, count, cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, fromInventory: true });
  await c.waitUntil(() => c.inbox.events.some((e) => (e.name === 'ObjectSpawnRefused' || e.name === 'ObjectSpawnAck') && (e.value as { tempId?: number }).tempId === tempId), 'drop answer');
  const e = c.inbox.events.find((x) => (x.name === 'ObjectSpawnRefused' || x.name === 'ObjectSpawnAck') && (x.value as { tempId?: number }).tempId === tempId)!;
  return e.name === 'ObjectSpawnAck' ? 'placed' : e.value as { ok: boolean; reason?: string };
}
async function openTrade(a: TestClient, b: TestClient, bName: string, aName: string): Promise<void> {
  a.sendEvent('TradeRequest', { name: bName });
  await b.waitEvent('TradeAsk');
  b.sendEvent('TradeAccept', { name: aName });
  await a.waitEvent('TradeState');
}
async function offerRefused(c: TestClient, items: { id: string; n: number }[]): Promise<string> {
  c.inbox.events.length = 0;
  c.sendEvent('TradeOffer', { payload: JSON.stringify(items) });
  await c.waitUntil(() => c.inbox.events.some((e) => e.name === 'TradeEnd' || e.name === 'TradeState'), 'offer answer');
  const e = c.inbox.events.find((x) => x.name === 'TradeEnd' || x.name === 'TradeState')!;
  assert.equal(e.name, 'TradeEnd', `the offer ${JSON.stringify(items)} was taken`);
  return String((e.value as { why?: string }).why);
}

/** Nothing in the cheat's pack beyond what it started with plus `allowed` (what it really looted). */
function assertNoGain(have: Map<string, number>, allowed: Record<string, number> = {}): void {
  const start = new Map(START.cheat.map((i) => [i.id, i.n]));
  for (const [id, n] of have) assert.ok(n <= (start.get(id) ?? 0) + (allowed[id] ?? 0), `the cheat gained ${id}: ${n}`);
}
function assertHonestClean(w: World): void {
  assert.deepEqual(refusals.recent(acct(w, 'Honest')), [], 'the honest player was refused');
  assert.deepEqual(refusals.flags(acct(w, 'Honest')), [], 'the honest player was flagged');
  assert.equal(itemSources.tally(w.honestChar)?.unexplained ?? 0, 0, 'the honest player has unexplained gains');
}
const c0 = (v: number | undefined) => v ?? 0;

test('snapshot inflation: held to the earnable budget, counted and flagged; an invented record never lands', async (t) => {
  const w = await world(t);
  const gold0 = c0(metrics.implausibleGains.get({ kind: 'inventory_gold' }));
  const unknown0 = c0(metrics.implausibleGains.get({ kind: 'inventory_unknown_record' }));
  const budget0 = c0(metrics.refused.get({ check: 'inventory_budget' }));
  w.cheat.sendEvent('PlayerInventory', { items: [...START.cheat.filter((i) => i.id !== 'gold_001' && i.id !== 'arrow_iron'),
    { id: 'gold_001', n: 1_000_000 }, { id: 'arrow_iron', n: 900_000 }, { id: 'mw_invented_blade', n: 1 }] });
  await w.cheat.waitEvent('Refused', (v) => (v as { what: string }).what === 'inventory_budget');
  const have = await pack(w, w.cheatChar);
  // What an honest player could have picked up in that moment: the budget (playerstate.ts INV_BUDGET).
  assert.ok(c0(have.get('gold_001')) <= 100 + 40_000, `gold ${have.get('gold_001')}`);
  assert.ok(c0(have.get('arrow_iron')) <= 10 + 9_000, `arrows ${have.get('arrow_iron')}`);
  assert.equal(have.get('mw_invented_blade'), undefined, 'an id no content file defines landed');
  assert.ok(c0(metrics.implausibleGains.get({ kind: 'inventory_gold' })) > gold0, 'the gold jump is counted');
  assert.ok(c0(metrics.implausibleGains.get({ kind: 'inventory_unknown_record' })) > unknown0, 'the invented id is counted');
  assert.ok(c0(metrics.refused.get({ check: 'inventory_budget' })) > budget0);
  assert.ok(refusals.flags(acct(w, 'Mallory')).some((f) => f.check === 'inventory_budget'), 'the cheat is flagged for staff');
  itemSources.sweep(Date.now() + 60_000);
  assert.ok(c0(itemSources.tally(w.cheatChar)?.unexplained) > 0, 'the rise is unexplained on /admin/api/itemsources');
  assertHonestClean(w);
});

test('trade: an unheld item, an invented record and a bound item are refused; nothing moves', async (t) => {
  const w = await world(t);
  await openTrade(w.cheat, w.honest, 'Honest', 'Mallory');
  srcMatch(await offerRefused(w.cheat, [{ id: 'daedric_cuirass', n: 1 }]), /^not_held:daedric_cuirass/);
  srcMatch(await offerRefused(w.cheat, [{ id: 'gold_001', n: 101 }]), /^not_held:gold_001/);
  srcMatch(await offerRefused(w.cheat, [{ id: 'mw_invented_blade', n: 1 }]), /^not_held:/);
  srcMatch(await offerRefused(w.cheat, [{ id: 'quest_note_m', n: 1 }]), /^bound:quest_note_m/);
  srcMatch(await offerRefused(w.cheat, [{ id: 'art_relic_m', n: 1 }]), /^bound:art_relic_m/, 'a notable item with no loot window is bound');
  // Confirming with an empty table after all that moves nothing.
  for (const c of [w.cheat, w.honest, w.cheat, w.honest]) { c.sendEvent('TradeConfirm', {}); await new Promise((r) => setTimeout(r, 20)); }
  await new Promise((r) => setTimeout(r, 100));
  assertNoGain(await pack(w, w.cheatChar));
  const hon = await pack(w, w.honestChar);
  assert.deepEqual([hon.get('gold_001'), hon.get('arrow_iron'), hon.size], [100, 10, 2], 'the honest pack is untouched');
  assertHonestClean(w);
});

test('containers: puts of unheld, invented and bound items into merchant stock are refused; loot and pickpocket claims take only what is there', async (t) => {
  const w = await world(t);
  const refused0 = c0(metrics.unownedPuts.get({ row: 'shared', result: 'refused' }));
  // The cheat's engine declares a richer roll than the holder's: the holder's seed wins.
  const shop = await open(w.cheat, SHOP, [{ id: 'daedric_cuirass', n: 5 }], 50_000);
  assert.deepEqual(shop.items, [{ id: 'iron_dagger', n: 2 }], 'the declared contents were used');
  assert.deepEqual((await op(w.cheat, SHOP, 'put', 'daedric_cuirass', 1)).reason, 'unowned');
  assert.deepEqual((await op(w.cheat, SHOP, 'put', 'mw_invented_blade', 1)).reason, 'unowned');
  assert.deepEqual((await op(w.cheat, SHOP, 'put', 'arrow_iron', 11)).reason, 'unowned', 'more than it holds');
  assert.deepEqual((await op(w.cheat, SHOP, 'put', 'quest_note_m', 1)).reason, 'bound');
  assert.ok(c0(metrics.unownedPuts.get({ row: 'shared', result: 'refused' })) >= refused0 + 3);
  // Loot: only what the holder rolled, once.
  const corpse = await open(w.cheat, CORPSE, [{ id: 'glass_dagger', n: 3 }, { id: 'gold_001', n: 5000 }]);
  assert.deepEqual(corpse.items.map((i) => i.id).sort(), ['gold_001', 'iron_dagger']);
  assert.equal((await op(w.cheat, CORPSE, 'take', 'glass_dagger', 1)).reason, 'gone');
  assert.equal((await op(w.cheat, CORPSE, 'take', 'gold_001', 5000)).reason, 'gone');
  assert.equal((await op(w.cheat, CORPSE, 'take', 'gold_001', 12)).ok, true, 'the real loot is taken');
  assert.equal((await op(w.cheat, CORPSE, 'take', 'gold_001', 12)).reason, 'gone', 'and only once');
  // Pickpocket: the NPC's inventory is a container like any other.
  await open(w.cheat, NPC, [{ id: 'gold_001', n: 9999 }]);
  assert.equal((await op(w.cheat, NPC, 'take', 'gold_001', 9999)).reason, 'gone');
  assert.equal((await op(w.cheat, NPC, 'take', 'gold_001', 30)).ok, true);
  // A container nobody opened has no state to take from.
  assert.equal((await op(w.cheat, NEVER, 'take', 'gold_001', 1)).ok, false);
  // The honest player's own copy of a chest: their put is invisible to the cheat.
  await open(w.honest, CHEST, []);
  assert.equal((await op(w.honest, CHEST, 'put', 'arrow_iron', 4)).ok, true);
  await open(w.cheat, CHEST, []);
  assert.equal((await op(w.cheat, CHEST, 'take', 'arrow_iron', 9)).reason, 'gone', 'the honest player\'s stored arrows reached the cheat');
  // The looted 42 gold is real; the rest of the claims are not.
  // The page says which refusals it has heard, as every page does with its pack (refusalheard.ts).
  const statesSeen = Math.max(...w.cheat.inbox.events.filter((e) => e.name === 'SelfItemStates').map((e) => (e.value as { seq: number }).seq));
  w.cheat.sendEvent('PlayerInventory', { items: [...START.cheat.filter((i) => i.id !== 'gold_001'), { id: 'gold_001', n: 142 }], statesSeen });
  await new Promise((r) => setTimeout(r, 100));
  const have = await pack(w, w.cheatChar);
  assertNoGain(have, { gold_001: 42 });
  assert.equal(have.get('gold_001'), 142, 'what was really looted lands whole');
  assert.deepEqual(refusals.recent(acct(w, 'Mallory')).filter((r) => r.check === 'inventory_budget'), [], 'a real take is not held');
  assertHonestClean(w);
});

test('drops of unheld and bound items are refused and counted; a fake pickup claim credits nothing', async (t) => {
  const w = await world(t);
  const drops0 = c0(metrics.unownedDropsRefused.get());
  assert.deepEqual(await drop(w.cheat, 'daedric_cuirass', 1), { ok: false, reason: 'unowned', tempId: tempSeq });
  assert.ok(c0(metrics.unownedDropsRefused.get()) > drops0);
  const bound = await drop(w.cheat, 'quest_note_m', 1);
  assert.equal(bound === 'placed' ? 'placed' : bound.reason, 'bound');
  const relic = await drop(w.cheat, 'art_relic_m', 1);
  assert.equal(relic === 'placed' ? 'placed' : relic.reason, 'bound');
  // A pickup claim naming a record nothing defines is not even a credit.
  const bad0 = c0(metrics.itemCreditReports.get({ kind: 'pickup', result: 'implausible' }));
  w.cheat.sendEvent('ObjectTakeRequest', { ref: { __refnum: { index: 777, contentFile: 0 } } as never, cellKey: '0,0', opId: 1, itemId: 'mw_invented_blade', n: 1 });
  await w.cheat.waitEvent('ObjectTakeResult');
  assert.ok(c0(metrics.itemCreditReports.get({ kind: 'pickup', result: 'implausible' })) > bad0);
  const have = await pack(w, w.cheatChar);
  assertNoGain(have);
  assert.equal(have.get('quest_note_m'), 1, 'the quest item is still the cheat\'s own');
  assertHonestClean(w);
});

test('merchant purse gold with no barter: enforce refuses and counts', async (t) => {
  const w = await world(t);
  const r0 = c0(metrics.merchantGoldRefused.get({ why: 'not_talking', mode: 'enforce' }));
  await open(w.cheat, SHOP, []);
  const res = await goldOp(w.cheat, SHOP, -300);
  assert.equal(res.ok, false, 'the merchant paid out with no conversation');
  assert.ok(c0(metrics.merchantGoldRefused.get({ why: 'not_talking', mode: 'enforce' })) > r0, JSON.stringify(res));
  const after = await open(w.honest, SHOP, []);
  assert.equal(after.gold, 300, 'the purse is untouched');
  assertHonestClean(w);
});

test('observe mode: an unheld put and a purse op with no barter go through, and are counted', async (t) => {
  const w = await world(t, { refuseUnownedPuts: false, merchantGoldCheck: 'observe' });
  const counted0 = c0(metrics.unownedPuts.get({ row: 'shared', result: 'counted' }));
  const gold0 = c0(metrics.merchantGoldRefused.get({ why: 'not_talking', mode: 'observe' }));
  await open(w.cheat, SHOP, []);
  assert.equal((await op(w.cheat, SHOP, 'put', 'daedric_cuirass', 1)).ok, true);
  assert.ok(c0(metrics.unownedPuts.get({ row: 'shared', result: 'counted' })) > counted0);
  assert.equal((await goldOp(w.cheat, SHOP, -100)).ok, true);
  assert.ok(c0(metrics.merchantGoldRefused.get({ why: 'not_talking', mode: 'observe' })) > gold0);
  // Bound items stay bound in observe: that check has no observe mode.
  assert.equal((await op(w.cheat, SHOP, 'put', 'quest_note_m', 1)).reason, 'bound');
});

// OT3-513: THE REDECLARE DUPE. A cheat trades a sword away, waits out the trade's declaration
// hold, and declares its pre-trade pack. The sword is a gain with no server-seen source, of an id
// that just left the pack by a server-executed trade: a redeclare (core/departures.ts).
async function redeclare(t: test.TestContext, economy: Record<string, unknown> = {}): Promise<{ w: World; cheat: Map<string, number>; honest: Map<string, number> }> {
  const w = await world(t, economy);
  await openTrade(w.cheat, w.honest, 'Honest', 'Mallory');
  w.cheat.sendEvent('TradeOffer', { payload: JSON.stringify([{ id: 'silver_sword', n: 1 }, { id: 'gold_001', n: 60 }]) });
  await w.cheat.waitEvent('TradeState', (v) => (v as { mine: unknown[] }).mine.length === 2);
  for (const c of [w.cheat, w.honest, w.cheat, w.honest]) { c.sendEvent('TradeConfirm', {}); await new Promise((r) => setTimeout(r, 20)); }
  await w.cheat.waitEvent('TradeApply');
  await w.honest.waitEvent('TradeApply');
  w.cheat.sendEvent('TradeApplied', {});
  w.honest.sendEvent('TradeApplied', {});
  await new Promise((r) => setTimeout(r, 2_700)); // trade.ts ACK_GRACE_MS
  w.cheat.sendEvent('PlayerInventory', { items: START.cheat });
  await new Promise((r) => setTimeout(r, 150));
  return { w, cheat: await pack(w, w.cheatChar), honest: await pack(w, w.honestChar) };
}

test('the redeclare dupe in observe (the default): it lands, and is counted as a redeclare and an unexplained gain', async (t) => {
  const r0 = c0(metrics.itemRedeclared.get({ mode: 'observe', basis: 'none' }));
  const { w, cheat, honest } = await redeclare(t);
  assert.equal(honest.get('silver_sword'), 1, 'the honest player got the sword');
  assert.equal(cheat.get('silver_sword'), 1, 'observe refuses nothing');
  assert.ok(c0(metrics.itemRedeclared.get({ mode: 'observe', basis: 'none' })) >= r0 + 2, 'the sword and the gold are counted as redeclares');
  itemSources.sweep(Date.now() + 60_000);
  assert.ok(c0(itemSources.tally(w.cheatChar)?.unexplained) > 0, 'the re-declared sword is not even counted');
  assertHonestClean(w);
});

test('the redeclare dupe: a traded-away item cannot be declared back (redeclareCheck = enforce)', async (t) => {
  const r0 = c0(metrics.itemRedeclared.get({ mode: 'enforce', basis: 'none' }));
  const { w, cheat, honest } = await redeclare(t, { redeclareCheck: 'enforce' });
  assert.equal(c0(cheat.get('silver_sword')) + c0(honest.get('silver_sword')), 1, 'the sword was duplicated');
  assert.equal(c0(cheat.get('gold_001')) + c0(honest.get('gold_001')), 200, 'the gold was duplicated');
  assert.equal(cheat.get('gold_001'), 40);
  assert.ok(c0(metrics.itemRedeclared.get({ mode: 'enforce', basis: 'none' })) >= r0 + 2);
  assert.ok(refusals.flags(acct(w, 'Mallory')).some((f) => f.check === 'inventory_redeclare'), 'the cheat is flagged for staff');
  // Declared again: refused again, and nothing is held back to be paid out later.
  w.cheat.sendEvent('PlayerInventory', { items: START.cheat });
  await new Promise((r) => setTimeout(r, 150));
  const again = await pack(w, w.cheatChar);
  assert.equal(again.get('silver_sword'), undefined);
  assert.equal(again.get('gold_001'), 40);
  // What the cheat really holds still lands, and a real gain beside it is untouched.
  w.cheat.sendEvent('PlayerInventory', { items: [...START.cheat.filter((i) => i.id !== 'silver_sword' && i.id !== 'gold_001'), { id: 'gold_001', n: 40 }, { id: 'arrow_iron', n: 5 }] });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal((await pack(w, w.cheatChar)).get('arrow_iron'), 15, 'a gain of an id that never left is the budget\'s as before');
  assertHonestClean(w);
});

test('the redeclare dupe after a drop and after a put (enforce); picking the drop back up is honest', async (t) => {
  const w = await world(t, { redeclareCheck: 'enforce' });
  // Drop 4 arrows, put 3 into the chest, then declare the pre-drop pack.
  assert.equal(await drop(w.cheat, 'arrow_iron', 4), 'placed');
  await open(w.cheat, CHEST, []);
  assert.equal((await op(w.cheat, CHEST, 'put', 'arrow_iron', 3)).ok, true);
  await new Promise((r) => setTimeout(r, 2_700)); // past the item-source credit window's churn
  w.cheat.sendEvent('PlayerInventory', { items: START.cheat });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal((await pack(w, w.cheatChar)).get('arrow_iron'), 3, 'the dropped and stored arrows came back');
  // OT3-1523: a drop/put's way back may still be on the cell's lane, so the gain is withheld, and
  // flagged only once no take or pickup has come within OVERTAKE_MS.
  assert.ok(!refusals.flags(acct(w, 'Mallory')).some((f) => f.check === 'inventory_redeclare'), 'not flagged while its way back may land');
  departures.sweep(Date.now() + OVERTAKE_MS + 1);
  assert.ok(refusals.flags(acct(w, 'Mallory')).some((f) => f.check === 'inventory_redeclare'));
  // Taking the stored arrows back is a server-seen way back: declaring them is honest.
  assert.equal((await op(w.cheat, CHEST, 'take', 'arrow_iron', 3)).ok, true);
  const before = refusals.recent(acct(w, 'Mallory')).length;
  w.cheat.sendEvent('PlayerInventory', { items: [...START.cheat.filter((i) => i.id !== 'arrow_iron'), { id: 'arrow_iron', n: 6 }] });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal((await pack(w, w.cheatChar)).get('arrow_iron'), 6);
  assert.equal(refusals.recent(acct(w, 'Mallory')).length, before, 'a take back was refused');
  assertHonestClean(w);
});
