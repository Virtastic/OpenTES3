// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-283: peer events carry the causing character. The sim peer runs every player's world
// scripts; its engine keeps the causing player through a script run (a forwarded activation, a
// started global, an avatar's kill) and stamps that player's id as `by`. The server maps it to
// the character and credits only them. A human sender is always its own causer.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Quests, MAX_DOC_QUESTS, MAX_DOC_GLOBALS, MAX_DOC_FACTIONS, MAX_CAMPAIGN_GLOBALS } from '../src/core/quests';
import { causerOf } from '../src/core/causer';
import { metrics } from '../src/metrics';
import { startServer } from '../src/server';
import type { ScriptEffect, CausedObjectEvent } from '../src/core/worldstate';
import type { Player, Roster } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';

type Sent = { name: string; body: Record<string, unknown> };
function fake(id: number, cellKey: string, system = false): Player {
  const sent: Sent[] = [];
  return {
    id, name: `P${id}`, accountKey: `acct${id}`, charId: `char${id}`, inWorld: true, cellKey, system,
    peer: { sendEvent: (name: string, body: Record<string, unknown>) => sent.push({ name, body }), sent },
  } as unknown as Player;
}
const sentOf = (p: Player, name: string) =>
  (p.peer as unknown as { sent: Sent[] }).sent.filter((e) => e.name === name).map((e) => e.body);
const L = (o: Record<string, unknown>) => {
  const m = new Map<string, unknown>();
  for (const [k, v] of Object.entries(o)) m.set(k, Array.isArray(v) ? new Map(v.map((x, i) => [i + 1, x])) : v);
  return m as never;
};

function harness(opts: { worldGlobals?: string[] } = {}) {
  const players = new Map<number, Player>();
  const docs = new Map<string, Record<string, unknown>>();
  const roster = {
    get: (id: number) => players.get(id),
    inWorld: () => [...players.values()],
    humansInWorld: () => [...players.values()].filter((p) => !p.system),
  } as unknown as Roster;
  const peer = fake(99, '0,0', true);
  players.set(99, peer);
  const shared = { globals: {} as Record<string, unknown>, scripts: [] as string[] };
  const quests = new Quests({
    roster,
    ...(opts.worldGlobals ? { worldGlobals: opts.worldGlobals } : {}),
    holderOf: () => 99,
    peerFor: () => peer,
    worldPeer: () => peer,
    scriptClasses: () => ({ world: ['sleepers_script'], client: [], both: [] }), // OT3-564: ScriptStart needs a world-class id
    regressAllowed: () => false,
    cells: { worldShared: () => shared, saveShared: () => {}, markSharedDirty: () => {},
      worldM7: () => ({ time: { gameHour: 9, day: 16, month: 8, year: 427 } }) },
    players: {
      getCached: (charId: string) => docs.get(charId),
      update: (charId: string, fn: (d: Record<string, unknown>) => void) => {
        const d = docs.get(charId) ?? {};
        docs.set(charId, d);
        fn(d);
      },
    },
  } as unknown as ConstructorParameters<typeof Quests>[0]);
  const add = (id: number, cellKey = '0,0') => { const p = fake(id, cellKey); players.set(id, p); return p; };
  return { quests, peer, add, docs, players };
}

const REF = { __refnum: { index: 1234, contentFile: 0 } };

test('causerOf: a human is its own causer, the peer names one by player id', () => {
  const h = harness();
  const alice = h.add(1);
  h.add(2);
  assert.deepEqual(causerOf(alice, L({ by: 2 }), h.players as never as Roster), { causerCharId: 'char1', causerId: 1, source: 'human' },
    "a human's by is ignored");
  const roster = { get: (id: number) => h.players.get(id) };
  assert.deepEqual(causerOf(h.peer, L({ by: 2 }), roster), { causerCharId: 'char2', causerId: 2, source: 'peer' });
  assert.deepEqual(causerOf(h.peer, L({ by: 99 }), roster), { source: 'unknown' }, 'the peer itself is no causer');
  assert.deepEqual(causerOf(h.peer, L({ by: 7 }), roster), { source: 'unknown' }, 'a player who left');
  assert.deepEqual(causerOf(h.peer, L({}), roster), { source: 'unattributed' });
  assert.deepEqual(causerOf(h.peer, L({ charId: 'char2' }), roster), { causerCharId: 'char2', source: 'peer_charid' });
});

