// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-272 (P10): what a quest gives to / takes from an NPC or a container is the causer's, a lock
// a quest sets or clears is the causer's, and an object a quest enables is takeable by the causer
// only. Acceptance: "A hands a quest item to an NPC; B pickpocketing or killing that NPC (in B's
// phase) never finds A's item. A door a quest unlocks is unlocked for that character only."
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  InvEcho, consumeDelta, contentLocked, deltaCount, doorOpenRelayed, effectiveLock, lockRefused, lockedByFact, planTake, privateSwing, refHiddenFor,
  variantInvDelta, withInvDelta,
} from '../src/phase/inventory';
import { applyViewerFacts, type CellFacts } from '../src/phase/facts';
import { withPeerVariants, type Variant } from '../src/phase/variants';
import { cellStateBody } from '../src/core/worldstate';
import { emptyCellDoc, type CellDoc } from '../src/persist/cellstore';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { itemSources } from '../src/core/itemsource';

const CELL = '0,0';
const NPC = 'c:100:1';
const CHEST = 'c:101:1';
const DOOR = 'c:102:1';
const NOTE = 'c:103:1';
const LOCKED_CHEST = 'c:104:1'; // locked in the content files (phase-locks.json in the gap-1 test)
const LOCKED_DOOR = 'c:105:1';
const R = (i: number) => ({ __refnum: { index: i, contentFile: 1 } });
// The keys above are the wire's (Morrowind.esm = content file 1, helpers.ts MANIFEST); the
// scanner's tables number Morrowind.esm 0, and the server re-keys them at load.
const scan = (k: string): string => k.replace(/:1$/, ':0');
const PEER_PASS = 'peer-secret-p10';
type Items = { id: string; n: number }[];

// ------------------------------------------------------------------ pure

test('pure: withInvDelta adds, removes, never goes negative, never touches its input', () => {
  const base: Items = [{ id: 'Gold_001', n: 5 }, { id: 'iron_dagger', n: 1 }];
  const snap = JSON.stringify(base);
  assert.deepEqual(withInvDelta(base, { quest_key: 1, gold_001: -2 }), [{ id: 'Gold_001', n: 3 }, { id: 'iron_dagger', n: 1 }, { id: 'quest_key', n: 1 }]);
  assert.deepEqual(withInvDelta(base, { iron_dagger: -4 }), [{ id: 'Gold_001', n: 5 }], 'a removal past the stack drops the entry');
  assert.deepEqual(withInvDelta(base, undefined), base);
  assert.equal(JSON.stringify(base), snap);
});

test('pure: the take arithmetic -- a gift is recovered from the fact first, once, and only by its owner', () => {
  // owner, gift of 1 on a row with none of it
  assert.deepEqual(planTake(0, 1, 1, true), { ok: true, fromDelta: 1, fromBase: 0 });
  assert.deepEqual(planTake(0, 1, 2, true), { ok: false }, 'never more than the gift + the row');
  // owner, gift of 2 on a row holding 3: take 4 = both gifts + 2 from the row
  assert.deepEqual(planTake(3, 2, 4, true), { ok: true, fromDelta: 2, fromBase: 2 });
  // owner, the quest REMOVED 2 of 3: shown 1, may take 1, from the row
  assert.deepEqual(planTake(3, -2, 1, true), { ok: true, fromDelta: 0, fromBase: 1 });
  assert.deepEqual(planTake(3, -2, 2, true), { ok: false });
  // a follower of the gift's owner: only the row
  assert.deepEqual(planTake(0, 1, 1, false), { ok: false });
  assert.deepEqual(planTake(2, 1, 2, false), { ok: true, fromDelta: 0, fromBase: 2 });
  // conservation: over any sequence of owner takes, sum(fromDelta) <= the gift, sum(fromBase) <= the row
  let gift = 3, row = 2, got = 0;
  for (const n of [1, 2, 1, 1, 5, 1]) {
    const p = planTake(row, gift, n, true);
    if (!p.ok) continue;
    gift -= p.fromDelta; row -= p.fromBase; got += n;
  }
  assert.equal(got, 5);
  assert.equal(gift, 0);
  assert.equal(row, 0);
  assert.deepEqual(consumeDelta({ quest_key: 1, gold_001: -2 }, 'Quest_Key', 1), { t: 'invDelta', items: { gold_001: -2 } });
  assert.equal(consumeDelta({ quest_key: 2 }, 'quest_key', 2), undefined, 'spent: the fact clears');
  assert.equal(deltaCount({ Quest_Key: 2 }, 'quest_key'), 2);
});

test('pure: a variant carries what its phase\'s members agree on, never a sum', () => {
  assert.deepEqual(variantInvDelta([{ key: 1 }, { key: 1 }, undefined]), { key: 1 });
  assert.deepEqual(variantInvDelta([{ key: 1, gold_001: -5 }, { gold_001: -5 }]), { key: 1, gold_001: -5 });
  assert.deepEqual(variantInvDelta([{ gold_001: -5 }, {}]), undefined, 'removed only if every member removed it');
  assert.equal(variantInvDelta([]), undefined);
  const v: Variant = { cellKey: CELL, refKey: NPC, phase: 'fK', state: 'live', since: 0 };
  const body: Record<string, unknown> = { enabled: [], disabled: [], deaths: [] };
  withPeerVariants(body, [v], ['fK'], (ref, phase) => (ref === NPC && phase === 'fK' ? { quest_key: 1 } : undefined));
  assert.deepEqual(body['variants'], [{ ref: NPC, phase: 'fK', inv: { quest_key: 1 } }]);
  const plain: Record<string, unknown> = { enabled: [], disabled: [], deaths: [] };
  withPeerVariants(plain, [v], ['fK']);
  assert.deepEqual(plain['variants'], [{ ref: NPC, phase: 'fK' }], 'no delta: the row is today\'s');
});

