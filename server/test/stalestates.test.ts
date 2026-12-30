// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-968: with no fresh peer avatar report the declaration merge took the client's item states
// WHOLESALE. The peer reports only while the player is driving (its own input frames), so a
// modified client that stopped sending input for 5 s declared any soul, any repair, any refill.
// The record now speaks per stack then too: worse stands, a raise needs a server-seen cause, a
// soul a credit -- and an honest player whose report is late loses nothing.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { judgeStaleStates, type StaleCauses } from '../src/core/stalestates';
import type { ItemStateDoc } from '../src/persist/playerstore';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const GEM = 'misc_soulgem_common';
const NONE: StaleCauses = { repairs: 0, recharges: 0, naturalCharge: 0 };
type States = Record<string, ItemStateDoc[]>;

function judge(claim: States, record: States, counts: Record<string, number>, causes: Partial<StaleCauses> = {},
  extra: Partial<Parameters<typeof judgeStaleStates>[0]> = {}) {
  return judgeStaleStates({ claim, record, countNow: new Map(Object.entries(counts)), causes: { ...NONE, ...causes }, ...extra });
}

// ------------------------------------------------------------------------------ the rule

test('judgeStaleStates: a soul is the record\'s; a new one needs a pickup credit; one gone is gone', () => {
  const r = judge({ [GEM]: [{ n: 1, soul: 'golden saint' }] }, { [GEM]: [{ n: 1 }] }, { [GEM]: 1 });
  assert.deepEqual(r.states[GEM], [{ n: 1 }], 'a forged soul does not reach the record');
  assert.deepEqual(r.unbelieved, [{ recId: GEM, field: 'soul', claimed: 'golden saint', kept: null }]);
  assert.deepEqual(judge({ [GEM]: [{ n: 1, soul: 'golden saint' }] }, { [GEM]: [{ n: 1, soul: 'scamp' }] }, { [GEM]: 1 }).states[GEM],
    [{ n: 1, soul: 'scamp' }], 'nor swaps the soul the record holds');
  let spent = 0;
  const picked = judge({ [GEM]: [{ n: 1, soul: 'scamp' }] }, { [GEM]: [{ n: 1 }] }, { [GEM]: 1 }, {},
    { pickedSoul: (_r, s) => (s === 'scamp' ? (spent++, true) : false) });
  assert.deepEqual(picked.states[GEM], [{ n: 1, soul: 'scamp' }], 'a soul this player picked up from the world lands');
  assert.equal(spent, 1);
  assert.equal(picked.explained.picked, 1);
  const azura = judge({ misc_soulgem_azura: [{ n: 1 }] }, { misc_soulgem_azura: [{ n: 1, soul: 'dremora' }] }, { misc_soulgem_azura: 1 });
  assert.deepEqual(azura.states['misc_soulgem_azura'], [{ n: 1 }], 'a soul spent (worse) stands');
  assert.equal(azura.unbelieved.length, 0);
});

test('judgeStaleStates: wear stands, a repair needs a tool use or a smith', () => {
  const rec = { iron_longsword: [{ n: 1, condition: 37 }], iron_dagger: [{ n: 1, condition: 10 }] };
  const counts = { iron_longsword: 1, iron_dagger: 1 };
  const worn = judge({ iron_longsword: [{ n: 1, condition: 30 }], iron_dagger: [{ n: 1, condition: 10 }] }, rec, counts);
  assert.equal(worn.states['iron_longsword']![0]!.condition, 30, 'wear lands');
  assert.equal(worn.unbelieved.length, 0);
  const free = judge({ iron_longsword: [{ n: 1, condition: 400 }], iron_dagger: [{ n: 1 }] }, rec, counts);
  assert.equal(free.states['iron_longsword']![0]!.condition, 37, 'a repair with no cause keeps the record\'s wear');
  assert.equal(free.states['iron_dagger']![0]!.condition, 10, 'a condition left out (full) is a repair too');
  assert.equal(free.unbelieved.filter((u) => u.field === 'condition').length, 2);
  const oneUse = judge({ iron_longsword: [{ n: 1, condition: 400 }], iron_dagger: [{ n: 1, condition: 90 }] }, rec, counts, { repairs: 1 });
  assert.deepEqual([oneUse.states['iron_longsword']![0]!.condition, oneUse.states['iron_dagger']![0]!.condition], [400, 10],
    'one hammer use repairs one stack');
  const smith = judge({ iron_longsword: [{ n: 1, condition: 400 }], iron_dagger: [{ n: 1, condition: 90 }] }, rec, counts, { repairs: Infinity });
  assert.deepEqual([smith.states['iron_longsword']![0]!.condition, smith.states['iron_dagger']![0]!.condition], [400, 90], 'a smith repairs all');
});

