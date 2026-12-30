// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Phase 4D: inventory keeps the peer's avatar current in BOTH directions.
//   owner -> avatar: a PlayerInventory snapshot forwards a refreshed AvatarState to the peer,
//                    so a weapon picked up mid-session is in the avatar's hands for 4C.
//   avatar -> owner: the peer reports wear/charge/soul (AvatarItemStatesBatch); the server
//                    owns doc.itemStates while the player is driving and hands the owner
//                    MP_SelfItemStates. One-writer: the client's own itemStates are ignored
//                    while peer reports are fresh -- COUNTS still land.

import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';

async function world(t: { after(fn: () => unknown): void }) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const welcome = await a.joinAsNew('Wielder');
  a.playerId = welcome['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  return { server, peer, a };
}

// OT3-968: a soul reaches the record from the peer (the trap) or a credited pickup, never from
// the client's word, with or without a fresh peer report. A test that starts from a filled gem
// puts it on the record the way the server would have.
type Seed = { inventory: { id: string; n: number }[]; itemStates: Record<string, { n?: number; condition?: number; charge?: number; soul?: string }[]> };
function seed(server: RunningServer, playerId: number, s: Seed): void {
  server.playerStore.update(server.roster.get(playerId)!.charId, (d) => { d.inventory = structuredClone(s.inventory); d.itemStates = structuredClone(s.itemStates); });
}

function drive(t: { after(fn: () => unknown): void }, c: TestClient) {
  let seq = 0;
  c.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => c.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
}

/** Finding 1700: a page is not told what its last declaration already says; the record is where that figure is kept. */
const quiet = (id: string) => (v: unknown) => { const st = (v as { itemStates?: Record<string, unknown> })?.itemStates; return st !== undefined && !(id in st); };
const kept1700 = (server: { roster: { get(id: number): { charId: string } | undefined }; playerStore: { getCached(c: string): { itemStates?: Record<string, { n?: number; condition?: number; charge?: number; soul?: string }[]> } | undefined } },
  playerId: number, id: string) => server.playerStore.getCached(server.roster.get(playerId)!.charId)?.itemStates?.[id];

test('a PlayerInventory snapshot forwards a refreshed AvatarState to the peer', async (t) => {
  const { peer, a } = await world(t);
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron_longsword', n: 1 }, { id: 'gold_001', n: 12 }] });
  const st = await peer.waitEvent('AvatarState',
    (v) => (v as { id?: number })?.id === a.playerId);
  const body = st.value as { inventory?: { id: string; n: number }[] };
  assert.ok(body.inventory?.some((i) => i.id === 'iron_longsword'),
    'the avatar copy must carry the weapon the owner now holds');
});

test('the peer\'s item-state report lands in the doc and reaches the owner', async (t) => {
  const { peer, a } = await world(t);
  drive(t, a);
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron_longsword', n: 1 }] });
  await new Promise((r) => setTimeout(r, 150));
  peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { iron_longsword: [{ condition: 37 }] } }],
  });
  const got = await a.waitEvent('SelfItemStates',
    (v) => Boolean((v as { itemStates?: Record<string, { condition?: number }[]> })?.itemStates?.iron_longsword));
  const states = (got.value as { itemStates: Record<string, { condition?: number }[]> }).itemStates;
  assert.equal(states.iron_longsword?.[0]?.condition, 37, 'the worn condition must reach the owner');
});

test("while peer states are fresh the client's states merge per field: repairs and spends land, wear stays the peer's", async (t) => {
  const { peer, a } = await world(t);
  drive(t, a);
  // OT3-973: the hammer the repair below is made with (its uses: an `own` Repair stack).
  // OT3-990: the ring and the gem are in the pack before the peer reports them (a report of a
  // record the doc does not list is not merged: the avatar's items come from the doc).
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron_longsword', n: 1 }, { id: 'repair_prongs', n: 1 }, { id: 'ring_of_fire', n: 1 }, { id: 'misc_soulgem_common', n: 1 }],
    itemStates: { repair_prongs: [{ n: 1, condition: 25, own: true, t: 'Repair' }] } });
  await new Promise((r) => setTimeout(r, 150));
  const reporter = setInterval(() => peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { iron_longsword: [{ condition: 37 }] } }],
  }), 200);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfItemStates');

  // The client repairs the sword (condition UP: the client alone swings hammers -- one use of
  // the prongs in the same snapshot, the cause the server sees, OT3-973), spends the
  // charge of a ring (charge DOWN: the client alone casts from items), claims a soul in the
  // gem it carries (the peer alone fills gems -- the kill resolves there), and a new stack of
  // gold. Repair and spend must land; the soul must not; the count is the client's as before.
  clearInterval(reporter);
  peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: {
      iron_longsword: [{ condition: 37 }], ring_of_fire: [{ charge: 100 }], misc_soulgem_common: [{}],
    } }],
  });
  await a.waitEvent('SelfItemStates', (v) => Boolean((v as { itemStates?: Record<string, unknown> })?.itemStates?.ring_of_fire));
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', {
    items: [{ id: 'iron_longsword', n: 1 }, { id: 'repair_prongs', n: 1 }, { id: 'ring_of_fire', n: 1 }, { id: 'misc_soulgem_common', n: 1 }, { id: 'gold_001', n: 40 }],
    itemStates: {
      iron_longsword: [{ condition: 999 }], ring_of_fire: [{ charge: 10 }], misc_soulgem_common: [{ soul: 'golden_saint' }],
      repair_prongs: [{ n: 1, condition: 24, own: true, t: 'Repair' }],
    },
  });
  const st = await peer.waitEvent('AvatarState',
    (v) => (v as { id?: number })?.id === a.playerId
      && Boolean((v as { inventory?: { id: string }[] }).inventory?.some((i) => i.id === 'gold_001')));
  const body = st.value as { itemStates?: Record<string, { condition?: number; charge?: number; soul?: string }[]> };
  assert.equal(body.itemStates?.iron_longsword?.[0]?.condition, 999,
    'a repair happens only on the client and must reach the avatar, or hammers do nothing');
  assert.equal(body.itemStates?.ring_of_fire?.[0]?.charge, 10,
    'a cast from an item spends charge only on the client and must reach the avatar, or it is free');
  assert.equal(body.itemStates?.misc_soulgem_common?.[0]?.soul, undefined,
    "the soul is the peer's: the trap resolves where the kill happens");

  // ...and wear reported by the peer afterwards still lowers it: the peer may hurt.
  peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { iron_longsword: [{ condition: 900 }] } }],
  });
  const worn = await a.waitEvent('SelfItemStates',
    (v) => (v as { itemStates?: Record<string, { condition?: number }[]> })?.itemStates?.iron_longsword?.[0]?.condition === 900);
  assert.ok(worn, "the peer's wear report must still land after a repair");
});