test('pure: locks -- one effective lock, enforcement from facts only, door swings', () => {
  assert.equal(effectiveLock(50, { t: 'lock', level: 0 }), null);
  assert.equal(effectiveLock(null, { t: 'lock', level: 20 }), 20);
  assert.equal(effectiveLock(undefined, undefined), undefined);
  assert.equal(effectiveLock(30, { t: 'invDelta', items: { a: 1 } }), 30);
  assert.equal(lockedByFact({ t: 'lock', level: 20 }), true);
  assert.equal(lockedByFact({ t: 'lock', level: 0 }), false);
  assert.equal(lockedByFact(undefined), false, 'a shared or content lock is the engine\'s');
  assert.equal(privateSwing({ t: 'lock', level: 0 }), true);
  assert.equal(privateSwing(undefined), false);
  const open0 = { t: 'lock', level: 0 } as const, lock5 = { t: 'lock', level: 5 } as const;
  assert.equal(doorOpenRelayed(undefined, open0, undefined), false, 'unknown base, opener unlocked by their fact: not to B');
  assert.equal(doorOpenRelayed(undefined, open0, open0), true, 'to someone with the same unlock');
  assert.equal(doorOpenRelayed(null, undefined, lock5), false, 'never to a viewer their quest locked it for');
  assert.equal(doorOpenRelayed(undefined, undefined, undefined), true, 'no facts anywhere: as before');
  assert.equal(refHiddenFor(CELL, false, { t: 'enabled' }), false);
  assert.equal(refHiddenFor(CELL, false, undefined), true);
  assert.equal(refHiddenFor(CELL, undefined, undefined), false, 'content default: unknown to the server');
  assert.equal(refHiddenFor(CELL, true, { t: 'moved', cell: 'Elsewhere', pos: [0, 0, 0], rot: [0, 0, 0] }), true);
});

test('pure: content locks -- fact, else doc row, else the table; enforced only from a fact or a tabled ref', () => {
  const c50 = { level: 50 }, keyOnly = { level: 0, key: 'key_x' };
  assert.equal(contentLocked(c50), true);
  assert.equal(contentLocked(keyOnly), true, 'a key alone locks it (ESM::CellRef::mIsLocked)');
  assert.equal(contentLocked({ level: 0 }), false);
  assert.equal(effectiveLock(undefined, undefined, c50), 50);
  assert.equal(effectiveLock(undefined, undefined, keyOnly), 1);
  assert.equal(effectiveLock(null, undefined, c50), null, 'a hand unlock (doc null) beats the content default');
  assert.equal(effectiveLock(undefined, { t: 'lock', level: 0 }, c50), null, 'their quest unlock beats it');
  // The enforcement rule.
  assert.equal(lockRefused(undefined, undefined, c50), true, 'B: content-locked, unlocked only by A\'s fact');
  assert.equal(lockRefused(undefined, { t: 'lock', level: 0 }, c50), false, 'A: their quest unlocked it');
  assert.equal(lockRefused(null, undefined, c50), false, 'picked by hand: open for everyone');
  assert.equal(lockRefused(30, undefined, c50), true, 'relocked in the shared world');
  assert.equal(lockRefused(null, { t: 'lock', level: 20 }, c50), true, 'their quest lock wins over everything');
  assert.equal(lockRefused(50, undefined, undefined), false, 'not in the table: a doc lock stays the engine\'s, as before');
  assert.equal(lockRefused(undefined, undefined, undefined), false, 'no table: as before');
  // Door relays: B learns of no open swing of a door the table says is locked for B.
  const open0 = { t: 'lock', level: 0 } as const;
  assert.equal(doorOpenRelayed(undefined, open0, undefined, c50), false);
  assert.equal(doorOpenRelayed(undefined, undefined, undefined, c50), false, 'even from a reporter without a fact');
  assert.equal(doorOpenRelayed(null, undefined, undefined, c50), true, 'picked: shared');
});

test('pure: InvEcho -- one gift per effect, swallowed once per engine, seeds corrected', () => {
  let t = 0;
  const e = new InvEcho(() => 300, () => t);
  e.note(CELL, NPC, 'Quest_Key', 1, { charId: 'A', system: false, fromId: 1 });
  e.note(CELL, NPC, 'quest_key', 1, { charId: 'A', system: true, fromId: 9 }); // the peer's copy of it
  assert.equal(e.humanEcho('B', CELL, NPC, 'quest_key', 1), false, 'not B\'s');
  assert.equal(e.humanEcho('A', CELL, NPC, 'quest_key', -1), false, 'wrong direction');
  assert.equal(e.humanEcho('A', CELL, NPC, 'quest_key', 1), 'echo');
  assert.equal(e.humanEcho('A', CELL, NPC, 'quest_key', 1), false, 'a second report was the same gift');
  assert.deepEqual(e.stripSeed(CELL, NPC, [{ id: 'quest_key', n: 1 }, { id: 'gold_001', n: 3 }]), [{ id: 'gold_001', n: 3 }]);
  assert.equal(e.peerEcho(CELL, NPC, 'quest_key', 1), false, 'the seed spent it');
  e.note(CELL, CHEST, 'note', 1, { charId: 'A', system: false, fromId: 1 });
  assert.deepEqual(e.stripSeed(CELL, CHEST, [{ id: 'note', n: 1 }]), [{ id: 'note', n: 1 }], 'the peer never ran it: its seed is the world');
  assert.equal(e.peerEcho(CELL, CHEST, 'note', 1), true);
  e.note(CELL, CHEST, 'x', 1, { charId: 'A', system: false, fromId: 1, fact: false });
  assert.equal(e.peerEcho(CELL, CHEST, 'x', 1), false, 'a refused claim drops only its own echo');
  t = 10_000;
  e.note(CELL, NPC, 'k', 1, { charId: 'A', system: false, fromId: 1 });
  t = 10_700;
  assert.equal(e.humanEcho('A', CELL, NPC, 'k', 1), false, 'expired after two windows');
});

test('pure: InvEcho -- a refused claim\'s echo is spent only by a script-marked op, and says so (OT3-585)', () => {
  const e = new InvEcho(() => 300, () => 0);
  e.note(CELL, CHEST, 'x', -1, { charId: 'A', system: false, fromId: 1, fact: false });
  assert.equal(e.humanEcho('A', CELL, CHEST, 'x', -1), false, 'an unmarked take is a real take, not the echo');
  assert.equal(e.humanEcho('A', CELL, CHEST, 'x', -1, true), 'refused');
  assert.equal(e.humanEcho('A', CELL, CHEST, 'x', -1, true), false, 'once');
  e.note(CELL, CHEST, 'y', 1, { charId: 'A', system: false, fromId: 1 });
  assert.equal(e.humanEcho('A', CELL, CHEST, 'y', 1, true), 'echo', 'a captured fact\'s echo, marked');
  e.note(CELL, CHEST, 'y', 1, { charId: 'A', system: false, fromId: 1 });
  assert.equal(e.humanEcho('A', CELL, CHEST, 'y', 1), 'echo', '...or unmarked (an older client)');
});