test('judgeStaleStates: charge spent stands, a refill is the natural recharge unless a filled gem was used', () => {
  const rec = { ring: [{ n: 1, charge: 40 }] };
  assert.equal(judge({ ring: [{ n: 1, charge: 12 }] }, rec, { ring: 1 }).states['ring']![0]!.charge, 12, 'a cast from the ring lands');
  const clipped = judge({ ring: [{ n: 1, charge: 500 }] }, rec, { ring: 1 }, { naturalCharge: 6 });
  assert.equal(clipped.states['ring']![0]!.charge, 46, 'a refill past the natural recharge is clipped to it');
  assert.equal(clipped.unbelieved[0]?.field, 'charge');
  const natural = judge({ ring: [{ n: 1, charge: 45 }] }, rec, { ring: 1 }, { naturalCharge: 6 });
  assert.equal(natural.states['ring']![0]!.charge, 45, 'the natural recharge lands');
  assert.equal(natural.unbelieved.length, 0);
  const full = judge({ ring: [{ n: 1 }] }, rec, { ring: 1 }, { naturalCharge: 100 }, { max: () => ({ ch: 120 }) });
  assert.equal(full.states['ring']![0]!.charge, undefined, 'recharged to full by time');
  const gem = judge({ ring: [{ n: 1, charge: 500 }] }, rec, { ring: 1 }, { recharges: 1 });
  assert.equal(gem.states['ring']![0]!.charge, 500, 'a soul-gem recharge lands');
});

test('judgeStaleStates: stacks are paired by state, not position; new stacks are new items', () => {
  const rec = { [GEM]: [{ n: 1, soul: 'scamp' }, { n: 1 }], sword: [{ n: 1, condition: 10 }, { n: 1, condition: 300 }] };
  const moved = judge({ [GEM]: [{ n: 1 }, { n: 1, soul: 'scamp' }], sword: [{ n: 1, condition: 300 }, { n: 1, condition: 10 }] }, rec, { [GEM]: 2, sword: 2 });
  assert.deepEqual(moved.states[GEM]!.map((s) => s.soul), [undefined, 'scamp'], 'a reordered pack loses no soul');
  assert.deepEqual(moved.states['sword']!.map((s) => s.condition), [300, 10]);
  assert.equal(moved.unbelieved.length, 0, 'and is no anomaly');
  const bought = judge({ sword: [{ n: 1, condition: 10 }, { n: 1, condition: 300 }, { n: 1, condition: 900 }] }, { sword: rec.sword }, { sword: 3 });
  assert.equal(bought.states['sword']![2]!.condition, 900, 'a stack the pack gained is judged as a new item');
  const forged = judge({ sword: [{ n: 1, condition: 10 }, { n: 1, condition: 900 }] }, { sword: [{ n: 1, condition: 10 }] }, { sword: 1 });
  assert.equal(forged.states['sword']![1]!.condition, 10, 'a stack the count does not explain is judged against the record\'s worst');
  const kept = judge({}, { sword: rec.sword }, { sword: 2 });
  assert.deepEqual(kept.states['sword'], rec.sword, 'a held record the claim leaves out keeps its states (not pristine)');
  assert.equal(judge({}, { sword: rec.sword }, {}).states['sword'], undefined, 'a record that left the pack drops its states');
  const peerNewer = judge({ [GEM]: [{ n: 1 }, { n: 1 }] }, rec, { [GEM]: 2 }, {}, { stalePeer: (_r, i) => i === 0 });
  assert.deepEqual(peerNewer.states[GEM]!.map((s) => s.soul).filter(Boolean), ['scamp'],
    'a stack the peer changed after the client\'s snapshot keeps the record (the trap the client has not applied yet)');
});