test('an idle (non-driving) player\'s states are not overwritten by the peer', async (t) => {
  const { peer, a } = await world(t);
  a.sendEvent('PlayerInventory', {
    items: [{ id: 'iron_longsword', n: 1 }],
    itemStates: { iron_longsword: [{ condition: 500 }] },
  });
  await new Promise((r) => setTimeout(r, 150));
  peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { iron_longsword: [{ condition: 1 }] } }],
  });
  const got = await Promise.race([
    a.waitEvent('SelfItemStates').then(() => true),
    new Promise<false>((r) => setTimeout(() => r(false), 800)),
  ]);
  assert.equal(got, false, 'a player the input tier is not serving keeps their own states');
});

test('a CLIENT sending AvatarItemStatesBatch is ignored', async (t) => {
  const { server, a } = await world(t);
  drive(t, a);
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Forger');
  await b.waitEvent('PlayerList');
  b.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { iron_longsword: [{ condition: 0 }] } }],
  });
  const got = await Promise.race([
    a.waitEvent('SelfItemStates').then(() => true),
    new Promise<false>((r) => setTimeout(() => r(false), 800)),
  ]);
  assert.equal(got, false, 'only the world peer may author avatar item states');
});

test("the peer's report merges per field: a charge the client spent is not refunded, a drain still lands (backlog 163)", async (t) => {
  const { server, peer, a } = await world(t);
  drive(t, a);
  a.sendEvent('PlayerInventory', { items: [{ id: 'ring_of_fire', n: 1 }] });
  await new Promise((r) => setTimeout(r, 150));
  peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { ring_of_fire: [{ charge: 100 }] } }],
  });
  await a.waitEvent('SelfItemStates', (v) => Boolean((v as { itemStates?: Record<string, unknown> })?.itemStates?.ring_of_fire));
  // The client casts from the ring: charge 60 in the doc.
  a.sendEvent('PlayerInventory', { items: [{ id: 'ring_of_fire', n: 1 }], itemStates: { ring_of_fire: [{ charge: 60 }] } });
  await new Promise((r) => setTimeout(r, 150));
  // The avatar has not applied the spend yet and reports the old 100: NOT a refund.
  peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { ring_of_fire: [{ charge: 100 }] } }],
  });
  await a.waitEvent('SelfItemStates', quiet('ring_of_fire'));
  assert.equal(kept1700(server, a.playerId, 'ring_of_fire')?.[0]?.charge, 60,
    'the peer reporting the pre-cast charge must not refund the spend');
  // A cast-on-strike drain on the avatar: 40 lands.
  peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { ring_of_fire: [{ charge: 40 }] } }],
  });
  const drained = await a.waitEvent('SelfItemStates',
    (v) => (v as { itemStates?: Record<string, { charge?: number }[]> })?.itemStates?.ring_of_fire?.[0]?.charge === 40);
  assert.ok(drained, "the peer's drain must still lower the charge");
});

test("an `own` record (lockpick, torch) keeps the client's condition under a fresh peer report (backlog 233)", async (t) => {
  const { server, peer, a } = await world(t);
  drive(t, a);
  a.sendEvent('PlayerInventory', { items: [{ id: 'pick_apprentice', n: 1 }] });
  await new Promise((r) => setTimeout(r, 150));
  peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { pick_apprentice: [{ n: 1, condition: 25 }] } }],
  });
  await a.waitEvent('SelfItemStates', (v) => Boolean((v as { itemStates?: Record<string, unknown> })?.itemStates?.pick_apprentice));
  // The client used the pick: 10 uses left. The avatar never picks a lock, so its copy still
  // says 25 -- the raise-only rule refused the drop and the next report refilled it.
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', {
    items: [{ id: 'pick_apprentice', n: 1 }],
    itemStates: { pick_apprentice: [{ n: 1, condition: 10, own: true, t: 'Lockpick' }] },
  });
  const st = await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId);
  const body = st.value as { itemStates?: Record<string, { condition?: number; own?: boolean }[]> };
  assert.equal(body.itemStates?.pick_apprentice?.[0]?.condition, 10, 'the spent use must land, not be raise-only');
  assert.equal(body.itemStates?.pick_apprentice?.[0]?.own, true, 'the tag persists in the doc');
  peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { pick_apprentice: [{ n: 1, condition: 25 }] } }],
  });
  await a.waitEvent('SelfItemStates', quiet('pick_apprentice'));
  assert.equal(kept1700(server, a.playerId, 'pick_apprentice')?.[0]?.condition, 10,
    "the peer's untouched copy must not refill the pick");
});

