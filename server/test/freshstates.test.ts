// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-973: while the peer's avatar report was FRESH the declaration merge took the client's charge
// in both directions and any condition rise, and a drop kept any higher claimed condition and any
// claimed charge: a modified client that kept driving refilled and repaired for free, so the fresh
// path had become weaker than the stale one (OT3-968). A raise now needs the same server-seen
// cause on both paths and at a drop; the peer's own report is still the engine's truth, and the
// client's declaration is judged only where it differs from the record the peer keeps.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { judgeStaleStates, type StaleCauses } from '../src/core/stalestates';
import { parseItemStatesL, noteRepairService } from '../src/core/playerstate';
import { dropStateOf } from '../src/core/dropstate';
import type { ItemStateDoc } from '../src/persist/playerstore';
import type { LTable } from '../src/proto/lser';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-973';
const GEM = 'misc_soulgem_common';
const NONE: StaleCauses = { repairs: 0, recharges: 0, naturalCharge: 0 };
type States = Record<string, ItemStateDoc[]>;

function fresh(claim: States, record: States, counts: Record<string, number>, causes: Partial<StaleCauses> = {},
  extra: Partial<Parameters<typeof judgeStaleStates>[0]> = {}) {
  return judgeStaleStates({ claim, record, countNow: new Map(Object.entries(counts)), causes: { ...NONE, ...causes }, mode: 'fresh', ...extra });
}

// ------------------------------------------------------------------------------ the rule

test('fresh judge: a raise of condition or charge needs a cause; a spend stands; wear and the soul stay the peer\'s', () => {
  const rec: States = { iron_longsword: [{ n: 1, condition: 37 }], ring: [{ n: 1, charge: 40 }], [GEM]: [{ n: 1, soul: 'scamp' }] };
  const counts = { iron_longsword: 1, ring: 1, [GEM]: 1 };
  const cheat = fresh({ iron_longsword: [{ n: 1, condition: 999 }], ring: [{ n: 1, charge: 5000 }], [GEM]: [{ n: 1, soul: 'golden saint' }] },
    rec, counts, { naturalCharge: 3 });
  assert.equal(cheat.states['iron_longsword']![0]!.condition, 37, 'a repair with no cause keeps the record\'s condition');
  assert.equal(cheat.states['ring']![0]!.charge, 43, 'a refill with no cause is clipped to the record plus the natural recharge');
  assert.equal(cheat.states[GEM]![0]!.soul, 'scamp', 'the soul is the peer\'s');
  assert.deepEqual(cheat.unbelieved.map((u) => u.field).sort(), ['charge', 'condition'], 'only the raises are counted (a soul is the peer\'s, uncounted)');
  const honest = fresh({ iron_longsword: [{ n: 1, condition: 20 }], ring: [{ n: 1, charge: 10 }], [GEM]: [{ n: 1 }] }, rec, counts);
  assert.equal(honest.states['iron_longsword']![0]!.condition, 37, 'a lower claimed condition is the peer\'s wear question: the record stands');
  assert.equal(honest.states['ring']![0]!.charge, 10, 'a cast from the ring lands');
  assert.equal(honest.states[GEM]![0]!.soul, 'scamp', 'a claim that drops the soul is the peer\'s too');
  assert.equal(honest.unbelieved.length, 0);
  const left = fresh({ iron_longsword: [{ n: 1 }], ring: [{ n: 1 }] }, rec, counts);
  assert.deepEqual([left.states['iron_longsword']![0]!.condition, left.states['ring']![0]!.charge], [37, 40], 'a field left out keeps the record\'s');
  assert.equal(left.unbelieved.length, 0, 'and is no claim');
  const lock = fresh({ pick: [{ n: 1, condition: 3, own: true }] }, { pick: [{ n: 1, condition: 10, own: true }] }, { pick: 1 });
  assert.equal(lock.states['pick']![0]!.condition, 3, 'an own-wear record (lockpick) wears on the client');
  const lockUp = fresh({ pick: [{ n: 1, condition: 25, own: true }] }, { pick: [{ n: 1, condition: 10, own: true }] }, { pick: 1 });
  assert.equal(lockUp.states['pick']![0]!.condition, 10, 'but is not refilled with no cause');
});