// OT3-1063 finding 542: one used out of a stack of new ones (the engine splits it off) was a claimed stack
// the record had no partner for, with no growth to explain it: judged against the record's WORST
// stack, so a fresh pick took over the old one's wear (live 2026-12-21: pick_journeyman_01 24->13).
test('judgeStaleStates: one used out of a stack is a piece of that stack, not the worst one the pack holds', () => {
  const PICK = 'pick_journeyman_01';
  const rec: States = { [PICK]: [{ n: 1, condition: 13, own: true }, { n: 5, own: true }] };
  for (const mode of ['fresh', 'stale'] as const) {
    const used = judge({ [PICK]: [{ n: 1, condition: 13, own: true }, { n: 1, condition: 24, own: true }, { n: 4, own: true }] }, rec, { [PICK]: 6 }, {}, { mode });
    assert.deepEqual(used.states[PICK]!.map((s) => s.condition), [13, 24, undefined], `${mode}: the new pick lost one use, not twelve`);
    assert.equal(used.unbelieved.length, 0, `${mode}: and is no anomaly`);
    const ring = judge({ ring: [{ n: 1, charge: 4 }, { n: 1, charge: 90 }, { n: 1 }] }, { ring: [{ n: 1, charge: 4 }, { n: 2 }] }, { ring: 3 }, {}, { mode });
    assert.deepEqual(ring.states['ring']!.map((s) => s.charge), [4, 90, undefined], `${mode}: the same for a ring's charge`);
  }
  // What it must not open: only the units the record's stack still has over, at that stack's state.
  const worn = judge({ sword: [{ n: 1, condition: 10 }, { n: 1, condition: 50 }, { n: 1, condition: 900 }] }, { sword: [{ n: 2, condition: 50 }, { n: 1, condition: 10 }] }, { sword: 3 });
  assert.deepEqual(worn.states['sword']!.map((s) => s.condition), [10, 50, 50], 'a piece of a worn stack is as worn as the stack');
  assert.equal(worn.unbelieved.length, 1, 'and the raise is counted');
  const many = judge({ sword: [{ n: 1 }, { n: 1, condition: 900 }, { n: 1, condition: 800 }] }, { sword: [{ n: 1, condition: 10 }, { n: 1 }] }, { sword: 2 });
  assert.equal(many.states['sword']!.filter((s) => (s.condition ?? Infinity) > 10).length, 1, 'no more fresh ones than the record holds');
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
  const welcome = await a.joinAsNew('Holder');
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
  return { server, peer, a, charId, scrape };
}

const ITEMS = [{ id: 'iron_longsword', n: 1 }, { id: 'expensive_ring_01', n: 1 }, { id: GEM, n: 1 }];
const REPORTED: States = { iron_longsword: [{ n: 1, condition: 37 }], expensive_ring_01: [{ n: 1, charge: 40 }], [GEM]: [{ n: 1 }] };

/** A drives, declares its pack, the peer reports the avatar; then A's input stops and the report
 *  goes stale (backdated past the 5 s window instead of waiting it out). */
async function staleAfterReport(server: RunningServer, peer: TestClient, a: TestClient, items = ITEMS, reported = REPORTED): Promise<void> {
  let seq = 0;
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  a.sendInput({ move: 1 }, ++seq);
  try {
    a.sendEvent('PlayerInventory', { items });
    await new Promise((r) => setTimeout(r, 150));
    a.inbox.events.length = 0;
    peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: reported }] });
    await a.waitEvent('SelfItemStates');
  } finally { clearInterval(timer); }
  const p = server.roster.get(a.playerId)!;
  p.peerItemStatesAt = Date.now() - 6_000;
  p.lastInputAt = Date.now() - 6_000;
}

/** A declares; the record's states once the server has read it (the simulator hears of it only when its body has something else: finding 2030). */
async function declare(server: RunningServer, peer: TestClient, a: TestClient, charId: string, items: { id: string; n: number }[], itemStates: States): Promise<States> {
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items, itemStates });
  const read = new Promise((r) => a.ws.once('pong', r)); // the line is in order
  a.ws.ping();
  await read;
  return structuredClone(server.playerStore.getCached(charId)?.itemStates ?? {});
}

test('a client whose peer report went stale is not believed on a soul, a repair or a refill, and is counted (OT3-968)', async (t) => {
  const { server, peer, a, charId, scrape } = await world(t);
  await staleAfterReport(server, peer, a);
  const keptSoul = await scrape('opentes3_item_state_stale_total', 'kept_soul');
  const got = await declare(server, peer, a, charId, ITEMS, {
    iron_longsword: [{ n: 1, condition: 400 }], expensive_ring_01: [{ n: 1, charge: 5000 }], [GEM]: [{ n: 1, soul: 'golden saint' }],
  });
  assert.equal(got[GEM]?.[0]?.soul, undefined, 'the forged soul is not on the record');
  assert.equal(got['iron_longsword']?.[0]?.condition, 37, 'the free repair is not on the record');
  const charge = got['expensive_ring_01']?.[0]?.charge ?? Infinity;
  assert.ok(charge >= 40 && charge < 100, `the refill is clipped to the natural recharge (got ${charge})`);
  assert.equal(await scrape('opentes3_item_state_stale_total', 'kept_soul'), keptSoul + 1, 'counted');
  // The same claim again (the engine still shows it) is one anomaly, not one per declaration.
  await declare(server, peer, a, charId, ITEMS, { iron_longsword: [{ n: 1, condition: 400 }], expensive_ring_01: [{ n: 1, charge: 5000 }], [GEM]: [{ n: 1, soul: 'golden saint' }] });
  assert.equal(await scrape('opentes3_item_state_stale_total', 'kept_soul'), keptSoul + 1, 'counted once');
});