test('item-state entries are per stack with n: a bare {n} keeps the positions and round-trips (backlog 234)', async (t) => {
  const { server, peer, a } = await world(t);
  drive(t, a);
  peer.inbox.events.length = 0;
  // Three common gems: one stack of 1 holding a soul, one stateless stack of 2.
  seed(server, a.playerId, { inventory: [{ id: 'misc_soulgem_common', n: 3 }], itemStates: { misc_soulgem_common: [{ n: 1, soul: 'scamp' }, { n: 2 }] } });
  a.sendEvent('PlayerInventory', {
    items: [{ id: 'misc_soulgem_common', n: 3 }],
    itemStates: { misc_soulgem_common: [{ n: 1, soul: 'scamp' }, { n: 2 }] },
  });
  const st = await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId);
  const body = st.value as { itemStates?: Record<string, { n?: number; soul?: string }[]> };
  assert.deepEqual(body.itemStates?.misc_soulgem_common, [{ n: 1, soul: 'scamp' }, { n: 2 }],
    'the stateless stack must survive as {n} so the filled gem stays at its position');
  // The peer's report of the same layout merges positionally and reaches the owner intact.
  peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { misc_soulgem_common: [{ n: 1, soul: 'scamp' }, { n: 2 }] } }],
  });
  await a.waitEvent('SelfItemStates', quiet('misc_soulgem_common'));
  assert.deepEqual(kept1700(server, a.playerId, 'misc_soulgem_common'),
    [{ n: 1, soul: 'scamp' }, { n: 2 }]);
});

// Backlog 340: `own` was a client-declared flag that made ANY gear wear-proof. It is honoured
// only with a Lockpick/Probe/Repair/Light type tag; a katana tagged own still wears.
test("an `own` tag on a weapon is ignored: the peer's wear still lands (backlog 340)", async (t) => {
  const { peer, a } = await world(t);
  drive(t, a);
  a.sendEvent('PlayerInventory', {
    items: [{ id: 'daedric_dai_katana', n: 1 }],
    itemStates: { daedric_dai_katana: [{ n: 1, condition: 1000, own: true, t: 'Weapon' }] },
  });
  const st = await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId);
  const body = st.value as { itemStates?: Record<string, { own?: boolean }[]> };
  assert.equal(body.itemStates?.daedric_dai_katana?.[0]?.own, undefined, 'own is not honoured for a weapon');
  peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { daedric_dai_katana: [{ n: 1, condition: 900 }] } }],
  });
  const worn = await a.waitEvent('SelfItemStates', (v) => Boolean((v as { itemStates?: Record<string, unknown> })?.itemStates?.daedric_dai_katana));
  assert.equal((worn.value as { itemStates: Record<string, { condition?: number }[]> }).itemStates.daedric_dai_katana?.[0]?.condition, 900,
    'the katana is not wear-proof');
});

// Backlog 507: a bucket is the AVATAR's stack layout, and the owner's client applies it by
// splitting its own stacks. While the avatar holds a different number of a record than the
// owner (it is still catching up), that layout describes a different pack -- applying it moved
// the player's real count, and the thrashing counts left an avatar over-encumbered after a drop
// (s151). Such a record is held back from the owner AND from the doc until the counts agree; a
// record whose counts agree still flows in the same report.
test('a report whose stacks count a different number than the owner holds does not reach the owner or the doc (backlog 507)', async (t) => {
  const { peer, a } = await world(t);
  drive(t, a);
  a.sendEvent('PlayerInventory', {
    items: [{ id: 'iron_cuirass', n: 5 }, { id: 'iron_longsword', n: 1 }],
    itemStates: { iron_cuirass: [{ n: 5, condition: 400 }] },
  });
  await new Promise((r) => setTimeout(r, 150));
  // The avatar holds NINE cuirasses in three stacks while the owner holds five; its sword agrees.
  peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: {
      iron_cuirass: [{ n: 3, condition: 100 }, { n: 4 }, { n: 2, condition: 50 }],
      iron_longsword: [{ n: 1, condition: 37 }],
    } }],
  });
  const got = await a.waitEvent('SelfItemStates',
    (v) => Boolean((v as { itemStates?: Record<string, unknown> })?.itemStates?.iron_longsword));
  const states = (got.value as { itemStates: Record<string, { n?: number; condition?: number }[]> }).itemStates;
  assert.equal(states.iron_longsword?.[0]?.condition, 37, 'a record whose counts agree still reaches the owner');
  assert.equal(states.iron_cuirass, undefined,
    "the avatar's nine-cuirass layout must not be applied to an owner holding five");

  // The doc keeps the owner's own layout for the held-back record: the next AvatarState carries it.
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron_cuirass', n: 5 }, { id: 'iron_longsword', n: 1 }, { id: 'gold_001', n: 3 }] });
  const st = await peer.waitEvent('AvatarState',
    (v) => (v as { id?: number })?.id === a.playerId
      && Boolean((v as { inventory?: { id: string }[] }).inventory?.some((i) => i.id === 'gold_001')));
  const doc = (st.value as { itemStates?: Record<string, { n?: number; condition?: number }[]> }).itemStates;
  assert.deepEqual(doc?.iron_cuirass, [{ n: 5, condition: 400 }], "the avatar's layout must not overwrite the doc's");

  // Once the avatar holds the same five, its layout is the owner's and it lands.
  peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { iron_cuirass: [{ n: 4 }, { n: 1, condition: 90 }] } }],
  });
  const agreed = await a.waitEvent('SelfItemStates',
    (v) => Boolean((v as { itemStates?: Record<string, unknown> })?.itemStates?.iron_cuirass));
  const cu = (agreed.value as { itemStates: Record<string, { n?: number; condition?: number }[]> }).itemStates.iron_cuirass;
  assert.equal(cu?.[1]?.condition, 90, 'a layout that counts the same five reaches the owner');
});