test('pure: InvEcho.lateSeed -- a peer seed that beat the attributed report is corrected once', () => {
  let t = 0;
  const e = new InvEcho(() => 300, () => t);
  // The peer ran the AddItem (unattributed), then seeded the row, then A's report arrived.
  e.note(CELL, NPC, 'quest_key', 1, { system: true, fromId: 9 });
  e.noteSeed(CELL, NPC);
  e.note(CELL, NPC, 'quest_key', 1, { charId: 'A', system: false, fromId: 1 });
  assert.equal(e.lateSeed(CELL, NPC, 'quest_key', 1), 1);
  assert.equal(e.lateSeed(CELL, NPC, 'quest_key', 1), 0, 'once');
  assert.equal(e.peerEcho(CELL, NPC, 'quest_key', 1), false, 'the correction spent the peer budget');
  // A removal: restored.
  e.note(CELL, NPC, 'gold_001', -3, { system: true, fromId: 9 });
  e.note(CELL, NPC, 'gold_001', -3, { charId: 'A', system: false, fromId: 1 });
  assert.equal(e.lateSeed(CELL, NPC, 'gold_001', -3), -3);
  // The peer never ran it (scriptClasses on): its seed is the world's.
  e.noteSeed(CELL, CHEST);
  e.note(CELL, CHEST, 'note', 1, { charId: 'A', system: false, fromId: 1 });
  assert.equal(e.lateSeed(CELL, CHEST, 'note', 1), 0);
  // Too late: past two windows from the seed.
  e.note(CELL, DOOR, 'k', 1, { system: true, fromId: 9 });
  e.noteSeed(CELL, DOOR);
  t = 700;
  e.note(CELL, DOOR, 'k', 1, { charId: 'A', system: false, fromId: 1 });
  assert.equal(e.lateSeed(CELL, DOOR, 'k', 1), 0);
});

test('pure: cellStateBody lays the viewer\'s delta over a row; no facts = byte-identical', () => {
  const doc = (): CellDoc => {
    const d = emptyCellDoc();
    d.containers[NPC] = { items: [{ id: 'gold_001', n: 5 }], stateSeq: 3, origin: [{ id: 'gold_001', n: 5 }] };
    d.doors[DOOR] = true;
    return d;
  };
  const plain = JSON.stringify(cellStateBody(CELL, doc(), [], false, 'B'));
  assert.equal(JSON.stringify(cellStateBody(CELL, doc(), [], false, 'B', undefined, {})), plain);
  const facts: CellFacts = { [NPC]: { t: 'invDelta', items: { quest_key: 1, gold_001: -1 } }, [DOOR]: { t: 'lock', level: 10 },
    'c:999:0': { t: 'invDelta', items: { x: 1 } } }; // no row: nothing to lay it over
  const b = cellStateBody(CELL, doc(), [], false, 'A', undefined, facts) as Record<string, any>;
  assert.deepEqual(b['containers'][NPC], { items: [{ id: 'gold_001', n: 4 }, { id: 'quest_key', n: 1 }], stateSeq: 3 });
  assert.equal(b['containers']['c:999:0'], undefined);
  assert.deepEqual(b['invDeltas'], { 'c:999:0': { x: 1 } }, 'no row: the delta itself, for the client to lay over its own copy');
  assert.equal((cellStateBody(CELL, doc(), [], false, 'B') as Record<string, unknown>)['invDeltas'], undefined, 'nobody else gets it');
  // Finding 2293: the list says which of it was given, not what was taken; a second layer (they stand here from another cell) adds to it.
  assert.deepEqual(b['gifts'], { [NPC]: ['quest_key'] }, 'what a quest gave somebody with a list is named');
  assert.equal((cellStateBody(CELL, doc(), [], false, 'B') as Record<string, unknown>)['gifts'], undefined, 'and to nobody else');
  const locked: CellFacts = { [NPC]: { t: 'lock', level: 5, items: { robe: 1 } } };
  assert.deepEqual((cellStateBody(CELL, doc(), [], false, 'A', undefined, locked) as Record<string, unknown>)['gifts'], { [NPC]: ['robe'] });
  assert.equal(b['doors'][DOOR], false, 'a door their quest locked reads closed');
  const raw: Record<string, unknown> = JSON.parse(plain);
  applyViewerFacts(CELL, raw, undefined);
  assert.equal(JSON.stringify(raw), plain);
});

// ------------------------------------------------------------------ wired

function tables(locks?: Record<string, { level: number; key?: string }>): string {
  const dir = join(tmpDataDir(), 'phase-tables');
  mkdirSync(dir, { recursive: true });
  const refs = Object.fromEntries([NPC, CHEST, DOOR, NOTE, LOCKED_CHEST, LOCKED_DOOR].map((r) => [scan(r), { id: `rec${r}` }]));
  writeFileSync(join(dir, 'phase-refs.json'), JSON.stringify({ [CELL]: refs }));
  if (locks) writeFileSync(join(dir, 'phase-locks.json'), JSON.stringify({ [CELL]: Object.fromEntries(Object.entries(locks).map(([k, v]) => [scan(k), v])) }));
  return dir;
}

async function boot(dataDir: string, tdir: string): Promise<RunningServer> {
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tdir;
  try {
    const s = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: { server: { password: PEER_PASS } } });
    s.phaseCapture.windowMs = 300;
    return s;
  } finally {
    if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  }
}

type Who = { c: TestClient; charId: string; id: number };
async function enter(server: RunningServer, c: TestClient, name: string): Promise<Who> {
  c.sendCellChange(CELL, 0, 0, 0);
  await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
  await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
  const me = server.roster.inWorld().find((p) => p.name === name)!;
  return { c, charId: me.charId, id: me.id };
}

async function world(t: test.TestContext, locks?: Record<string, { level: number; key?: string }>) {
  const server = await boot(tmpDataDir(), tables(locks));
  t.after(() => server.close());
  const join_ = async (name: string): Promise<Who> => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    return enter(server, c, name);
  };
  return { server, join: join_ };
}