test('activation -> attributed journal: the forwarded activation carries by, the peer journal entry credits that character only', () => {
  const h = harness();
  const alice = h.add(1, 'balmora, guild of mages');
  const bob = h.add(2, 'balmora, guild of mages');
  h.docs.set('char2', { journal: { ms_lookout: 10 } }); // Bob has the quest; the fallback would credit him
  h.quests.handleEvent(alice, 'ScriptActivate', L({ ref: REF, cellKey: 'balmora, guild of mages' }));
  assert.deepEqual(sentOf(h.peer, 'ScriptActivate'), [{ ref: REF, cellKey: 'balmora, guild of mages', by: 1 }]);
  // The script that consumed the activation wrote the journal; the peer stamps Alice's id.
  h.quests.handleEvent(h.peer, 'JournalEntry', L({ questId: 'ms_lookout', index: 20, by: 1 }));
  assert.equal((h.docs.get('char1')?.journal as Record<string, number>)?.ms_lookout, 20);
  assert.equal((h.docs.get('char2')?.journal as Record<string, number>)?.ms_lookout, 10, 'Bob is not credited');
  assert.deepEqual(sentOf(alice, 'JournalEntry'), [{ questId: 'ms_lookout', index: 20 }]);
  assert.deepEqual(sentOf(bob, 'JournalEntry'), []);
});

test('StartScript -> attributed global: ScriptStart carries by; the global it writes and the scripts diff credit the starter', () => {
  const h = harness();
  const alice = h.add(1);
  const bob = h.add(2);
  h.quests.handleEvent(alice, 'ScriptStart', L({ script: 'Sleepers_Script' }));
  assert.deepEqual(sentOf(h.peer, 'ScriptStart'), [{ script: 'sleepers_script', by: 1 }]);
  // The started global runs as Alice's: its write carries her id.
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', L({ name: 'SleeperAttack', value: 1, by: 1 }));
  assert.equal((h.docs.get('char1')?.globals as Record<string, number>)?.SleeperAttack, 1);
  assert.equal(h.docs.get('char2')?.globals, undefined);
  assert.deepEqual(sentOf(bob, 'GlobalVarUpdate'), []);
  // The peer's running-scripts diff has no by; the server remembers who started it.
  h.quests.handleEvent(h.peer, 'GlobalScriptsUpdate', L({ started: ['sleepers_script'] }));
  assert.deepEqual(h.docs.get('char1')?.scripts, ['sleepers_script']);
  assert.equal(h.docs.get('char2')?.scripts, undefined);
});

test('a human sender is the causer: its by / charId cannot credit someone else', () => {
  const h = harness();
  const alice = h.add(1);
  h.add(2);
  const before = metrics.eventCausers.get({ event: 'JournalEntry', source: 'human' }) ?? 0;
  h.quests.handleEvent(alice, 'GlobalVarUpdate', L({ name: 'SomeStoryGlobal', value: 3, by: 2, charId: 'char2' }));
  assert.equal((h.docs.get('char1')?.globals as Record<string, number>)?.SomeStoryGlobal, 3);
  assert.equal(h.docs.get('char2'), undefined);
  h.quests.handleEvent(alice, 'JournalEntry', L({ questId: 'a1_1_findspymaster', index: 1 }));
  assert.equal((metrics.eventCausers.get({ event: 'JournalEntry', source: 'human' }) ?? 0) - before, 1);
});

test('unattributed fallback: a peer journal entry with no by still lands (on whoever has the quest) and is counted', () => {
  const h = harness();
  const alice = h.add(1);
  h.add(2);
  h.docs.set('char1', { journal: { ms_lookout: 10 } });
  const before = metrics.eventCausers.get({ event: 'JournalEntry', source: 'unattributed' }) ?? 0;
  const gone = metrics.eventCausers.get({ event: 'JournalEntry', source: 'unknown' }) ?? 0;
  h.quests.handleEvent(h.peer, 'JournalEntry', L({ questId: 'ms_lookout', index: 30 }));
  assert.equal((h.docs.get('char1')?.journal as Record<string, number>)?.ms_lookout, 30, 'the existing fallback still credits');
  assert.equal(h.docs.get('char2')?.journal, undefined);
  assert.deepEqual(sentOf(alice, 'JournalEntry'), [{ questId: 'ms_lookout', index: 30 }]);
  assert.equal((metrics.eventCausers.get({ event: 'JournalEntry', source: 'unattributed' }) ?? 0) - before, 1);
  // A by naming a player who left is unattributed too, never misfiled on the fallback.
  h.quests.handleEvent(h.peer, 'JournalEntry', L({ questId: 'ms_lookout', index: 40, by: 7 }));
  assert.equal((h.docs.get('char1')?.journal as Record<string, number>)?.ms_lookout, 40);
  assert.equal((metrics.eventCausers.get({ event: 'JournalEntry', source: 'unknown' }) ?? 0) - gone, 1);
});