test('fresh judge: the causes -- a hammer use, a smith, a soul gem, natural recharge, a pickup credit -- and new stacks', () => {
  const rec: States = { iron_longsword: [{ n: 1, condition: 37 }], iron_dagger: [{ n: 1, condition: 10 }], ring: [{ n: 1, charge: 40 }] };
  const counts = { iron_longsword: 1, iron_dagger: 1, ring: 1 };
  const claim = { iron_longsword: [{ n: 1, condition: 400 }], iron_dagger: [{ n: 1, condition: 90 }], ring: [{ n: 1, charge: 45 }] };
  const one = fresh(claim, rec, counts, { repairs: 1, naturalCharge: 6 });
  assert.deepEqual([one.states['iron_longsword']![0]!.condition, one.states['iron_dagger']![0]!.condition], [400, 10], 'one hammer use repairs one stack');
  assert.equal(one.states['ring']![0]!.charge, 45, 'the natural recharge lands');
  const smith = fresh(claim, rec, counts, { repairs: Infinity });
  assert.deepEqual([smith.states['iron_longsword']![0]!.condition, smith.states['iron_dagger']![0]!.condition], [400, 90], 'a smith repairs all');
  const gem = fresh({ ring: [{ n: 1, charge: 900 }] }, rec, counts, { recharges: 1 });
  assert.equal(gem.states['ring']![0]!.charge, 900, 'a soul-gem recharge lands');
  // Dropping the worse of two swords moves the better one into its slot: not a repair (stacks are paired by state).
  const two = fresh({ sword: [{ n: 1, condition: 300 }] }, { sword: [{ n: 1, condition: 10 }, { n: 1, condition: 300 }] }, { sword: 1 });
  assert.equal(two.states['sword']![0]!.condition, 300);
  assert.equal(two.unbelieved.length, 0, 'a reordered pack is no anomaly');
  const bought = fresh({ sword: [{ n: 1, condition: 10 }, { n: 1, condition: 900 }] }, { sword: [{ n: 1, condition: 10 }] }, { sword: 2 });
  assert.equal(bought.states['sword']![1]!.condition, 900, 'a stack the pack gained is a new item');
  let spent = 0;
  const picked = fresh({ [GEM]: [{ n: 1 }, { n: 1, soul: 'dremora' }] }, { [GEM]: [{ n: 1 }] }, { [GEM]: 2 }, {},
    { pickedSoul: (_r, s) => (s === 'dremora' ? (spent++, true) : false) });
  assert.equal(picked.states[GEM]![1]!.soul, 'dremora', 'a soul this player picked up lands');
  assert.equal(spent, 1);
  const peerNewer = fresh({ ring: [{ n: 1, charge: 40 }] }, { ring: [{ n: 1, charge: 12 }] }, { ring: 1 }, {}, { stalePeer: () => true });
  assert.equal(peerNewer.states['ring']![0]!.charge, 12, 'a snapshot older than the peer\'s drain keeps the record (OT3-278)');
  assert.equal(peerNewer.unbelieved.length, 0);
});