const cellsOf = (s: RunningServer) => (s.world as unknown as { cells: { get(k: string): Promise<CellDoc>; markDirty(k: string): void } }).cells;
async function seedRow(s: RunningServer, ref: string, items: Items): Promise<CellDoc> {
  const doc = await cellsOf(s).get(CELL);
  doc.containers[ref] = { items: items.map((i) => ({ ...i })), stateSeq: 2, origin: items.map((i) => ({ ...i })) };
  cellsOf(s).markDirty(CELL);
  return doc;
}
const refIdx = (ref: string) => Number(ref.split(':')[1]);
async function open(c: TestClient, ref: string): Promise<Items> {
  c.inbox.events.length = 0;
  c.sendEvent('ContainerOpen', { ref: R(refIdx(ref)), cellKey: CELL, contents: [] });
  return ((await c.waitEvent('ContainerState')).value as { items: Items }).items;
}
let opSeq = 100;
async function op(c: TestClient, ref: string, kind: 'take' | 'put', itemId: string, n: number): Promise<{ ok: boolean; reason?: string }> {
  const opId = ++opSeq;
  c.sendEvent('ContainerOpRequest', { ref: R(refIdx(ref)), cellKey: CELL, opId, op: kind, itemId, n });
  return (await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
}
async function cellBody(c: TestClient): Promise<Record<string, any>> {
  c.inbox.events.length = 0;
  c.sendEvent('ResyncRequest', { cellKey: CELL });
  return (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as Record<string, any>;
}
async function until(cond: () => boolean, what: string, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
/** An unlocked row ({} on the server; an empty table reads [] off the wire). */
const unlocked = (v: unknown) => v !== undefined && Object.keys(v as object).length === 0;
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const GIFT = 'quest_key';
const giveEffect = (who: TestClient, extra: Record<string, unknown> = {}) =>
  who.sendEvent('ScriptEffect', { ref: R(refIdx(NPC)), cellKey: CELL, kind: 'additem', args: { item: GIFT, count: 1 }, script: 'questscript', ...extra } as never);

test('wired: A gives N a quest item, double-reported with the echoes; the shared row and B never see it', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const doc = await seedRow(server, NPC, [{ id: 'gold_001', n: 5 }]);
  const shared = JSON.stringify(doc.containers[NPC]);
  const bBefore = JSON.stringify((await cellBody(b.c))['containers']);

  giveEffect(a.c);                      // A's client ran the dialogue result
  giveEffect(peer, { by: a.id });       // ...and the peer ran it too, naming A
  await until(() => server.world.viewerFacts?.(a.charId, CELL)?.[NPC] !== undefined, 'the fact');
  // OT3-72 echoes of the same item move: A's client put, the peer's put.
  assert.deepEqual(await op(a.c, NPC, 'put', GIFT, 1), { opId: opSeq, ok: true, stateSeq: 2 } as never);
  peer.sendEvent('ContainerOpRequest', { ref: R(refIdx(NPC)), cellKey: CELL, opId: 1, op: 'put', itemId: GIFT, n: 1 });
  await peer.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === 1);
  await settle(500);
  assert.deepEqual(server.world.viewerFacts?.(a.charId, CELL)?.[NPC], { t: 'invDelta', items: { [GIFT]: 1 } }, 'one gift, not two');
  assert.equal(JSON.stringify(doc.containers[NPC]), shared, 'the shared row is unchanged (no view minted for A either)');
  assert.equal(server.world.viewerFacts?.(b.charId, CELL), undefined);
  // B: pickpocketing reads B's local copy, which the cell state's row sets -- no gift there.
  assert.equal(JSON.stringify((await cellBody(b.c))['containers']), bBefore);
  assert.deepEqual(await open(b.c, NPC), [{ id: 'gold_001', n: 5 }]);
  assert.deepEqual(await op(b.c, NPC, 'take', GIFT, 1), { opId: opSeq, ok: false, reason: 'gone', stateSeq: 2 } as never);
  // A sees it, on the row and on open.
  assert.deepEqual((await cellBody(a.c))['containers'][NPC].items, [{ id: 'gold_001', n: 5 }, { id: GIFT, n: 1 }]);
  assert.deepEqual(await open(a.c, NPC), [{ id: 'gold_001', n: 5 }, { id: GIFT, n: 1 }]);

  // A genuinely world-caused item move (no capture) still lands, one window late.
  peer.sendEvent('ContainerOpRequest', { ref: R(refIdx(NPC)), cellKey: CELL, opId: 2, op: 'put', itemId: 'ash_yam', n: 2 });
  await peer.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === 2);
  assert.deepEqual(doc.containers[NPC]!.items, [{ id: 'gold_001', n: 5 }, { id: 'ash_yam', n: 2 }]);
});

test('wired: an echo take of a script removeitem credits nothing (OT3-585)', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  await seedRow(server, NPC, [{ id: 'gold_001', n: 5 }, { id: GIFT, n: 1 }]);
  const credits: string[] = [];
  const orig = itemSources.credit.bind(itemSources);
  itemSources.credit = ((p, kind, id, ...rest) => { if (p.charId === a.charId) credits.push(`${kind}:${id}`); return orig(p, kind, id, ...rest); }) as typeof itemSources.credit;
  t.after(() => { itemSources.credit = orig; });
  // A's script removes the item from N; A's engine then reports the same move as a take.
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const remove = { ref: R(refIdx(NPC)), cellKey: CELL, kind: 'removeitem', args: { item: GIFT, count: 1 }, script: 'questscript' };
  a.c.sendEvent('ScriptEffect', remove as never);
  peer.sendEvent('ScriptEffect', { ...remove, by: a.id } as never);
  await until(() => server.world.viewerFacts?.(a.charId, CELL)?.[NPC] !== undefined, 'the fact');
  const r = await op(a.c, NPC, 'take', GIFT, 1);
  assert.equal(r.ok, true, 'the echo is swallowed');
  assert.deepEqual(credits, [], 'a removeitem deletes the item: the echo explains nothing in A\'s pack');
});

// Finding 910: Fargoth's lookout script hides 300 gold in the stump. A player who had looked into the
// stump before has its engine report that as a put, and a put takes the item off the server's record of
// the pack the moment it arrives: 300 of the player's own gold was gone at the next login.
test('wired: a script\'s additem into a container the player knows costs the player nothing (finding 910)', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  const peer = await TestClient.simPeer(server.port, PEER_PASS); // its content list re-keys the tables
  t.after(() => peer.close());
  await until(() => server.phaseCapture.relevant(CELL, CHEST), 'the phase tables');
  await seedRow(server, CHEST, [{ id: 'misc_com_bottle_01', n: 1 }]);
  await open(a.c, CHEST);
  server.playerStore.update(a.charId, (d) => { d.inventory = [{ id: 'gold_001', n: 450 }, { id: 'pick_journeyman_01', n: 1 }]; });
  const have = (id: string) => server.playerStore.getCached(a.charId)!.inventory!.find((i) => i.id === id)?.n ?? 0;
  const hide = (item: string, count: number) => a.c.sendEvent('ScriptEffect',
    { ref: R(refIdx(CHEST)), cellKey: CELL, kind: 'additem', args: { item, count }, script: 'lookoutscript' } as never);
  hide('gold_001', 300);
  await until(() => server.world.viewerFacts?.(a.charId, CELL)?.[CHEST] !== undefined, 'the fact');
  const put = async (itemId: string, n: number, script?: boolean) => {
    const opId = ++opSeq;
    a.c.sendEvent('ContainerOpRequest', { ref: R(refIdx(CHEST)), cellKey: CELL, opId, op: 'put', itemId, n, ...(script ? { script: true } : {}) });
    return (await a.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean };
  };
  assert.equal((await put('gold_001', 300, true)).ok, true);
  await settle(100);
  assert.equal(have('gold_001'), 450, 'the script\'s gold is not the player\'s');
  assert.deepEqual((await open(a.c, CHEST)).find((i) => i.id === 'gold_001'), { id: 'gold_001', n: 300 }, 'and it is in the stump');
  // The player's own hand still pays.
  assert.equal((await put('pick_journeyman_01', 1)).ok, true);
  await settle(100);
  assert.equal(have('pick_journeyman_01'), 0, 'a real put leaves the pack');
});