// OT3-278: EACH SIDE'S OLDER REPORT MUST NOT UNDO THE OTHER'S NEWER CHANGE. Every change the
// record takes is stamped (client `v`, peer `pv`); the peer says which client stamp its body has
// applied (vSeen), the client which SelfItemStates it has applied (statesSeen).
type States = Record<string, { n?: number; condition?: number; charge?: number }[]>;
type AvBody = { id?: number; itemStates?: States; itemStatesV?: Record<string, number[]>; inventory?: { id: string }[] };
// OT3-973: a repair is taken on a cause the server saw -- here a use of the prongs (an `own`
// Repair stack whose uses fall in the same snapshot).
const PRONGS = { id: 'repair_prongs', n: 1 };
const prongs = (uses: number) => ({ n: 1, condition: uses, own: true, t: 'Repair' });

test('AvatarState stamps a client change (repair) and not the echo of the peer\'s own report (OT3-278)', async (t) => {
  const { peer, a } = await world(t);
  drive(t, a);
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron_longsword', n: 1 }, PRONGS], itemStates: { iron_longsword: [{ n: 1, condition: 100 }], repair_prongs: [prongs(25)] } });
  const first = await peer.waitEvent('AvatarState', (v) => (v as AvBody).id === a.playerId);
  const v0 = (first.value as AvBody).itemStatesV?.iron_longsword?.[0] ?? 0;
  assert.ok(v0 > 0, 'a newly acquired stack with a state is a client change the peer must apply');
  // The peer wears it to 80 and reports, having applied v0.
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, vSeen: v0, itemStates: { iron_longsword: [{ n: 1, condition: 80 }] } }] });
  const sis = await a.waitEvent('SelfItemStates', (v) => (v as { itemStates?: States }).itemStates?.iron_longsword?.[0]?.condition === 80);
  const seq = (sis.value as { seq?: number }).seq;
  assert.ok(typeof seq === 'number' && seq > v0, `SelfItemStates carries the stamp counter (${seq})`);
  // The client echoes the worn figure (no change of its own) with a new stack of gold.
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron_longsword', n: 1 }, { id: 'gold_001', n: 5 }, PRONGS],
    itemStates: { iron_longsword: [{ n: 1, condition: 80 }], repair_prongs: [prongs(25)] }, statesSeen: seq });
  const echo = await peer.waitEvent('AvatarState', (v) => Boolean((v as AvBody).inventory?.some((i) => i.id === 'gold_001')));
  assert.equal((echo.value as AvBody).itemStatesV?.iron_longsword?.[0] ?? 0, v0,
    "the peer's own wear coming back through the record is no client change: the body keeps its newer wear");
  // The client repairs to 95 (one use of the prongs: the cause, OT3-973).
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron_longsword', n: 1 }, { id: 'gold_001', n: 5 }, PRONGS],
    itemStates: { iron_longsword: [{ n: 1, condition: 95 }], repair_prongs: [prongs(24)] }, statesSeen: seq });
  const rep = await peer.waitEvent('AvatarState', (v) => (v as AvBody).itemStates?.iron_longsword?.[0]?.condition === 95);
  assert.ok(((rep.value as AvBody).itemStatesV?.iron_longsword?.[0] ?? 0) > v0, 'a repair carries a newer stamp');
});

test("a peer report older than the client's repair does not clip it; one that has applied it lowers it (OT3-278)", async (t) => {
  const { server, peer, a } = await world(t);
  drive(t, a);
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron_longsword', n: 1 }, PRONGS], itemStates: { iron_longsword: [{ n: 1, condition: 100 }], repair_prongs: [prongs(25)] } });
  const st0 = await peer.waitEvent('AvatarState', (v) => (v as AvBody).id === a.playerId);
  const v0 = (st0.value as AvBody).itemStatesV!.iron_longsword![0]!;
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, vSeen: v0, itemStates: { iron_longsword: [{ n: 1, condition: 80 }] } }] });
  const s1 = await a.waitEvent('SelfItemStates', (v) => (v as { itemStates?: States }).itemStates?.iron_longsword?.[0]?.condition === 80);
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron_longsword', n: 1 }, PRONGS],
    itemStates: { iron_longsword: [{ n: 1, condition: 95 }], repair_prongs: [prongs(24)] }, statesSeen: (s1.value as { seq: number }).seq });
  const rep = await peer.waitEvent('AvatarState', (v) => (v as AvBody).itemStates?.iron_longsword?.[0]?.condition === 95);
  const v1 = (rep.value as AvBody).itemStatesV!.iron_longsword![0]!;
  // The body has not applied the repair yet: it reports 75 (worn from 80) with vSeen v0.
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, vSeen: v0, itemStates: { iron_longsword: [{ n: 1, condition: 75 }] } }] });
  await a.waitEvent('SelfItemStates', quiet('iron_longsword'));
  assert.equal(kept1700(server, a.playerId, 'iron_longsword')?.[0]?.condition, 95,
    'a report taken before the body applied the repair must not clip it');
  // Applied (vSeen v1) and worn to 93: that lands.
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, vSeen: v1, itemStates: { iron_longsword: [{ n: 1, condition: 93 }] } }] });
  const worn = await a.waitEvent('SelfItemStates', (v) => (v as { itemStates?: States }).itemStates?.iron_longsword?.[0]?.condition === 93);
  assert.ok(worn, 'wear after the repair still lands');
});