test('dropStateOf: a raise at a drop needs a cause too (OT3-973)', () => {
  const free = dropStateOf({ claim: { condition: 400, charge: 900 }, bucket: [{ n: 1, condition: 37, charge: 40 }], recorded: true, causes: { repairs: 0, naturalCharge: 2 } });
  assert.deepEqual(free.state, { condition: 37, charge: 42 }, 'the record\'s wear and charge plus the natural recharge');
  assert.deepEqual(free.unbelieved?.map((u) => u.field), ['condition', 'charge']);
  const smith = dropStateOf({ claim: { condition: 400, charge: 41 }, bucket: [{ n: 1, condition: 37, charge: 40 }], recorded: true, causes: { repairs: Infinity, naturalCharge: 2 } });
  assert.deepEqual(smith.state, { condition: 400, charge: 41 }, 'a smith\'s repair and the natural recharge stand');
  assert.equal(smith.unbelieved, undefined);
  const spent = dropStateOf({ claim: { charge: 5 }, bucket: [{ n: 1, charge: 40 }], recorded: true });
  assert.deepEqual(spent.state, { charge: 5 }, 'a spend stands');
  assert.deepEqual(dropStateOf({ claim: { condition: 12, charge: 3 }, bucket: [{ n: 1 }], recorded: true }).state, { condition: 12, charge: 3 },
    'a stack with no recorded figures (pristine) takes the claim');
});

test('the client\'s `own` tag holds only for a record the content table says wears on the client, as its kind (OT3-973)', () => {
  const kinds = new Map<string, string>();
  const t = (o: Record<string, unknown>) => new Map(Object.entries(o)) as unknown as LTable;
  const raw = new Map<unknown, unknown>([
    ['iron_longsword', t({ 1: t({ n: 1, condition: 37, own: true, t: 'Lockpick' }) })],
    ['repair_prongs', t({ 1: t({ n: 1, condition: 20, own: true, t: 'Lockpick' }) })],
    ['pick_apprentice_01', t({ 1: t({ n: 1, condition: 20, own: true, t: 'Lockpick' }) })],
  ]) as unknown as LTable;
  const table: Record<string, string> = { repair_prongs: 'Repair', pick_apprentice_01: 'Lockpick' };
  const states = parseItemStatesL(raw, undefined, kinds, (id) => table[id]);
  assert.equal(states['iron_longsword']![0]!.own, undefined, 'a sword tagged `own` is not: its wear stays the peer\'s');
  assert.equal(states['repair_prongs']![0]!.own, true);
  assert.equal(kinds.get('repair_prongs'), 'Repair', 'a hammer is a repair tool whatever the client calls it');
  assert.equal(kinds.has('iron_longsword'), false);
  const unchecked = parseItemStatesL(raw, undefined, new Map(), () => 'unchecked');
  assert.equal(unchecked['iron_longsword']![0]!.own, true, 'an older table without the section takes the tag as before');
});

// ----------------------------------------------------------------------- end to end

async function world(t: { after(fn: () => unknown): void }) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 }, metrics: { enabled: true, token: 'tok' } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const welcome = await a.joinAsNew('Keeper');
  a.playerId = welcome['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange');
  const charId = server.roster.get(a.playerId)!.charId;
  const scrape = async (name: string, result: string): Promise<number> => {
    const text = await (await fetch(`http://127.0.0.1:${server.port}/metrics`, { headers: { authorization: 'Bearer tok' } })).text();
    const m = new RegExp(`${name}\\{result="${result}"\\}\\s+(\\d+)`).exec(text);
    return m ? Number(m[1]) : 0;
  };
  let seq = 0;
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  a.sendInput({ move: 1 }, ++seq);
  return { server, peer, a, charId, scrape };
}

const ITEMS = [{ id: 'iron_longsword', n: 1 }, { id: 'expensive_ring_01', n: 1 }, { id: GEM, n: 1 }, { id: 'repair_prongs', n: 1 }, { id: 'misc_soulgem_grand', n: 1 }, { id: 'gold_001', n: 500 }];
const PRONGS = (uses: number) => ({ n: 1, condition: uses, own: true, t: 'Repair' } as ItemStateDoc);
const REPORTED: States = { iron_longsword: [{ n: 1, condition: 37 }], expensive_ring_01: [{ n: 1, charge: 40 }], [GEM]: [{ n: 1 }],
  misc_soulgem_grand: [{ n: 1, soul: 'atronach_flame' }] };