test('wired: the echo of a REFUSED script removeitem is answered not-ok and changes nothing; an unmarked take of it is a real take (OT3-585)', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  const ITEM = 'ingred_ash_yam_01'; // not a quest item: the shared row depletes
  const doc = await seedRow(server, CHEST, [{ id: 'gold_001', n: 5 }, { id: ITEM, n: 2 }]);
  const credits: string[] = [];
  const orig = itemSources.credit.bind(itemSources);
  itemSources.credit = ((p, kind, id, ...rest) => { if (p.charId === a.charId) credits.push(`${kind}:${id}`); return orig(p, kind, id, ...rest); }) as typeof itemSources.credit;
  t.after(() => { itemSources.credit = orig; });
  // A's claim that its script removed one ITEM from N was refused (S7 enforce): not a fact.
  const peer = await TestClient.simPeer(server.port, PEER_PASS); // its content list re-keys the tables
  t.after(() => peer.close());
  await until(() => server.phaseCapture.relevant(CELL, CHEST), 'the phase tables');
  const echo = (server.world as unknown as { invEcho: InvEcho }).invEcho;
  echo.note(CELL, CHEST, ITEM, -1, { charId: a.charId, system: false, fromId: a.id, fact: false });
  // A take that does not say it is a script's report spends nothing of that claim: it is a take.
  const opId = ++opSeq;
  a.c.sendEvent('ContainerOpRequest', { ref: R(refIdx(CHEST)), cellKey: CELL, opId, op: 'take', itemId: ITEM, n: 1 });
  const real = (await a.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean };
  assert.equal(real.ok, true);
  assert.deepEqual((await open(a.c, CHEST)).find((i) => i.id === ITEM), { id: ITEM, n: 1 }, 'A\'s copy lost the item taken');
  assert.deepEqual(credits, [`container:${ITEM}`], 'a real take, credited as one');
  // The engine's own report of the refused removeitem: answered not-ok, the row untouched.
  const opId2 = ++opSeq;
  a.c.sendEvent('ContainerOpRequest', { ref: R(refIdx(CHEST)), cellKey: CELL, opId: opId2, op: 'take', itemId: ITEM, n: 1, script: true });
  const r = (await a.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId2)).value as { ok: boolean; reason?: string };
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'script_refused');
  assert.deepEqual((await open(a.c, CHEST)).find((i) => i.id === ITEM), { id: ITEM, n: 1 }, 'not a fact: nothing changes');
  assert.deepEqual(doc.containers[CHEST]!.items.find((i) => i.id === ITEM), { id: ITEM, n: 2 }, 'the shared row neither');
  assert.deepEqual(credits, [`container:${ITEM}`], 'and nothing more is credited');
});

test('wired: acceptance -- B kills N (shared or B\'s copy) and loots the corpse: never A\'s item; A recovers it exactly once', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  server.phaseFacts.set(a.charId, CELL, NPC, { t: 'invDelta', items: { [GIFT]: 1 } });
  // The corpse row the holder reports at death (objects.lua onCorpse): the shared NPC never
  // carries anyone's delta, so neither does its corpse.
  const doc = await seedRow(server, NPC, [{ id: 'gold_001', n: 5 }, { id: 'iron_dagger', n: 1 }]);
  doc.actorDeaths = { [NPC]: { deathNo: 1, atH: 0 } } as CellDoc['actorDeaths'];
  assert.deepEqual(await open(b.c, NPC), [{ id: 'gold_001', n: 5 }, { id: 'iron_dagger', n: 1 }]);
  assert.equal((await op(b.c, NPC, 'take', GIFT, 1)).ok, false, 'B cannot take A\'s item');
  assert.equal((await op(b.c, NPC, 'take', 'iron_dagger', 1)).ok, true, 'B loots the rest into B\'s own copy');
  assert.deepEqual(await open(b.c, NPC), [{ id: 'gold_001', n: 5 }]);
  // A
  assert.deepEqual(await open(a.c, NPC), [{ id: 'gold_001', n: 5 }, { id: 'iron_dagger', n: 1 }, { id: GIFT, n: 1 }]);
  a.c.inbox.events.length = 0;
  assert.equal((await op(a.c, NPC, 'take', GIFT, 1)).ok, true);
  const upd = await a.c.waitEvent('ContainerUpdate');
  assert.deepEqual((upd.value as { delta: unknown }).delta, { itemId: GIFT, dn: -1 });
  assert.equal(server.world.viewerFacts?.(a.charId, CELL)?.[NPC], undefined, 'the gift is spent: the fact cleared');
  assert.equal((await op(a.c, NPC, 'take', GIFT, 1)).ok, false, 'at most once');
  assert.deepEqual(await open(a.c, NPC), [{ id: 'gold_001', n: 5 }, { id: 'iron_dagger', n: 1 }]);
  assert.deepEqual(doc.containers[NPC]!.items, [{ id: 'gold_001', n: 5 }, { id: 'iron_dagger', n: 1 }], 'the shared row never moved');
  // A gift on a ref with no row at all (a live NPC nobody seeded): recovered from the fact alone, once.
  server.phaseFacts.set(a.charId, CELL, CHEST, { t: 'invDelta', items: { note_x: 1 } });
  assert.equal((await op(b.c, CHEST, 'take', 'note_x', 1)).reason, 'nostate');
  assert.equal((await op(a.c, CHEST, 'take', 'note_x', 1)).ok, true);
  assert.equal((await op(a.c, CHEST, 'take', 'note_x', 1)).ok, false);
});