test("a client snapshot older than the peer's latest drain does not refill it (OT3-278)", async (t) => {
  const { peer, a } = await world(t);
  drive(t, a);
  a.sendEvent('PlayerInventory', { items: [{ id: 'ring_of_fire', n: 1 }], itemStates: { ring_of_fire: [{ n: 1, charge: 100 }] } });
  const st0 = await peer.waitEvent('AvatarState', (v) => (v as AvBody).id === a.playerId);
  const v0 = (st0.value as AvBody).itemStatesV!.ring_of_fire![0]!;
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, vSeen: v0, itemStates: { ring_of_fire: [{ n: 1, charge: 70 }] } }] });
  const s1 = await a.waitEvent('SelfItemStates', (v) => (v as { itemStates?: States }).itemStates?.ring_of_fire?.[0]?.charge === 70);
  const seen1 = (s1.value as { seq: number }).seq;
  // A second drain to 40 the client has not applied when it snapshots (statesSeen = seen1).
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, vSeen: v0, itemStates: { ring_of_fire: [{ n: 1, charge: 40 }] } }] });
  await a.waitEvent('SelfItemStates', (v) => (v as { itemStates?: States }).itemStates?.ring_of_fire?.[0]?.charge === 40);
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items: [{ id: 'ring_of_fire', n: 1 }, { id: 'gold_001', n: 1 }],
    itemStates: { ring_of_fire: [{ n: 1, charge: 70 }] }, statesSeen: seen1 });
  const st = await peer.waitEvent('AvatarState', (v) => Boolean((v as AvBody).inventory?.some((i) => i.id === 'gold_001')));
  assert.equal((st.value as AvBody).itemStates?.ring_of_fire?.[0]?.charge, 40, "the stale 70 must not refill the peer's drain");
  assert.equal((st.value as AvBody).itemStatesV?.ring_of_fire?.[0], v0, 'and it is no client change for the body to apply');
  // A snapshot that HAS seen the drain and casts from the ring (40 -> 25) is the client's change.
  const seen2 = seen1 + 1000;
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items: [{ id: 'ring_of_fire', n: 1 }, { id: 'gold_001', n: 2 }],
    itemStates: { ring_of_fire: [{ n: 1, charge: 25 }] }, statesSeen: seen2 });
  const cast = await peer.waitEvent('AvatarState', (v) => (v as AvBody).itemStates?.ring_of_fire?.[0]?.charge === 25);
  assert.ok(((cast.value as AvBody).itemStatesV?.ring_of_fire?.[0] ?? 0) > v0);
});

// OT3-300: stamps are keyed by stack position; a stack that only MOVED keeps its stamp.
test('a stack that moves (one ahead of it used up, a split, an equip) keeps its stamp; only a real change is stamped', async () => {
  const { stampItemStates } = await import('../src/core/playerstate');
  const p = {} as never as { itemStateStamps?: Map<string, { v?: number; pv?: number }>; itemStateSeq?: number };
  const st = (condition: number, n = 1) => ({ n, condition });
  // Three daggers: the peer wore #1 (pv), the client repaired #2 (v).
  stampItemStates(p as never, {}, { dagger: [st(100), st(80), st(60)] }, 'pv');
  const s0 = new Map(p.itemStateStamps);
  // The client uses up the first (sold it): the other two shift down one place, unchanged.
  stampItemStates(p as never, { dagger: [st(100), st(80), st(60)] }, { dagger: [st(80), st(60)] }, 'v');
  assert.deepEqual(p.itemStateStamps!.get('dagger#0'), s0.get('dagger#1'), 'the 80 dagger moved with its stamp');
  assert.deepEqual(p.itemStateStamps!.get('dagger#1'), s0.get('dagger#2'), 'the 60 dagger moved with its stamp');
  assert.equal(p.itemStateStamps!.has('dagger#2'), false, 'the vacated slot has no stamp');
  assert.equal(p.itemStateStamps!.get('dagger#0')?.v, undefined, 'a move is not a client change');
  const seq = p.itemStateSeq;
  // A real repair of the 60 dagger is stamped as the client's.
  stampItemStates(p as never, { dagger: [st(80), st(60)] }, { dagger: [st(80), st(95)] }, 'v');
  assert.equal(p.itemStateStamps!.get('dagger#1')?.v, (seq ?? 0) + 1, 'the repair is a client change');
  assert.deepEqual(p.itemStateStamps!.get('dagger#0'), s0.get('dagger#1'), 'the untouched one keeps its stamp');
  // An equip out of a pile reorders two stacks: both keep theirs.
  const before = new Map(p.itemStateStamps);
  stampItemStates(p as never, { dagger: [st(80), st(95)] }, { dagger: [st(95), st(80)] }, 'v');
  assert.deepEqual(p.itemStateStamps!.get('dagger#0'), before.get('dagger#1'));
  assert.deepEqual(p.itemStateStamps!.get('dagger#1'), before.get('dagger#0'));
});

// OT3-322 (item 4): AN ARROW LODGED IN THE AVATAR IS NOT THE PLAYER'S. The engine adds a hit
// projectile to the victim's pack (combat.cpp projectileHit) except when the victim is the
// player, so in single player the player never gets the arrows shot into them. On the peer the
// avatar is not the local player and does get one; the peer's report of that stack must credit
// nothing: no count reaches the record or the owner, and the next AvatarState carries the
// record's count (which takes the arrow back off the body).
test('a lodged arrow on the avatar (a peer stack the record lacks) is never credited', async (t) => {
  const { peer, a } = await world(t);
  drive(t, a);
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron arrow', n: 10 }] });
  await new Promise((r) => setTimeout(r, 150));
  a.inbox.events.length = 0;
  peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { 'iron arrow': [{ n: 11 }], 'chitin arrow': [{ n: 1 }] } }],
  });
  await new Promise((r) => setTimeout(r, 300));
  const self = a.inbox.events.filter((e) => e.name === 'SelfItemStates')
    .map((e) => (e.value as { itemStates?: Record<string, { n?: number }[]> }).itemStates ?? {});
  assert.ok(!self.some((s) => s['iron arrow']), 'the 11-arrow layout never reaches the owner');
  assert.ok(!a.inbox.events.some((e) => e.name === 'ItemGrant' || e.name === 'SelfInventory'), 'no count granted');
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron arrow', n: 10 }, { id: 'gold_001', n: 1 }] });
  const st = await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId);
  const inv = (st.value as { inventory?: { id: string; n: number }[] }).inventory ?? [];
  assert.equal(inv.find((i) => i.id === 'iron arrow')?.n, 10, 'the record still holds 10');
  assert.ok(!inv.some((i) => i.id === 'chitin arrow'), 'no lodged chitin arrow in the record');
});

