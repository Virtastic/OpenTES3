// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-800: AN MWSCRIPT GLOBAL IS ONE VARIABLE, WHATEVER ITS CASE. The engine names a global in two
// spellings: a Lua-side write by name reports it as given ("Rent_Vos_Varo"), and every mwscript
// write and the store's pairs lowercase it ("rent_vos_varo"). The character's doc was keyed by the
// name as sent, so one global became two values: only one moved after that, and the join's
// GlobalVarSync replayed both, in key order, so the stale spelling could win the restore (s862/s863:
// the client's engine at 0 and 3, its mirror still at the sentinel -7). The server must never hand
// a writer back a value older than its own write, under any spelling.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Quests, putDocGlobal, oneKeyPerGlobal } from '../src/core/quests';
import type { Player, Roster } from '../src/core/players';

type Sent = { name: string; body: Record<string, unknown> };
function fake(id: number, system = false): Player {
  const sent: Sent[] = [];
  return {
    id, name: `P${id}`, accountKey: `p${id}`, charId: `c${id}`, inWorld: true, cellKey: '0,0', system,
    peer: { sendEvent: (name: string, body: Record<string, unknown>) => sent.push({ name, body }), sent },
  } as unknown as Player;
}
const sentOf = (p: Player, name: string) =>
  (p.peer as unknown as { sent: Sent[] }).sent.filter((e) => e.name === name).map((e) => e.body);
const ev = (o: Record<string, unknown>) => new Map(Object.entries(o)) as never;
const spellings = (g: Record<string, number> | undefined, lower: string) =>
  Object.entries(g ?? {}).filter(([k]) => k.toLowerCase() === lower);

const SCRATCH = 'rent_vos_varo'; // a story global (pub_vos_varo reads and writes it)
const AMBIENT = 'ambient_glob';

function harness() {
  const players = new Map<number, Player>();
  const docs = new Map<string, { globals?: Record<string, number> }>();
  const shared: { globals: Record<string, { value: number; seq: number }>; campaignGlobals?: Record<string, number> } = { globals: {} };
  const roster = {
    get: (id: number) => players.get(id),
    inWorld: () => [...players.values()],
    humansInWorld: () => [...players.values()].filter((p) => !p.system),
  } as unknown as Roster;
  const peer = fake(99, true);
  players.set(99, peer);
  const quests = new Quests({
    roster,
    cells: { worldShared: () => shared, saveShared: () => {}, worldM7: () => ({ time: { daysPassed: 0, hour: 9 } }) },
    players: {
      getCached: (id: string) => docs.get(id),
      update: (id: string, fn: (d: object) => void) => { const d = docs.get(id) ?? {}; fn(d); docs.set(id, d); },
    },
    regressAllowed: () => false,
    worldGlobals: [],
    worldPeer: () => peer,
    allPeers: () => [peer],
    storyGlobals: () => new Set([SCRATCH]),
  } as unknown as ConstructorParameters<typeof Quests>[0]);
  const add = (id: number) => { const p = fake(id); players.set(id, p); return p; };
  return { quests, peer, add, docs, shared };
}

test('a story global written under two spellings is one value on the character, and the writer never hears an older one', () => {
  const h = harness();
  const a = h.add(1);
  // _mwread: the sentinel by the record's spelling, then the scripted Set (lowercased by mwscript).
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: 'Rent_Vos_Varo', value: -7, seq: 1 }));
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: 'rent_vos_varo', value: 0, seq: 1 }));
  const kept = spellings(h.docs.get('c1')?.globals, SCRATCH);
  assert.equal(kept.length, 1, `one key per global on the doc: ${JSON.stringify(kept)}`);
  assert.equal(kept[0]![1], 0, 'the latest write is the value');
  assert.equal(sentOf(a, 'GlobalVarUpdate').length, 0, 'the writer is sent nothing back for its own story write');
  // The next join restores the latest write, under one spelling only.
  h.quests.sendGlobalSync(a);
  const sync = sentOf(a, 'GlobalVarSync').at(-1) as { globals: Record<string, number> };
  const synced = spellings(sync.globals, SCRATCH);
  assert.equal(synced.length, 1, `the sync carries one spelling: ${JSON.stringify(synced)}`);
  assert.equal(synced[0]![1], 0, 'and it is the writer\'s latest value, never the sentinel');
  // The other order too (a mwscript write, then a Lua-side one).
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: 'RENT_VOS_VARO', value: 3 }));
  assert.deepEqual(spellings(h.docs.get('c1')?.globals, SCRATCH), [['RENT_VOS_VARO', 3]]);
});

test('a doc saved before OT3-800 with two spellings syncs the engine\'s own (lowercase) one', () => {
  const h = harness();
  const a = h.add(1);
  h.docs.set('c1', { globals: { Rent_Vos_Varo: -7, rent_vos_varo: 3, Other_Glob: 2 } });
  h.quests.sendGlobalSync(a);
  const sync = sentOf(a, 'GlobalVarSync').at(-1) as { globals: Record<string, number> };
  assert.deepEqual(spellings(sync.globals, SCRATCH), [['rent_vos_varo', 3]]);
  assert.equal(sync.globals['Other_Glob'], 2, 'a global with one spelling is untouched');
  assert.deepEqual(spellings(h.docs.get('c1')?.globals, SCRATCH).length, 2, 'the sync does not rewrite the doc');
});

test('the peer\'s seed and a peer write credited to a character keep one spelling too', () => {
  const h = harness();
  const a = h.add(1);
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: 'Ambient_Glob', value: 1 }));
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: AMBIENT, value: 2 }));
  assert.deepEqual(spellings(h.shared.campaignGlobals, AMBIENT), [[AMBIENT, 2]]);
  h.docs.set('c1', { globals: { Rent_Vos_Varo: -7 } });
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', ev({ name: SCRATCH, value: 5, charId: 'c1', by: 1 }));
  assert.deepEqual(spellings(h.docs.get('c1')?.globals, SCRATCH), [[SCRATCH, 5]]);
});

test('putDocGlobal / oneKeyPerGlobal', () => {
  const g: Record<string, number> = { Foo: 1, bar: 2 };
  putDocGlobal(g, 'foo', 3);
  assert.deepEqual(g, { bar: 2, foo: 3 });
  putDocGlobal(g, 'foo', 4);
  assert.deepEqual(g, { bar: 2, foo: 4 });
  const a: Record<string, number> = { Foo: 1, foo: 2, FOO: 3, x: 9 };
  oneKeyPerGlobal(a);
  assert.deepEqual(a, { foo: 2, x: 9 });
  const b: Record<string, number> = { Foo: 1, FOO: 3 };
  oneKeyPerGlobal(b);
  assert.deepEqual(Object.keys(b).length, 1, 'no lowercase spelling: one of them is kept');
});