/** A declares its pack (the prongs' kind rides the claim), the peer reports the avatar: fresh. */
async function freshAfterReport(server: RunningServer, peer: TestClient, a: TestClient, reported = REPORTED): Promise<number> {
  a.sendEvent('PlayerInventory', { items: ITEMS, itemStates: { repair_prongs: [PRONGS(25)] } });
  await new Promise((r) => setTimeout(r, 150));
  a.inbox.events.length = 0;
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: reported }] });
  const self = await a.waitEvent('SelfItemStates');
  assert.ok(server.roster.get(a.playerId)!.peerItemStatesAt !== undefined, 'the report is fresh');
  return (self.value as { seq: number }).seq;
}

/** A declares; the record's states once it has landed. The peer's report is kept fresh. */
async function declare(server: RunningServer, peer: TestClient, a: TestClient, charId: string, items: { id: string; n: number }[], itemStates: States, statesSeen?: number): Promise<States> {
  server.roster.get(a.playerId)!.peerItemStatesAt = Date.now();
  server.roster.get(a.playerId)!.sheetSentAt = 0; // finding 2030: the sheet of the minute is due, so an unchanged pack goes too
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items, itemStates, ...(statesSeen !== undefined ? { statesSeen } : {}) });
  await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId);
  return structuredClone(server.playerStore.getCached(charId)?.itemStates ?? {});
}

const rest = (over: States = {}): States => ({ ...REPORTED, repair_prongs: [PRONGS(25)], ...over });

test('a driving client is not believed on a repair or a refill with no cause, counted once (OT3-973)', async (t) => {
  const { server, peer, a, charId, scrape } = await world(t);
  const seen = await freshAfterReport(server, peer, a);
  const keptCond = await scrape('opentes3_item_state_raise_total', 'kept_condition');
  const keptCharge = await scrape('opentes3_item_state_raise_total', 'kept_charge');
  const cheat = rest({ iron_longsword: [{ n: 1, condition: 999 }], expensive_ring_01: [{ n: 1, charge: 5000 }] });
  let got = await declare(server, peer, a, charId, ITEMS, cheat, seen);
  assert.equal(got['iron_longsword']?.[0]?.condition, 37, 'the free repair is not on the record');
  const charge = got['expensive_ring_01']?.[0]?.charge ?? Infinity;
  assert.ok(charge >= 40 && charge < 100, `the refill is clipped to the natural recharge (got ${charge})`);
  assert.equal(await scrape('opentes3_item_state_raise_total', 'kept_condition'), keptCond + 1, 'counted');
  assert.equal(await scrape('opentes3_item_state_raise_total', 'kept_charge'), keptCharge + 1, 'counted');
  // The same claim again (its engine still shows it) is one anomaly, not one per declaration.
  got = await declare(server, peer, a, charId, ITEMS, cheat, seen);
  assert.equal(got['iron_longsword']?.[0]?.condition, 37);
  assert.equal(await scrape('opentes3_item_state_raise_total', 'kept_condition'), keptCond + 1, 'counted once');
  // ...and its drop holds the record's figures, counted.
  const dropKept = await scrape('opentes3_item_state_raise_total', 'drop_kept_condition');
  a.sendEvent('ObjectSpawnRequest', { tempId: 7, recordId: 'iron_longsword', cellKey: '0,0', x: 1, y: 2, z: 3, rotZ: 0, count: 1, fromInventory: true, state: { condition: 999 } });
  const ack = (await a.waitEvent('ObjectSpawnAck', (v) => (v as { tempId?: number }).tempId === 7)).value as { netId: number };
  const placed = (await a.waitEvent('ObjectPlace', (v) => (v as { netId?: number }).netId === ack.netId)).value as { state?: { condition?: number } };
  assert.equal(placed.state?.condition, 37, 'the placement holds the record\'s wear, not the claimed repair');
  assert.equal(await scrape('opentes3_item_state_raise_total', 'drop_kept_condition'), dropKept + 1);
});