test('a stale-report client cannot drop a soul its record does not hold either (OT3-968, OT3-965)', async (t) => {
  const { server, peer, a } = await world(t);
  await staleAfterReport(server, peer, a);
  a.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: GEM, cellKey: '0,0', x: 1, y: 2, z: 3, rotZ: 0, count: 1, fromInventory: true, state: { soul: 'golden saint' } });
  const ack = (await a.waitEvent('ObjectSpawnAck', (v) => (v as { tempId?: number }).tempId === 1)).value as { netId: number };
  const placed = (await a.waitEvent('ObjectPlace', (v) => (v as { netId?: number }).netId === ack.netId)).value as { state?: { soul?: string } };
  assert.equal(placed.state?.soul, undefined, 'the placement holds no soul the record does not');
});

test('an honest player whose peer report is late loses nothing: wear, casts, a hammer repair, a gem recharge, a pickup, a rest (OT3-968)', async (t) => {
  const { server, peer, a, charId, scrape } = await world(t);
  const items = [...ITEMS, { id: 'misc_soulgem_grand', n: 1 }, { id: 'repair_prongs', n: 1 }, { id: 'iron_dagger', n: 1 }];
  const reported: States = { ...REPORTED, misc_soulgem_grand: [{ n: 1, soul: 'atronach_flame' }], repair_prongs: [{ n: 1, condition: 25, own: true }],
    iron_dagger: [{ n: 1, condition: 50 }] };
  // The tool's kind tag rides the client's claim (identity.lua `t`): declared once while fresh.
  await staleAfterReport(server, peer, a, items, reported);
  const keptBefore = (await scrape('opentes3_item_state_stale_total', 'kept_condition')) + (await scrape('opentes3_item_state_stale_total', 'kept_charge'))
    + (await scrape('opentes3_item_state_stale_total', 'kept_soul'));
  // 1. wear on the sword and a cast from the ring
  let got = await declare(server, peer, a, charId, items, {
    iron_longsword: [{ n: 1, condition: 30 }], expensive_ring_01: [{ n: 1, charge: 10 }], [GEM]: [{ n: 1 }],
    misc_soulgem_grand: [{ n: 1, soul: 'atronach_flame' }], repair_prongs: [{ n: 1, condition: 25, own: true, t: 'Repair' } as ItemStateDoc],
    iron_dagger: [{ n: 1, condition: 50 }],
  });
  assert.equal(got['iron_longsword']?.[0]?.condition, 30, 'wear lands');
  assert.equal(got['expensive_ring_01']?.[0]?.charge, 10, 'a cast lands');
  // 2. a hammer use repairs the dagger: the prongs lose a use in the same snapshot.
  got = await declare(server, peer, a, charId, items, {
    iron_longsword: [{ n: 1, condition: 30 }], expensive_ring_01: [{ n: 1, charge: 10 }], [GEM]: [{ n: 1 }],
    misc_soulgem_grand: [{ n: 1, soul: 'atronach_flame' }], repair_prongs: [{ n: 1, condition: 24, own: true, t: 'Repair' } as ItemStateDoc],
    iron_dagger: [{ n: 1, condition: 200 }],
  });
  assert.equal(got['iron_dagger']?.[0]?.condition, 200, 'the repair lands');
  assert.equal(got['repair_prongs']?.[0]?.condition, 24);
  // 3. the grand gem recharges the ring (the gem is used up).
  const noGrand = items.filter((i) => i.id !== 'misc_soulgem_grand');
  got = await declare(server, peer, a, charId, noGrand, {
    iron_longsword: [{ n: 1, condition: 30 }], expensive_ring_01: [{ n: 1, charge: 900 }], [GEM]: [{ n: 1 }],
    repair_prongs: [{ n: 1, condition: 24, own: true, t: 'Repair' } as ItemStateDoc], iron_dagger: [{ n: 1, condition: 200 }],
  });
  assert.equal(got['expensive_ring_01']?.[0]?.charge, 900, 'the soul-gem recharge lands');
  // 4. a rest: 8 hours on the engine recharge the ring past what wall time explains.
  const before = server.roster.get(a.playerId)!.restHoursTotal ?? 0;
  a.sendEvent('WorldTimeRequest', { reason: 'rest', advanceHours: 8 });
  await a.waitUntil(() => (server.roster.get(a.playerId)!.restHoursTotal ?? 0) >= before + 8, 'the rest is noted', 3_000);
  got = await declare(server, peer, a, charId, noGrand, {
    iron_longsword: [{ n: 1, condition: 30 }], expensive_ring_01: [{ n: 1, charge: 940 }], [GEM]: [{ n: 1 }],
    repair_prongs: [{ n: 1, condition: 24, own: true, t: 'Repair' } as ItemStateDoc], iron_dagger: [{ n: 1, condition: 200 }],
  });
  assert.equal(got['expensive_ring_01']?.[0]?.charge, 940, 'the recharge over the rested hours lands');
  // 5. a filled gem picked up from the world: its soul reaches the record.
  server.roster.get(a.playerId)!.pickedSouls = [{ id: GEM, soul: 'scamp', at: Date.now() }];
  got = await declare(server, peer, a, charId, noGrand, {
    iron_longsword: [{ n: 1, condition: 30 }], expensive_ring_01: [{ n: 1, charge: 940 }], [GEM]: [{ n: 1, soul: 'scamp' }],
    repair_prongs: [{ n: 1, condition: 24, own: true, t: 'Repair' } as ItemStateDoc], iron_dagger: [{ n: 1, condition: 200 }],
  });
  assert.equal(got[GEM]?.[0]?.soul, 'scamp', 'the picked-up soul lands');
  const keptAfter = (await scrape('opentes3_item_state_stale_total', 'kept_condition')) + (await scrape('opentes3_item_state_stale_total', 'kept_charge'))
    + (await scrape('opentes3_item_state_stale_total', 'kept_soul'));
  assert.equal(keptAfter, keptBefore, 'nothing an honest player did was counted');
});