async function until(cond: () => boolean, what: string, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

test('kill -> attributed effect, and one causerCharId shape for human and peer object events', async (t) => {
  const PEER_PASS = 'peer-secret';
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } },
  });
  t.after(() => server.close());
  const effects: ScriptEffect[] = [];
  const objects: CausedObjectEvent[] = [];
  server.world.onScriptEffect = (e) => effects.push(e);
  server.world.onCausedObjectEvent = (e) => objects.push(e);

  const alice = await TestClient.connect(server.port);
  t.after(() => alice.close());
  const { playerId: aliceId } = await alice.joinAsNew('Alice');
  alice.sendCellChange('0,0', 0, 0, 0);
  await alice.waitEvent('PlayerCellChange');
  const aliceChar = server.roster.get(aliceId)?.charId;
  assert.ok(aliceChar);

  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  // Alice's avatar killed the NPC on the peer; its OnDeath ran as hers and disabled a ref and
  // took an item: the peer's events carry by = Alice.
  peer.sendEvent('ScriptEffect', { ref: REF, cellKey: '-3,2', kind: 'removeitem', args: { item: 'key_x', count: 1 }, script: 'deathscript', by: aliceId });
  peer.sendEvent('ObjectEnabled', { ref: REF, cellKey: '-3,2', enabled: false, script: 'deathscript', by: aliceId });
  peer.sendEvent('ScriptEffect', { ref: REF, cellKey: '-3,2', kind: 'kill', args: {} }); // nobody known
  await until(() => effects.length === 2 && objects.length === 1, 'the peer events');
  assert.equal(effects[0]?.causerCharId, aliceChar, 'the kill-caused effect is Alice\'s');
  assert.equal(effects[1]?.causerCharId, undefined, 'unattributed, still accepted');
  assert.deepEqual(objects[0], { event: 'ObjectEnabled', cellKey: '-3,2', key: 'c:1234:0', causerCharId: aliceChar });

  // Alice's own client: a dialogue result's effect is hers whatever `by` it claims.
  alice.sendEvent('ScriptEffect', { ref: REF, cellKey: '0,0', kind: 'additem', args: { item: 'gold_001', count: 5 }, script: '@dialogue:fargoth', by: 4242 });
  alice.sendEvent('ObjectEnabled', { ref: { __refnum: { index: 55, contentFile: 0 } }, cellKey: '0,0', enabled: false });
  await until(() => effects.length === 3 && objects.length === 2, 'the human events');
  assert.equal(effects[2]?.causerCharId, aliceChar);
  assert.equal(objects[1]?.causerCharId, aliceChar);
});

test('OT3-565: a human cannot grow its journal, globals or factions, nor the campaign seed, past the caps; a world-global seq leads by a bounded step', () => {
  const h = harness({ worldGlobals: ['mp_world_gate'] });
  const a = h.add(1);
  const doc = (): Record<string, Record<string, unknown>> => h.docs.get('char1') as never;
  h.docs.set('char1', {
    journal: Object.fromEntries(Array.from({ length: MAX_DOC_QUESTS }, (_, i) => [`q${i}`, 10])),
    globals: Object.fromEntries(Array.from({ length: MAX_DOC_GLOBALS }, (_, i) => [`g${i}`, 1])),
    factions: Object.fromEntries(Array.from({ length: MAX_DOC_FACTIONS }, (_, i) => [`f${i}`, { rank: 1 }])),
  });
  h.quests.handleEvent(a, 'JournalEntry', L({ questId: 'brand_new_quest', index: 10 }));
  h.quests.handleEvent(a, 'GlobalVarUpdate', L({ name: 'brandnewglobal', value: 1 }));
  h.quests.handleEvent(a, 'FactionUpdate', L({ factionId: 'brandnewfaction', rank: 1 }));
  assert.equal(doc().journal!['brand_new_quest'], undefined);
  assert.equal(doc().globals!['brandnewglobal'], undefined);
  assert.equal(doc().factions!['brandnewfaction'], undefined);
  assert.equal(Object.keys(doc().journal!).length, MAX_DOC_QUESTS);
  // An id already there still updates.
  h.quests.handleEvent(a, 'JournalEntry', L({ questId: 'q1', index: 20 }));
  assert.equal(doc().journal!['q1'], 20);
  // The shared seed every peer boots from (written by a human's non-story global).
  const b = h.add(2);
  for (let p = 0; p < 3; p++) {
    const w = p === 0 ? b : h.add(3 + p);
    for (let i = 0; i < MAX_DOC_GLOBALS; i++) h.quests.handleEvent(w, 'GlobalVarUpdate', L({ name: `c${p}_${i}`, value: 1 }));
  }
  const shared = (h.quests as unknown as { ctx: { cells: { worldShared(): { campaignGlobals?: Record<string, number> } } } }).ctx.cells.worldShared();
  assert.ok(Object.keys(shared.campaignGlobals ?? {}).length <= MAX_CAMPAIGN_GLOBALS);
  // seq=1e300 on an operator-listed world global: OT3-535 decision 3 makes every world global
  // peer-only (OT3-575), so a human's write is refused and stores nothing at all: no seq lockout.
  const refusedBefore = metrics.protocolErrors.get({ kind: 'world_global_client_write' }) ?? 0;
  h.quests.handleEvent(b, 'GlobalVarUpdate', L({ name: 'mp_world_gate', value: 1, seq: 1e300 }));
  assert.equal((shared as unknown as { globals: Record<string, unknown> }).globals['mp_world_gate'], undefined, 'a human wrote an operator world global');
  assert.equal((metrics.protocolErrors.get({ kind: 'world_global_client_write' }) ?? 0) - refusedBefore, 1, 'counted');
  // The peer's write is the world's, at its own seq.
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', L({ name: 'mp_world_gate', value: 1, seq: 4 }));
  assert.deepEqual((shared as unknown as { globals: Record<string, unknown> }).globals['mp_world_gate'], { value: 1, seq: 4 });
});