test('the peer\'s report is still the engine\'s truth: its wear, drain and trap land as reported, and an echo of it is no claim (OT3-973)', async (t) => {
  const { server, peer, a, charId, scrape } = await world(t);
  const seen0 = await freshAfterReport(server, peer, a);
  const keptBefore = (await scrape('opentes3_item_state_raise_total', 'kept_condition')) + (await scrape('opentes3_item_state_raise_total', 'kept_charge'));
  // The peer wears the sword, drains the ring (cast on strike), and traps a soul in the common gem.
  a.inbox.events.length = 0;
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: {
    ...REPORTED, iron_longsword: [{ n: 1, condition: 30 }], expensive_ring_01: [{ n: 1, charge: 25 }], [GEM]: [{ n: 1, soul: 'scamp' }] } }] });
  const self = (await a.waitEvent('SelfItemStates')).value as { seq: number; itemStates: States };
  let rec = server.playerStore.getCached(charId)!.itemStates!;
  assert.deepEqual([rec['iron_longsword']![0]!.condition, rec['expensive_ring_01']![0]!.charge, rec[GEM]![0]!.soul], [30, 25, 'scamp'],
    'the peer\'s report lands as reported');
  assert.equal(self.itemStates[GEM]?.[0]?.soul, 'scamp', 'and reaches the owner');
  // The client applies it and echoes it: equal to the record, nothing judged, nothing counted.
  const got = await declare(server, peer, a, charId, ITEMS, rest({ iron_longsword: [{ n: 1, condition: 30 }], expensive_ring_01: [{ n: 1, charge: 25 }], [GEM]: [{ n: 1, soul: 'scamp' }] }), self.seq);
  assert.deepEqual([got['iron_longsword']![0]!.condition, got['expensive_ring_01']![0]!.charge, got[GEM]![0]!.soul], [30, 25, 'scamp']);
  // A snapshot taken before it applied the report (statesSeen older) is no claim on those stacks.
  const old = await declare(server, peer, a, charId, ITEMS, rest(), seen0);
  assert.deepEqual([old['iron_longsword']![0]!.condition, old['expensive_ring_01']![0]!.charge, old[GEM]![0]!.soul], [30, 25, 'scamp'],
    'the older snapshot neither refills the drain nor empties the trap');
  rec = server.playerStore.getCached(charId)!.itemStates!;
  assert.equal(rec['iron_longsword']![0]!.condition, 30);
  const keptAfter = (await scrape('opentes3_item_state_raise_total', 'kept_condition')) + (await scrape('opentes3_item_state_raise_total', 'kept_charge'));
  assert.equal(keptAfter, keptBefore, 'nothing the peer did, or the client echoed, was counted');
});