test('a late peer report still lands its soul, and a client snapshot older than it does not empty the gem (OT3-968)', async (t) => {
  const { server, peer, a, charId } = await world(t);
  await staleAfterReport(server, peer, a);
  // The peer comes back (a restart, a cell transfer): its report after the gap still merges.
  let seq = 100;
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  a.sendInput({ move: 1 }, ++seq);
  await new Promise((r) => setTimeout(r, 50));
  a.inbox.events.length = 0;
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: { ...REPORTED, [GEM]: [{ n: 1, soul: 'scamp' }] } }] });
  const self = (await a.waitEvent('SelfItemStates')).value as { seq?: number; itemStates?: States };
  assert.equal(self.itemStates?.[GEM]?.[0]?.soul, 'scamp', 'the late report reaches the owner');
  assert.equal(server.playerStore.getCached(charId)?.itemStates?.[GEM]?.[0]?.soul, 'scamp', 'and the record');
  // The report goes stale again before the client applied it; its snapshot (statesSeen older than
  // the report's seq) still shows the empty gem. The record keeps the soul.
  clearInterval(timer);
  const p = server.roster.get(a.playerId)!;
  p.peerItemStatesAt = Date.now() - 6_000;
  p.lastInputAt = Date.now() - 6_000;
  a.sendEvent('PlayerInventory', { items: ITEMS, itemStates: REPORTED, statesSeen: Math.max(0, (self.seq ?? 1) - 1) });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(server.playerStore.getCached(charId)?.itemStates?.[GEM]?.[0]?.soul, 'scamp', 'the soul the client has not seen yet is not lost');
});

test('a fresh pick used out of its stack keeps its uses on the record (finding 542)', async (t) => {
  const { server, peer, a, charId, scrape } = await world(t);
  const PICK = 'pick_journeyman_01';
  const items = [{ id: PICK, n: 6 }];
  await staleAfterReport(server, peer, a, items, { [PICK]: [{ n: 1, condition: 13, own: true }, { n: 5 }] });
  const kept = await scrape('opentes3_item_state_stale_total', 'kept_condition');
  const got = await declare(server, peer, a, charId, items, {
    [PICK]: [{ n: 1, condition: 13, own: true }, { n: 1, condition: 24, own: true }, { n: 4 }] });
  assert.deepEqual(got[PICK]?.map((s) => s.condition), [13, 24, undefined], JSON.stringify(got[PICK]));
  assert.equal(await scrape('opentes3_item_state_stale_total', 'kept_condition'), kept, 'not counted');
});