test('wired: a lock their quest set or cleared is theirs on open, take and door; a hand pick clears it', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  await seedRow(server, CHEST, [{ id: 'gold_001', n: 9 }]);
  // A's quest LOCKS the chest: locked for A only.
  a.c.sendEvent('ScriptEffect', { ref: R(refIdx(CHEST)), cellKey: CELL, kind: 'lock', args: { level: 40 }, script: 'q' });
  await until(() => server.world.viewerFacts?.(a.charId, CELL)?.[CHEST] !== undefined, 'lock fact');
  a.c.inbox.events.length = 0;
  a.c.sendEvent('ContainerOpen', { ref: R(refIdx(CHEST)), cellKey: CELL, contents: [] });
  await settle();
  assert.equal(a.c.inbox.events.some((e) => e.name === 'ContainerState'), false, 'no contents for A');
  assert.equal((await op(a.c, CHEST, 'take', 'gold_001', 1)).reason, 'locked');
  assert.deepEqual(await open(b.c, CHEST), [{ id: 'gold_001', n: 9 }], 'B: open as before');
  assert.equal((await op(b.c, CHEST, 'take', 'gold_001', 1)).ok, true);
  assert.equal(CHEST in (await cellBody(b.c))['locks'], false, 'the shared doc took no lock');
  // A picks it by hand (OT3-381: the character's own; OT3-576: an unflagged human unlock is
  // never shared either): A's own quest lock goes with it, and the shared row never moves.
  await settle(400); // past the window in which A's own poll report of its script's lock is a duplicate
  a.c.sendEvent('ObjectLock', { ref: R(refIdx(CHEST)), cellKey: CELL, hand: true });
  await until(() => server.world.viewerFacts?.(a.charId, CELL)?.[CHEST] === undefined, 'fact cleared by the pick');
  assert.equal(CHEST in (await cellBody(b.c))['locks'], false, 'a lockpick is the picker\'s own');
  assert.equal((await op(a.c, CHEST, 'take', 'gold_001', 1)).ok, true);

  // A's quest UNLOCKS a door the doc knows locked: A's swing is private.
  const doc = await cellsOf(server).get(CELL);
  doc.locks[DOOR] = 50;
  a.c.sendEvent('ScriptEffect', { ref: R(refIdx(DOOR)), cellKey: CELL, kind: 'unlock', args: { level: 0 }, script: 'q' });
  await until(() => server.world.viewerFacts?.(a.charId, CELL)?.[DOOR] !== undefined, 'unlock fact');
  assert.ok(unlocked((await cellBody(a.c))['locks'][DOOR]));
  assert.deepEqual((await cellBody(b.c))['locks'][DOOR], { lockLevel: 50 }, 'still locked for B');
  b.c.inbox.events.length = peer.inbox.events.length = 0;
  a.c.sendEvent('DoorState', { ref: R(refIdx(DOOR)), cellKey: CELL, open: true });
  await peer.waitEvent('DoorState');
  await settle();
  assert.equal(b.c.inbox.events.some((e) => e.name === 'DoorState'), false, 'B never sees it swing open');
  assert.equal(doc.doors[DOOR], undefined, 'not stored: B\'s next cell state has it closed');
  // A shared door swing (no facts on it) is unchanged.
  a.c.sendEvent('DoorState', { ref: R(5), cellKey: CELL, open: true });
  await b.c.waitEvent('DoorState');
});

test('wired: an object A\'s quest enables is A\'s to take, once; B is refused', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  const doc = await cellsOf(server).get(CELL);
  doc.enabled = { [NOTE]: false };
  server.phaseFacts.set(a.charId, CELL, NOTE, { t: 'enabled' });
  const take = async (c: TestClient, opId: number) => {
    c.sendEvent('ObjectTakeRequest', { ref: R(refIdx(NOTE)), cellKey: CELL, opId });
    return (await c.waitEvent('ObjectTakeResult', (v) => (v as { opId: number }).opId === opId)).value;
  };
  assert.deepEqual(await take(b.c, 1), { opId: 1, ok: false, reason: 'absent_in_phase' });
  assert.deepEqual(await take(a.c, 2), { opId: 2, ok: true });
  assert.deepEqual(doc.taken?.[NOTE], [a.charId], 'recorded per player (OT3-165)');
  assert.deepEqual(await take(a.c, 3), { opId: 3, ok: false, reason: 'gone' });
  assert.deepEqual(await take(b.c, 4), { opId: 4, ok: false, reason: 'absent_in_phase' });
});

test('wired: a party follower sees the anchor\'s gift and lock but cannot take the gift', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  const f = await join('Fen');
  server.world.partyWorld = (p) => (p.charId === f.charId ? a.charId : undefined);
  server.phaseFacts.set(a.charId, CELL, NPC, { t: 'invDelta', items: { [GIFT]: 1 } });
  server.phaseFacts.set(a.charId, CELL, CHEST, { t: 'lock', level: 30 });
  await seedRow(server, NPC, [{ id: 'gold_001', n: 2 }]);
  await seedRow(server, CHEST, [{ id: 'gold_001', n: 2 }]);
  assert.deepEqual(await open(f.c, NPC), [{ id: 'gold_001', n: 2 }, { id: GIFT, n: 1 }]);
  assert.equal((await op(f.c, NPC, 'take', GIFT, 1)).ok, false, 'the anchor\'s quest item stays the anchor\'s');
  assert.equal((await op(f.c, NPC, 'take', 'gold_001', 2)).ok, true, 'the rest lands in the follower\'s own copy');
  assert.deepEqual(server.world.viewerFacts?.(a.charId, CELL)?.[NPC], { t: 'invDelta', items: { [GIFT]: 1 } });
  assert.equal((await op(f.c, CHEST, 'take', 'gold_001', 1)).reason, 'locked', 'the anchor\'s quest lock binds the follower');
  assert.deepEqual(await open(a.c, NPC), [{ id: 'gold_001', n: 2 }, { id: GIFT, n: 1 }], 'the anchor\'s copy is untouched');
});