test("s428: a stack that ARRIVES worn keeps the client's figure under a fresh peer report; a client lowering of a known stack does not", async (t) => {
  const { server, peer, a } = await world(t);
  drive(t, a);
  // Peer reports are fresh (one-writer rule on) for a dagger the player already holds.
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron dagger', n: 1 }], itemStates: { 'iron dagger': [{ n: 1, condition: 400 }] } });
  await new Promise((r) => setTimeout(r, 150));
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: { 'iron dagger': [{ n: 1, condition: 400 }] } }] });
  await a.waitEvent('SelfItemStates');

  // A sword arrives already worn (looted, picked up; the givecond: hook): the record held no
  // state for it, so the client's first figure is the record's and reaches the avatar.
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', {
    items: [{ id: 'iron dagger', n: 1 }, { id: 'iron longsword', n: 1 }],
    itemStates: { 'iron dagger': [{ n: 1, condition: 400 }], 'iron longsword': [{ n: 1, condition: 150 }] },
  });
  const st = await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId
    && Boolean((v as { inventory?: { id: string }[] }).inventory?.some((i) => i.id === 'iron longsword')));
  const body = st.value as { itemStates?: Record<string, { condition?: number }[]> };
  assert.equal(body.itemStates?.['iron longsword']?.[0]?.condition, 150, "a new stack's first state is the client's");
  // The avatar's copy is still pristine when it next reports: that must not repair the sword.
  a.inbox.events.length = 0;
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, vSeen: 0, itemStates: {
    'iron dagger': [{ n: 1, condition: 400 }], 'iron longsword': [{ n: 1, condition: 800 }],
  } }] });
  await a.waitEvent('SelfItemStates', quiet('iron longsword'));
  assert.equal(kept1700(server, a.playerId, 'iron longsword')?.[0]?.condition, 150,
    'a pristine avatar copy repaired a worn sword the owner brought in');

  // A LOWERING of the dagger the record already holds is the client's engine claiming wear --
  // the peer's alone (Phase 4D): ignored, and the peer's figure is what goes back. This is why
  // s428's setcond: on a sword the record already held at 800 read 800 again a moment later.
  peer.inbox.events.length = 0;
  server.roster.get(a.playerId)!.sheetSentAt = 0; // finding 2030: the sheet of the minute is due, so an unchanged pack goes too
  a.sendEvent('PlayerInventory', {
    items: [{ id: 'iron dagger', n: 1 }, { id: 'iron longsword', n: 1 }],
    itemStates: { 'iron dagger': [{ n: 1, condition: 50 }], 'iron longsword': [{ n: 1, condition: 150 }] },
  });
  const st2 = await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId);
  assert.equal((st2.value as { itemStates?: Record<string, { condition?: number }[]> }).itemStates?.['iron dagger']?.[0]?.condition, 400,
    "the client's engine does not wear a weapon on a peer-run world");
});

// OT3-961: A PICKED-UP GEM KEEPS ITS SOUL ON THE RECORD. The drop carried the soul (economy fix
// 3) and the picker's engine held a filled gem, but while the peer reports the avatar the
// client's souls are ignored (the peer fills gems), so the record, the avatar, a later trade and
// the relog all had an empty gem. The take now notes the placement's soul for the picker's next
// declaration; any other client soul claim is still ignored, and each credit is used once.
/** A character with an empty gem in the pack picks up a filled one. `known`: the server saw the first one come. */
async function filledGem(t: TestContext, known: boolean) {
  const { server, peer, a } = await world(t);
  drive(t, a);
  // OT3-973: the hammer the repair below is made with (its uses: an `own` Repair stack).
  // OT3-990: the ring and the gem are in the pack before the peer reports them (a report of a
  // record the doc does not list is not merged: the avatar's items come from the doc).
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron_longsword', n: 1 }, { id: 'repair_prongs', n: 1 }, { id: 'ring_of_fire', n: 1 }, { id: 'misc_soulgem_common', n: 1 }],
    itemStates: { repair_prongs: [{ n: 1, condition: 25, own: true, t: 'Repair' }] } });
  await new Promise((r) => setTimeout(r, 150));
  const reporter = setInterval(() => peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { iron_longsword: [{ n: 1, condition: 37 }] } }],
  }), 200);
  t.after(() => clearInterval(reporter));
  await a.waitEvent('SelfItemStates');
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  const bw = await b.joinAsNew('Dropper');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);
  await b.waitEvent('PlayerCellChange');
  seed(server, bw['playerId'] as number, { inventory: [{ id: 'misc_soulgem_common', n: 1 }], itemStates: { misc_soulgem_common: [{ n: 1, soul: 'scamp' }] } });
  b.sendEvent('ObjectSpawnRequest', {
    tempId: 1, recordId: 'misc_soulgem_common', cellKey: '0,0', x: 1, y: 2, z: 3, rotZ: 0, count: 1, state: { soul: 'scamp' },
  });
  const placed = (await a.waitEvent('ObjectPlace', (v) => (v as { recordId?: string }).recordId === 'misc_soulgem_common')).value as { netId: number; state?: { soul?: string } };
  assert.equal(placed.state?.soul, 'scamp', 'the placement carries the soul');
  if (known) delete server.roster.get(a.playerId)!.declaredAhead;
  a.sendEvent('ObjectTakeRequest', { opId: 1, net: placed.netId, cellKey: '0,0' });
  const took = (await a.waitEvent('ObjectTakeResult', (v) => (v as { opId?: number }).opId === 1)).value as { ok: boolean; reason?: string };
  assert.equal(took.ok, true, `the take was refused: ${took.reason}`);

  const avatarGem = async (claim: { n: number; soul?: string }[], extra: { id: string; n: number }[] = []) => {
    peer.inbox.events.length = 0;
    server.roster.get(a.playerId)!.sheetSentAt = 0; // finding 2030: the sheet of the minute is due, so an unchanged pack goes too
    a.sendEvent('PlayerInventory', {
      items: [{ id: 'iron_longsword', n: 1 }, { id: 'misc_soulgem_common', n: claim.reduce((s, c) => s + c.n, 0) }, ...extra],
      itemStates: { iron_longsword: [{ n: 1, condition: 37 }], misc_soulgem_common: claim },
    });
    const st = await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId);
    return (st.value as { itemStates?: Record<string, { n?: number; soul?: string }[]> }).itemStates?.misc_soulgem_common;
  };
  return { server, peer, a, avatarGem };
}
const souls = (l?: { soul?: string }[]): (string | undefined)[] => (l ?? []).map((x) => x.soul).filter((x) => x !== undefined);