test('OT3-535 decision 3: an operator-listed [sharing].worldGlobals name is peer-only; the writer gets the stored value back', () => {
  const h = harness({ worldGlobals: ['MP_Dialogue_Only'] });
  const a = h.add(1);
  const b = h.add(2);
  const shared = (h.quests as unknown as { ctx: { cells: { worldShared(): { globals: Record<string, { value: number; seq: number }> } } } }).ctx.cells.worldShared();
  h.quests.handleEvent(a, 'GlobalVarUpdate', L({ name: 'mp_dialogue_only', value: 5, seq: 1 }));
  assert.equal(Object.keys(shared.globals).length, 0, 'nothing stored');
  assert.equal(sentOf(b, 'GlobalVarUpdate').length, 0, 'nothing relayed');
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', L({ name: 'mp_dialogue_only', value: 2, seq: 2 }));
  assert.ok(sentOf(b, 'GlobalVarUpdate').some((e) => e['name'] === 'mp_dialogue_only' && e['value'] === 2), 'the peer\'s write relays');
  h.quests.handleEvent(a, 'GlobalVarUpdate', L({ name: 'mp_dialogue_only', value: 9, seq: 50 }));
  assert.equal(shared.globals['mp_dialogue_only']?.value, 2);
  const back = sentOf(a, 'GlobalVarUpdate').at(-1)!;
  assert.deepEqual([back['name'], back['value']], ['mp_dialogue_only', 2], "the writer's engine goes back to the world's value");
});

test("OT3-575: a human cannot write the realm's weather, blight or Ghostfence; the peer can, and the writer is put back", () => {
  const h = harness();
  const a = h.add(1);
  const b = h.add(2);
  const shared = (h.quests as unknown as { ctx: { cells: { worldShared(): { globals: Record<string, { value: number; seq: number }> } } } }).ctx.cells.worldShared();
  const before = metrics.protocolErrors.get({ kind: 'world_global_client_write' }) ?? 0;
  for (const name of ['ghostfence', 'blightdisease', 'weather', 'nextweather', 'currentweather', 'weatherregion', 'gamehourlast', 'GhostFence']) {
    h.quests.handleEvent(a, 'GlobalVarUpdate', L({ name, value: 7, seq: 1 }));
  }
  assert.deepEqual(Object.keys(shared.globals), [], 'nothing stored for the world');
  assert.equal(sentOf(b, 'GlobalVarUpdate').length, 0, 'nothing relayed to the other player');
  assert.equal(sentOf(h.peer, 'GlobalVarUpdate').length, 0, 'nor to the peer');
  assert.equal((metrics.protocolErrors.get({ kind: 'world_global_client_write' }) ?? 0) - before, 8, 'each refusal counted');
  // The peer's own world-script write is the world's: stored and relayed to the humans.
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', L({ name: 'GhostFence', value: 2, seq: 3 }));
  assert.equal(shared.globals['GhostFence']?.value, 2);
  assert.ok(sentOf(a, 'GlobalVarUpdate').some((e) => e['name'] === 'GhostFence' && e['value'] === 2));
  // A human trying to take it down again is answered with the world's value and changes nothing.
  const n = sentOf(b, 'GlobalVarUpdate').length;
  h.quests.handleEvent(a, 'GlobalVarUpdate', L({ name: 'ghostfence', value: 0, seq: 99 }));
  assert.equal(shared.globals['GhostFence']?.value, 2);
  assert.equal(sentOf(b, 'GlobalVarUpdate').length, n, 'not relayed');
  const back = sentOf(a, 'GlobalVarUpdate').at(-1)!;
  assert.deepEqual([back['name'], back['value']], ['ghostfence', 2], "the writer's engine goes back to the world's value");
});