// OT3-1619 (finding 150): a follower sees the anchor's WORLD (facts) but their OWN rows (hand
// unlocks, taken refs), the rows every server check reads; and a lock they pick themselves is
// open for them over the anchor's quest lock.
test('wired: a party follower\'s own picks and takes are theirs in the anchor\'s world; the anchor\'s picks are not', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  const f = await join('Fen');
  server.world.partyWorld = (p) => (p.charId === f.charId ? a.charId : undefined);
  server.phaseFacts.set(a.charId, CELL, CHEST, { t: 'lock', level: 30 });
  await seedRow(server, CHEST, [{ id: 'gold_001', n: 2 }]);
  const doc = await cellsOf(server).get(CELL);
  doc.locks[DOOR] = 50;
  // The anchor picks the door: open for the anchor only. The follower's body must agree with
  // the server, which judges the follower's swing by the follower's own rows.
  a.c.sendEvent('ObjectLock', { ref: R(refIdx(DOOR)), cellKey: CELL, hand: true });
  await until(() => doc.unlocked?.[DOOR]?.includes(a.charId) === true, 'anchor\'s pick');
  assert.deepEqual((await cellBody(f.c))['locks'][DOOR], { lockLevel: 50 }, 'the anchor\'s pick is not the follower\'s');
  // The follower picks the chest the anchor's quest locked: open for the follower.
  f.c.sendEvent('ObjectLock', { ref: R(refIdx(CHEST)), cellKey: CELL, hand: true });
  await until(() => doc.unlocked?.[CHEST]?.includes(f.charId) === true, 'follower\'s pick');
  assert.ok(unlocked((await cellBody(f.c))['locks'][CHEST]), 'their own pick is open in the body');
  assert.equal((await op(f.c, CHEST, 'take', 'gold_001', 1)).ok, true, 'and the server agrees: the take lands');
  assert.deepEqual(server.world.viewerFacts?.(a.charId, CELL)?.[CHEST], { t: 'lock', level: 30 }, 'the anchor\'s world keeps its lock');
  assert.deepEqual((await cellBody(a.c))['locks'][CHEST], { lockLevel: 30 }, 'still locked for the anchor');
  // The follower's own picks: open on every entry (before, the body carried the anchor's rows).
  f.c.sendEvent('ObjectLock', { ref: R(refIdx(DOOR)), cellKey: CELL, hand: true });
  await until(() => doc.unlocked?.[DOOR]?.includes(f.charId) === true, 'follower\'s door pick');
  doc.unlocked![DOOR] = [f.charId]; // the anchor's pick gone: only the follower's own row opens it
  assert.ok(unlocked((await cellBody(f.c))['locks'][DOOR]), 'the follower\'s own door pick');
  // A ref the follower took is gone for them; one only the anchor took is still there for them.
  (doc.taken ??= {})[NOTE] = [f.charId];
  assert.ok(((await cellBody(f.c))['deleted'] as string[]).includes(NOTE), 'their own take');
  doc.taken[NOTE] = [a.charId];
  assert.equal(((await cellBody(f.c))['deleted'] as string[]).includes(NOTE), false, 'the anchor\'s take is the anchor\'s');
});

test('wired: gifts and locks survive a restart', async () => {
  const dataDir = tmpDataDir();
  const tdir = tables();
  let server = await boot(dataDir, tdir);
  let a: Who;
  try {
    const c = await TestClient.connect(server.port);
    await c.joinAsNew('Avis');
    a = await enter(server, c, 'Avis');
    server.phaseFacts.set(a.charId, CELL, NPC, { t: 'invDelta', items: { [GIFT]: 1 } });
    server.phaseFacts.set(a.charId, CELL, DOOR, { t: 'lock', level: 0 });
    await seedRow(server, NPC, [{ id: 'gold_001', n: 5 }]);
    c.close();
    await c.closed;
  } finally {
    await server.close();
  }
  server = await boot(dataDir, tdir);
  try {
    const c = await TestClient.connect(server.port);
    await c.joinExisting('Avis');
    const back = await enter(server, c, 'Avis');
    const body = await cellBody(back.c);
    assert.deepEqual(body['containers'][NPC].items, [{ id: 'gold_001', n: 5 }, { id: GIFT, n: 1 }]);
    assert.ok(unlocked(body['locks'][DOOR]));
    assert.deepEqual(await open(back.c, NPC), [{ id: 'gold_001', n: 5 }, { id: GIFT, n: 1 }]);
    assert.equal((await op(back.c, NPC, 'take', GIFT, 1)).ok, true);
    assert.equal((await op(back.c, NPC, 'take', GIFT, 1)).ok, false);
    c.close();
  } finally {
    await server.close();
  }
});