for (const [kept, wrong] of [[1, 1], [0, 0], [0, 1]] as const) test(`a filled gem picked up from the world keeps its soul in the record while the peer reports, the empty one ${kept ? 'still in the pack' : 'gone from it since'}${wrong && !kept ? ', a wrong soul first, then the right one: the soul is there' : ''} (OT3-961)`, async (t) => {
  const { avatarGem } = await filledGem(t, false);
  // The pack has two gems from here on, the empty one that was in it and this one (finding 2518: it said one, and the record had one as well), or this one only.
  const empty = kept ? [{ n: 1 }] : [];
  // A claims a DIFFERENT soul for the gem first: not the one it was handed, so not taken. (Finding 2768: the record has the gem as it lay there from the take on.)
  if (wrong) {
    const got = souls(await avatarGem([{ n: 1, soul: 'golden saint' }, ...empty]));
    assert.ok(!got.includes('golden saint'), 'a soul the server never handed this player is not taken');
    if (kept) assert.deepEqual(got, ['scamp'], 'a soul the server never handed this player is not taken');
  }
  assert.deepEqual(souls(await avatarGem([{ n: 1, soul: 'scamp' }, ...empty])), ['scamp'],
    'the soul of the gem this player picked up reaches the record and the avatar');
  // ...and stays through the peer's next report (the avatar has not applied it yet: a stale report).
  await new Promise((r) => setTimeout(r, 450));
  assert.deepEqual(souls(await avatarGem([{ n: 1, soul: 'scamp' }, ...empty])), ['scamp'], 'the record keeps it');
  // The credit is spent: a second gem claiming the same soul is a claim, not a pickup.
  assert.deepEqual(souls(await avatarGem([{ n: 1, soul: 'scamp' }, { n: 1, soul: 'scamp' }])), ['scamp'],
    'one picked-up soul fills one gem');
});

// OT3-3843: one picked-up soul fills one gem, whatever the packs that follow say, and it is not lost either. S: the soul it has, O: another one, _: none.
for (const known of [true, false]) for (const [packs, last] of [['O S SS', 1], ['O SS', 1], ['SS', 1], ['SS SS', 1], ['- S SS', 1], ['- SS', 1], ['_ S SS', 1], ['_ S_', 1], ['- S_', 1], ['S_ SS', 1], ['O S_', 1], ['O _S', 1], ['_ __ SS', 0], ['S - SS', 1], ['S - S', 1], ['S_ _ SS', 1], ['O - SS SS', 1]] as const)
  test(`OT3-3843: one picked-up soul fills one gem, the first one ${known ? 'known' : 'not known'} to the server: ${packs}`, async (t) => {
    const { avatarGem } = await filledGem(t, known);
    let got: (string | undefined)[] = [];
    for (const pack of packs.split(' ')) got = souls(await avatarGem([...pack.replace('-', '')].map((c) => ({ n: 1, ...(c === 'S' ? { soul: 'scamp' } : c === 'O' ? { soul: 'golden saint' } : {}) }))));
    assert.deepEqual(got, Array(last).fill('scamp'));
  });