test('an honest driving player loses nothing: a cast, a hammer repair, a smith, a gem recharge, natural recharge, a pickup (OT3-973)', async (t) => {
  const { server, peer, a, charId, scrape } = await world(t);
  const seen = await freshAfterReport(server, peer, a);
  const kept = async () => (await scrape('opentes3_item_state_raise_total', 'kept_condition')) + (await scrape('opentes3_item_state_raise_total', 'kept_charge'));
  const before = await kept();
  // 1. a cast from the ring
  let got = await declare(server, peer, a, charId, ITEMS, rest({ expensive_ring_01: [{ n: 1, charge: 10 }] }), seen);
  assert.equal(got['expensive_ring_01']?.[0]?.charge, 10, 'a cast lands');
  // 2. one use of the prongs repairs the sword
  got = await declare(server, peer, a, charId, ITEMS, rest({ expensive_ring_01: [{ n: 1, charge: 10 }], iron_longsword: [{ n: 1, condition: 200 }], repair_prongs: [PRONGS(24)] }), seen);
  assert.equal(got['iron_longsword']?.[0]?.condition, 200, 'the hammer repair lands');
  // 3. the grand gem recharges the ring (used up)
  const noGrand = ITEMS.filter((i) => i.id !== 'misc_soulgem_grand');
  const after3: States = { iron_longsword: [{ n: 1, condition: 200 }], expensive_ring_01: [{ n: 1, charge: 900 }], [GEM]: [{ n: 1 }], repair_prongs: [PRONGS(24)] };
  got = await declare(server, peer, a, charId, noGrand, after3, seen);
  assert.equal(got['expensive_ring_01']?.[0]?.charge, 900, 'the soul-gem recharge lands');
  // 4. the peer wears the sword to 150; a smith repairs it (window open, gold paid)
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: { ...after3, iron_longsword: [{ n: 1, condition: 150 }] } }] });
  await a.waitUntil(() => server.playerStore.getCached(charId)?.itemStates?.['iron_longsword']?.[0]?.condition === 150, 'the wear lands', 3_000);
  noteRepairService(server.roster.get(a.playerId)!);
  const paid = noGrand.map((i) => (i.id === 'gold_001' ? { ...i, n: 400 } : i));
  got = await declare(server, peer, a, charId, paid, { ...after3, iron_longsword: [{ n: 1, condition: 300 }] }, seen + 1000);
  assert.equal(got['iron_longsword']?.[0]?.condition, 300, 'the smith\'s repair lands');
  // 5. a moment later the ring has recharged a little on its own
  await new Promise((r) => setTimeout(r, 1_100));
  got = await declare(server, peer, a, charId, paid, { ...after3, iron_longsword: [{ n: 1, condition: 300 }], expensive_ring_01: [{ n: 1, charge: 901 }] }, seen + 1000);
  assert.equal(got['expensive_ring_01']?.[0]?.charge, 901, 'the natural recharge lands');
  // 6. a filled gem picked up from the world
  server.roster.get(a.playerId)!.pickedSouls = [{ id: GEM, soul: 'dremora', at: Date.now() }];
  got = await declare(server, peer, a, charId, paid, { ...after3, iron_longsword: [{ n: 1, condition: 300 }], expensive_ring_01: [{ n: 1, charge: 901 }], [GEM]: [{ n: 1, soul: 'dremora' }] }, seen + 1000);
  assert.equal(got[GEM]?.[0]?.soul, 'dremora', 'the picked-up soul lands');
  assert.equal(await kept(), before, 'nothing an honest player did was counted');
});

// OT3-1063 finding 720: the client's half (world.lua tellRest) sends the rest first. This pins why it must: the
// order live on 2026-12-18 kept the old charge, and the peer's next report took the refill off the player's item.
test('a rest told before the pack keeps what it recharged, on the record and in the player\'s hands; told after, it is lost (finding 720)', async (t) => {
  const { server, peer, a, charId } = await world(t);
  const seen = await freshAfterReport(server, peer, a);
  const refilled = rest({ expensive_ring_01: [{ n: 1, charge: 400 }] });
  const handed = async (charge: number): Promise<number | undefined> => {
    a.inbox.events.length = 0;
    peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: { ...REPORTED, expensive_ring_01: [{ n: 1, charge }] } }] });
    return ((await a.waitEvent('SelfItemStates')).value as { itemStates: States }).itemStates['expensive_ring_01']?.[0]?.charge;
  };
  // The old order: the pack, then the rest.
  let got = await declare(server, peer, a, charId, ITEMS, refilled, seen);
  a.sendEvent('WorldTimeRequest', { advanceHours: 7, reason: 'rest' });
  await a.waitEvent('TimeOffset');
  const kept = got['expensive_ring_01']![0]!.charge!;
  assert.ok(kept < 100, `the pack first: the refill is not believed (kept ${kept})`);
  assert.equal(await handed(kept), kept, 'and the old charge goes back to the player');
  // The new order: the rest, then the pack.
  a.inbox.events.length = 0;
  a.sendEvent('WorldTimeRequest', { advanceHours: 7, reason: 'rest' });
  await a.waitEvent('TimeOffset');
  got = await declare(server, peer, a, charId, ITEMS, refilled);
  assert.equal(got['expensive_ring_01']![0]!.charge, 400, 'the rest first: the record holds the refill');
  assert.equal(await handed(400), undefined, 'and so does the player: nothing else is written onto the ring (finding 1700)');
});