test('wired: gap 1 -- A\'s quest UNLOCKS a content-locked chest and door: open for A, refused to B (server-side), nothing shared; B\'s hand pick opens it for B', async (t) => {
  const { server, join } = await world(t, { [LOCKED_CHEST]: { level: 50 }, [LOCKED_DOOR]: { level: 40, key: 'key_y' } });
  const a = await join('Avis');
  const b = await join('Brannoc');
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const doc = await seedRow(server, LOCKED_CHEST, [{ id: 'gold_001', n: 9 }]);
  // Before any quest: the content lock refuses everyone's open and take (a modified client).
  b.c.inbox.events.length = 0;
  b.c.sendEvent('ContainerOpen', { ref: R(refIdx(LOCKED_CHEST)), cellKey: CELL, contents: [] });
  await settle();
  assert.equal(b.c.inbox.events.some((e) => e.name === 'ContainerState'), false);

  b.c.inbox.events.length = 0;
  for (const ref of [LOCKED_CHEST, LOCKED_DOOR]) {
    a.c.sendEvent('ScriptEffect', { ref: R(refIdx(ref)), cellKey: CELL, kind: 'unlock', args: { level: 0 }, script: 'q' });
    await until(() => server.world.viewerFacts?.(a.charId, CELL)?.[ref] !== undefined, 'unlock fact');
    // A's own poll then reports the state its script left: a duplicate of the capture.
    a.c.sendEvent('ObjectLock', { ref: R(refIdx(ref)), cellKey: CELL });
  }
  await settle();
  assert.deepEqual(server.world.viewerFacts?.(a.charId, CELL)?.[LOCKED_CHEST], { t: 'lock', level: 0 });
  assert.equal(LOCKED_CHEST in doc.locks || LOCKED_DOOR in doc.locks, false, 'no shared locks row was written');
  assert.equal(b.c.inbox.events.some((e) => e.name === 'ObjectLock'), false, 'no ObjectLock reached B');
  const bBody = await cellBody(b.c);
  assert.equal(LOCKED_CHEST in bBody['locks'] || LOCKED_DOOR in bBody['locks'], false, 'B\'s cell state carries no unlock: B\'s engine keeps the content lock');
  assert.ok(unlocked((await cellBody(a.c))['locks'][LOCKED_CHEST]), 'A\'s cell state carries A\'s unlock');

  // The chest: A opens and takes; B is refused (no state, 'locked').
  assert.deepEqual(await open(a.c, LOCKED_CHEST), [{ id: 'gold_001', n: 9 }]);
  assert.equal((await op(a.c, LOCKED_CHEST, 'take', 'gold_001', 1)).ok, true);
  b.c.inbox.events.length = 0;
  b.c.sendEvent('ContainerOpen', { ref: R(refIdx(LOCKED_CHEST)), cellKey: CELL, contents: [] });
  await settle();
  assert.equal(b.c.inbox.events.some((e) => e.name === 'ContainerState'), false, 'no contents for B');
  assert.equal((await op(b.c, LOCKED_CHEST, 'take', 'gold_001', 1)).reason, 'locked');

  // The door: B's open swing is refused (not stored, relayed to nobody, the peer included);
  // A's is private (the peer only).
  a.c.inbox.events.length = peer.inbox.events.length = 0;
  b.c.sendEvent('DoorState', { ref: R(refIdx(LOCKED_DOOR)), cellKey: CELL, open: true });
  await settle();
  assert.equal(doc.doors[LOCKED_DOOR], undefined);
  assert.equal(a.c.inbox.events.some((e) => e.name === 'DoorState') || peer.inbox.events.some((e) => e.name === 'DoorState'), false, 'B\'s swing went nowhere');
  b.c.inbox.events.length = 0;
  a.c.sendEvent('DoorState', { ref: R(refIdx(LOCKED_DOOR)), cellKey: CELL, open: true });
  await peer.waitEvent('DoorState');
  await settle();
  assert.equal(b.c.inbox.events.some((e) => e.name === 'DoorState'), false, 'B never sees it swing open');
  assert.equal(doc.doors[LOCKED_DOOR], undefined);

  // B picks the chest by hand: B's own unlock (OT3-381), open for B from then on.
  b.c.sendEvent('ObjectLock', { ref: R(refIdx(LOCKED_CHEST)), cellKey: CELL, hand: true });
  await until(() => doc.unlocked?.[LOCKED_CHEST]?.includes(b.charId) === true, 'B\'s own unlock');
  assert.equal(LOCKED_CHEST in doc.locks, false, 'the shared row never moved');
  assert.deepEqual(await open(b.c, LOCKED_CHEST), [{ id: 'gold_001', n: 9 }], 'B\'s own copy (OT3-82): A took from A\'s');
  assert.equal((await op(b.c, LOCKED_CHEST, 'take', 'gold_001', 1)).ok, true);
});

test('wired: gap 2 -- a gift on a never-opened chest reaches its owner\'s cell state as invDeltas; a human seed does not double it; taken once', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  server.phaseFacts.set(a.charId, CELL, CHEST, { t: 'invDelta', items: { [GIFT]: 1, gold_001: -2 } });
  const body = await cellBody(a.c);
  assert.deepEqual(body['invDeltas'], { [CHEST]: { [GIFT]: 1, gold_001: -2 } });
  assert.equal(CHEST in body['containers'], false);
  // A's client laid it over its content copy (gold 5 -> 3, + the key); A opens it (first open):
  // the row is the BASE, A sees base + delta.
  a.c.inbox.events.length = 0;
  a.c.sendEvent('ContainerOpen', { ref: R(refIdx(CHEST)), cellKey: CELL, contents: [{ id: 'gold_001', n: 3 }, { id: GIFT, n: 1 }] });
  const st = ((await a.c.waitEvent('ContainerState')).value as { items: Items }).items;
  const doc = await cellsOf(server).get(CELL);
  assert.deepEqual(doc.containers[CHEST]!.items, [{ id: 'gold_001', n: 5 }], 'the seed is the world\'s: A\'s delta taken back out');
  assert.deepEqual(st, [{ id: 'gold_001', n: 3 }, { id: GIFT, n: 1 }], 'shown once');
  const after = await cellBody(a.c);
  assert.equal(after['invDeltas'], undefined, 'a row now: the delta rides on it instead');
  assert.deepEqual(after['containers'][CHEST].items, [{ id: 'gold_001', n: 3 }, { id: GIFT, n: 1 }]);
  assert.equal((await op(a.c, CHEST, 'take', GIFT, 1)).ok, true);
  assert.equal((await op(a.c, CHEST, 'take', GIFT, 1)).ok, false, 'once');
  assert.deepEqual(server.world.viewerFacts?.(a.charId, CELL)?.[CHEST], { t: 'invDelta', items: { gold_001: -2 } });
  assert.deepEqual(doc.containers[CHEST]!.items, [{ id: 'gold_001', n: 5 }]);
  // A gift on a ref with no row, taken through the no-row path: the cell state stops naming it.
  server.phaseFacts.set(a.charId, CELL, NOTE, { t: 'invDelta', items: { note_x: 1 } });
  assert.deepEqual((await cellBody(a.c))['invDeltas'], { [NOTE]: { note_x: 1 } });
  assert.equal((await op(a.c, NOTE, 'take', 'note_x', 1)).ok, true);
  assert.equal((await cellBody(a.c))['invDeltas'], undefined);
});

test('wired: gap 2 -- the peer seeds a row before A\'s attributed report arrives: the seed is corrected', async (t) => {
  const { server, join } = await world(t);
  const a = await join('Avis');
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  // The peer's copy ran the dialogue result's AddItem (unattributed) and its echo seeded the row.
  giveEffect(peer);
  await settle(50);
  peer.sendEvent('ContainerOpen', { ref: R(refIdx(NPC)), cellKey: CELL, contents: [{ id: 'gold_001', n: 5 }, { id: GIFT, n: 1 }] });
  await peer.waitEvent('ContainerState');
  const doc = await cellsOf(server).get(CELL);
  assert.deepEqual(doc.containers[NPC]!.items, [{ id: 'gold_001', n: 5 }, { id: GIFT, n: 1 }], 'the race: seeded with the gift');
  giveEffect(a.c); // A's attributed report, late
  await until(() => doc.containers[NPC]!.items.length === 1, 'the seed corrected');
  assert.deepEqual(doc.containers[NPC]!.items, [{ id: 'gold_001', n: 5 }]);
  assert.deepEqual(doc.containers[NPC]!.origin, [{ id: 'gold_001', n: 5 }]);
  assert.deepEqual(server.world.viewerFacts?.(a.charId, CELL)?.[NPC], { t: 'invDelta', items: { [GIFT]: 1 } });
  assert.deepEqual(await open(a.c, NPC), [{ id: 'gold_001', n: 5 }, { id: GIFT, n: 1 }], 'A sees it once');
});