// OT3-961: a peer report taken before the avatar holds a record (a trade, a pickup just landed in
// the doc) names no such record; replacing the map wholesale erased that stack's state, and a
// soul (never the client's to name back) was gone for good. A record the doc no longer holds is
// still dropped, so a stale state cannot land on the next stack of that record.
test("a peer report that does not list a record the doc still holds keeps that record's states (OT3-961)", async (t) => {
  const { server, peer, a } = await world(t);
  // The record holds a worn sword and a filled gem (OT3-968: the soul as the server put it there).
  seed(server, a.playerId, { inventory: [{ id: 'iron_longsword', n: 1 }, { id: 'misc_soulgem_common', n: 1 }],
    itemStates: { iron_longsword: [{ n: 1, condition: 37 }], misc_soulgem_common: [{ n: 1, soul: 'scamp' }] } });
  a.sendEvent('PlayerInventory', {
    items: [{ id: 'iron_longsword', n: 1 }, { id: 'misc_soulgem_common', n: 1 }],
    itemStates: { iron_longsword: [{ n: 1, condition: 37 }], misc_soulgem_common: [{ n: 1, soul: 'scamp' }] },
  });
  await new Promise((r) => setTimeout(r, 150));
  drive(t, a);
  // The avatar has not caught up: its report lists the sword only.
  peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { iron_longsword: [{ n: 1, condition: 30 }] } }],
  });
  await a.waitEvent('SelfItemStates');
  peer.inbox.events.length = 0;
  server.roster.get(a.playerId)!.sheetSentAt = 0; // finding 2030: the sheet of the minute is due, so an unchanged pack goes too
  a.sendEvent('PlayerInventory', {
    items: [{ id: 'iron_longsword', n: 1 }, { id: 'misc_soulgem_common', n: 1 }],
    itemStates: { iron_longsword: [{ n: 1, condition: 30 }], misc_soulgem_common: [{ n: 1, soul: 'scamp' }] },
  });
  const st = await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId);
  const body = st.value as { itemStates?: Record<string, { condition?: number; soul?: string }[]> };
  assert.equal(body.itemStates?.misc_soulgem_common?.[0]?.soul, 'scamp', 'the gem the avatar has not caught up to keeps its soul');
  assert.equal(body.itemStates?.iron_longsword?.[0]?.condition, 30, "the reported sword takes the peer's wear");
  // The gem leaves the pack (dropped, sold): the next report drops its state with it.
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron_longsword', n: 1 }], itemStates: { iron_longsword: [{ n: 1, condition: 30 }] } });
  await new Promise((r) => setTimeout(r, 150));
  peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { iron_longsword: [{ n: 1, condition: 30 }] } }],
  });
  await a.waitEvent('SelfItemStates');
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', {
    items: [{ id: 'iron_longsword', n: 1 }, { id: 'misc_soulgem_common', n: 1 }],
    itemStates: { iron_longsword: [{ n: 1, condition: 30 }], misc_soulgem_common: [{ n: 1 }] },
  });
  const later = await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId
    && Boolean((v as { inventory?: { id: string }[] }).inventory?.some((i) => i.id === 'misc_soulgem_common')));
  assert.equal((later.value as { itemStates?: Record<string, { soul?: string }[]> }).itemStates?.misc_soulgem_common?.[0]?.soul, undefined,
    'a new empty gem does not inherit the soul of one that left');
});

// OT3-1516 (finding 078): the body never casts, so a charge-only record (a ring, an amulet) is
// lowered only by the owner's casts. A body that reports less (it trails the owner's recharge)
// must not roll the record back: live 12-03, ring_keley claimed 16.1 and was kept at 14.2.
test('OT3-1516: a lower peer charge on a ring does not roll the record back; a weapon drain still lands', async (t) => {
  const { writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const dataDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ itemMax: { ring_keley: { ch: 20 }, 'iron flamesword': { h: 400, ch: 50 } } }));
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  a.playerId = (await a.joinAsNew('Ringbearer'))['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  drive(t, a);
  const items = [{ id: 'ring_keley', n: 1 }, { id: 'iron flamesword', n: 1 }];
  a.sendEvent('PlayerInventory', { items, itemStates: { ring_keley: [{ charge: 16 }], 'iron flamesword': [{ condition: 400, charge: 50 }] } });
  await new Promise((r) => setTimeout(r, 150));
  peer.sendEvent('AvatarItemStatesBatch', {
    entries: [{ id: a.playerId, itemStates: { ring_keley: [{ charge: 14 }], 'iron flamesword': [{ condition: 400, charge: 40 }] } }],
  });
  const got = await a.waitEvent('SelfItemStates', (v) => (v as { itemStates?: Record<string, { charge?: number }[]> })?.itemStates?.['iron flamesword']?.[0]?.charge === 40);
  const states = (got.value as { itemStates: Record<string, { charge?: number }[]> }).itemStates;
  assert.equal(states.ring_keley, undefined, "the body's trailing ring charge must not lower the record");
  const doc = server.playerStore.getCached(server.roster.get(a.playerId)!.charId)!;
  assert.equal(doc.itemStates?.ring_keley?.[0]?.charge, 16);
  assert.equal(doc.itemStates?.['iron flamesword']?.[0]?.charge, 40, 'a cast-on-strike drain on a weapon still lands');
});

// Finding 1283: the simulator judges how a guild and its rivals look at the player by the avatar's own
// memberships. A rank or an expulsion reached it only with the next change of the pack or the stats.
test('finding 1283: a join, a promotion and an expulsion reach the avatar at once; reputation alone sends nothing', async (t) => {
  const { peer, a } = await world(t);
  await new Promise((r) => setTimeout(r, 300)); // the join's own AvatarState
  const says = async (u: { rank: number; reputation: number; expelled?: boolean }) => {
    peer.inbox.events.length = 0;
    a.sendEvent('FactionUpdate', { factionId: 'morag tong', ...u });
    const st = await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId);
    return (st.value as { factions?: Record<string, { rank: number; expelled?: boolean }> }).factions?.['morag tong'];
  };
  assert.equal((await says({ rank: 1, reputation: 0 }))?.rank, 1);
  assert.equal((await says({ rank: 2, reputation: 5 }))?.rank, 2);
  assert.equal((await says({ rank: 2, reputation: 5, expelled: true }))?.expelled, true);
  assert.equal((await says({ rank: 2, reputation: 5, expelled: false }))?.expelled, false);
  peer.inbox.events.length = 0;
  a.sendEvent('FactionUpdate', { factionId: 'morag tong', rank: 2, reputation: 15, expelled: false });
  a.sendEvent('FactionUpdate', { factionId: 'morag tong', rank: 3, reputation: 15, expelled: false });
  await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(peer.inbox.events.filter((e) => e.name === 'AvatarState').length, 0, 'reputation alone, or one promotion twice, was sent as well');
});
