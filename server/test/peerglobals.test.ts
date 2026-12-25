// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-284: with script classes in force the sim peer holds no character quest state. It is
// seeded with world globals only, a human's story-global write stays that character's (never
// relayed to a peer or another human), and a peer story write naming no character is dropped,
// not credited by fallback. With script classes off (or no table) every rule is today's.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Quests } from '../src/core/quests';
import { ContentTable } from '../src/core/content-table';
import { tmpDataDir } from './helpers';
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

const STORY = 'ms_quest_state';
const AMBIENT = 'ambient_glob'; // a GLOB no quest script touches (not random100: a per-frame dice roll that never travels, OT3-528)
const WORLD = 'mp_world_flag';

function harness(story: ReadonlySet<string> | undefined, isolate?: ReadonlySet<string>,
  fight?: { actors: Record<string, string[]>; fighters: () => Player[] }) {
  const players = new Map<number, Player>();
  const docs = new Map<string, { globals?: Record<string, number>; journal?: Record<string, number> }>();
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
    worldGlobals: [WORLD],
    worldPeer: () => peer,
    allPeers: () => [peer],
    storyGlobals: () => story,
    peerStoryWrites: () => isolate,
    ...(fight ? { actorStoryGlobals: (rid: string) => (fight.actors[rid] ? new Set(fight.actors[rid]) : undefined), storyFighters: () => fight.fighters() } : {}),
  } as unknown as ConstructorParameters<typeof Quests>[0]);
  const add = (id: number) => { const p = fake(id); players.set(id, p); return p; };
  return { quests, peer, add, docs, shared };
}

// The scanner's shape: story globals are what client-class scripts read or write.
const table = (): ReadonlySet<string> => new Set([STORY]);

test('content table: storyGlobals come from client-class scripts in script-classes.json', async () => {
  const ct = await ContentTable.load(tmpDataDir());
  assert.equal(ct.storyGlobals, undefined, 'no table, no story set');
  ct.setScriptClasses({
    questscript: { run: 'client', analysis: { globalsRead: ['MS_Quest_State'], globalsWritten: ['other_q'] } },
    ambient: { run: 'world', analysis: { globalsRead: [AMBIENT] } },
  } as never);
  assert.deepEqual([...(ct.storyGlobals ?? [])].sort(), ['ms_quest_state', 'other_q']);
});

test('two characters at different stages share a cell: neither moves the other, the peer gets neither', () => {
  const h = harness(table());
  const a = h.add(1);
  const b = h.add(2);
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: STORY, value: 10 }));
  h.quests.handleEvent(b, 'GlobalVarUpdate', ev({ name: STORY, value: 50 }));
  assert.equal(h.docs.get('c1')?.globals?.[STORY], 10);
  assert.equal(h.docs.get('c2')?.globals?.[STORY], 50);
  for (const p of [h.peer, a, b]) assert.deepEqual(sentOf(p, 'GlobalVarUpdate'), [], 'nobody hears a story write');
  assert.equal(h.shared.campaignGlobals?.[STORY], undefined, 'not the peer seed');

  // A peer write credited to A (charId) reaches A only; one naming nobody is dropped.
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', ev({ name: STORY, value: 20, by: 1 }));
  assert.equal(h.docs.get('c1')?.globals?.[STORY], 20);
  assert.equal(h.docs.get('c2')?.globals?.[STORY], 50);
  assert.deepEqual(sentOf(b, 'GlobalVarUpdate'), []);
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', ev({ name: STORY, value: 99 }));
  assert.equal(h.docs.get('c1')?.globals?.[STORY], 20);
  assert.equal(h.docs.get('c2')?.globals?.[STORY], 50);
  assert.equal(h.shared.campaignGlobals?.[STORY], undefined);

  // A pre-split campaign map holding a story value is filtered out of the peer's sync.
  h.shared.campaignGlobals = { [STORY]: 7, [AMBIENT]: 3 };
  h.quests.sendGlobalSync(h.peer);
  const sync = sentOf(h.peer, 'GlobalVarSync').at(-1) as { globals: Record<string, number> };
  assert.equal(sync.globals[STORY], undefined);
  assert.equal(sync.globals[AMBIENT], 3, 'a global no quest script touches still seeds the peer');
});

test('a peer journal entry naming no character is dropped with script classes on', () => {
  const h = harness(table());
  const a = h.add(1);
  h.docs.set('c1', { journal: { ms_q: 10 } });
  h.quests.handleEvent(h.peer, 'JournalEntry', ev({ questId: 'ms_q', index: 20 }));
  assert.equal(h.docs.get('c1')?.journal?.['ms_q'], 10, 'no fallback credit');
  h.quests.handleEvent(h.peer, 'JournalEntry', ev({ questId: 'ms_q', index: 20, by: 1 }));
  assert.equal(h.docs.get('c1')?.journal?.['ms_q'], 20, 'a named causer is credited');
  assert.equal(sentOf(a, 'JournalEntry').length, 1);
});

test('a world global is the peer\'s to write and reaches every client (OT3-535 decision 3)', () => {
  const h = harness(table());
  const a = h.add(1);
  const b = h.add(2);
  // A human's write is refused: nothing reaches the peer or the other client.
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: WORLD, value: 5, seq: 1 }));
  for (const p of [h.peer, b]) assert.deepEqual(sentOf(p, 'GlobalVarUpdate'), []);
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', ev({ name: WORLD, value: 1, seq: 1 }));
  for (const p of [a, b]) assert.deepEqual(sentOf(p, 'GlobalVarUpdate'), [{ name: WORLD, value: 1, seq: 1 }]);
  h.quests.sendGlobalSync(h.peer);
  const sync = sentOf(h.peer, 'GlobalVarSync').at(-1) as { globals: Record<string, number> };
  assert.equal(sync.globals[WORLD], 1);
});

test('script classes off (no story set): today\'s behaviour, campaign seed and fallback credit', () => {
  const h = harness(undefined);
  const a = h.add(1);
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: STORY, value: 10 }));
  assert.deepEqual(sentOf(h.peer, 'GlobalVarUpdate'), [{ name: STORY, value: 10 }], 'the peer hears it');
  assert.equal(h.shared.campaignGlobals?.[STORY], 10, 'and is seeded with it');
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', ev({ name: STORY, value: 30 }));
  assert.equal(h.shared.campaignGlobals?.[STORY], 30, 'an unattributed peer write still seeds the peer');
  assert.equal(h.docs.get('c1')?.globals?.[STORY], 10, 'and credits nobody, as before');
  h.quests.sendGlobalSync(h.peer);
  const sync = sentOf(h.peer, 'GlobalVarSync').at(-1) as { globals: Record<string, number> };
  assert.equal(sync.globals[STORY], 30);
  h.docs.set('c1', { journal: { ms_q: 10 } });
  h.quests.handleEvent(h.peer, 'JournalEntry', ev({ questId: 'ms_q', index: 20 }));
  assert.equal(h.docs.get('c1')?.journal?.['ms_q'], 20, 'the journal fallback still credits holders');
});

// OT3-284 with script classes OFF (the playtest's configuration): the peer still runs every quest
// script and keeps its union seed, but its write to a story global is never another character's.
test('script classes off, peerStoryIsolation: a peer story write never overrides a character\'s own', async () => {
  const { metrics } = await import('../src/metrics');
  const dropped0 = metrics.peerStoryDropped.get({ kind: 'global' }) ?? 0;
  const h = harness(undefined, table());
  const a = h.add(1);
  const b = h.add(2);
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: STORY, value: 10 }));
  assert.deepEqual(sentOf(h.peer, 'GlobalVarUpdate'), [{ name: STORY, value: 10 }], 'the peer still hears it (it runs the script)');
  // OT3-278: but it is never the peer's SEED (one player's ending became every later player's).
  assert.equal(h.shared.campaignGlobals?.[STORY], undefined, 'and is not seeded with it');

  // The peer's copy of a quest script writes the global for nobody in particular: dropped, counted.
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', ev({ name: STORY, value: 50 }));
  const dropped1 = metrics.peerStoryDropped.get({ kind: 'global' }) ?? 0;
  assert.equal(dropped1 - dropped0, 1, 'omwmp_peer_story_dropped_total{kind="global"}');
  // ...and does NOT own the name: B's own write inside INPUT_DRIVING_MS lands on B and is not reverted.
  h.quests.handleEvent(b, 'GlobalVarUpdate', ev({ name: STORY, value: 20 }));
  assert.equal(h.docs.get('c2')?.globals?.[STORY], 20);
  assert.deepEqual(sentOf(b, 'GlobalVarUpdate'), [], 'B is not told the peer\'s value');
  assert.equal(h.docs.get('c1')?.globals?.[STORY], 10, 'A untouched');

  // Attributed to A: A alone.
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', ev({ name: STORY, value: 30, by: 1 }));
  assert.equal(h.docs.get('c1')?.globals?.[STORY], 30);
  assert.equal(h.docs.get('c2')?.globals?.[STORY], 20);
  assert.deepEqual(sentOf(b, 'GlobalVarUpdate'), []);
  // ...and still does not own it against B.
  h.quests.handleEvent(b, 'GlobalVarUpdate', ev({ name: STORY, value: 21 }));
  assert.equal(h.docs.get('c2')?.globals?.[STORY], 21);
});

test('script classes off, isolation: a non-story global keeps the peer-wins rule', () => {
  const h = harness(undefined, table());
  const b = h.add(2);
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', ev({ name: AMBIENT, value: 5 }));
  h.quests.handleEvent(b, 'GlobalVarUpdate', ev({ name: AMBIENT, value: 6 }));
  assert.equal(h.docs.get('c2')?.globals?.[AMBIENT], undefined, 'the peer owns it for INPUT_DRIVING_MS');
  assert.deepEqual(sentOf(b, 'GlobalVarUpdate'), [{ name: AMBIENT, value: 5 }]);
});

// OT3-278: the leak this closes. A wins (HeartDestroyed = 1); the peer must not keep that as its
// truth: not in its seed after a restart, and not in its engine once A has left.
test('script classes off, isolation: one player\'s story global is not the peer\'s seed, and goes neutral when they leave', async () => {
  const HEART = 'heartdestroyed';
  const h = harness(undefined, new Set([HEART]));
  const a = h.add(1);
  h.add(2);
  h.shared.campaignGlobals = { [HEART]: 1, [AMBIENT]: 4 }; // a seed written before the fix
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: HEART, value: 1 }));
  assert.deepEqual(sentOf(h.peer, 'GlobalVarUpdate'), [{ name: HEART, value: 1 }], 'live: the peer runs A\'s fight');
  // The peer restarts: its seed holds no story value, old or new; world-ish ones stay.
  h.quests.sendGlobalSync(h.peer);
  const sync = sentOf(h.peer, 'GlobalVarSync').at(-1) as { globals: Record<string, number> };
  assert.equal(sync.globals[HEART], undefined);
  assert.equal(sync.globals[AMBIENT], 4);
  // A peer write credited to A is A's too.
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', ev({ name: HEART, value: 1, by: 1 }));
  assert.equal(h.shared.campaignGlobals[HEART], 1, 'untouched by the new writes (the scrub is on the way out)');
  // A leaves: the peer goes back to a fresh game's value for B.
  const before = sentOf(h.peer, 'GlobalVarUpdate').length;
  h.quests.onCharacterLeft(a);
  assert.deepEqual(sentOf(h.peer, 'GlobalVarUpdate').slice(before), [{ name: HEART, value: 0 }]);
  h.quests.onCharacterLeft(a);
  assert.equal(sentOf(h.peer, 'GlobalVarUpdate').length, before + 1, 'once');
  assert.equal(h.docs.get('c1')?.globals?.[HEART], 1, 'A keeps their own');
});

// OT3-670 (s446, release sweep 5): A destroyed the Heart; B's Sunder and Keening then did nothing
// (87 blows applied by the peer, HeartDestroyed never 1) because the peer's copy of LorkhanHeart,
// the only one that sees HitOnMe with script classes off, read A's HeartDestroyed = 1.
test('content table: actorStoryGlobals name the story globals a client-run script on an actor reads or writes', async () => {
  const ct = await ContentTable.load(tmpDataDir());
  assert.equal(ct.actorStoryGlobals.size, 0, 'no table, nothing');
  ct.setScriptClasses({
    lorkhanheart: { run: 'client', attachedTo: ['Heart_Akulakhan'], analysis: { globalsRead: ['HeartDestroyed'], globalsWritten: ['heartdestroyed'] } },
    dagothurcreature2: { run: 'client', attachedTo: ['dagoth_ur_2'], analysis: { globalsRead: ['HeartDestroyed', 'GhostFence'] } },
    endgame: { run: 'client', attachedTo: [], analysis: { globalsWritten: ['DestroyBlight'] } },
    fence: { run: 'world', attachedTo: ['fence_post'], analysis: { globalsRead: ['HeartDestroyed'], globalsWritten: ['GhostFence'] } },
  } as never);
  assert.deepEqual([...(ct.actorStoryGlobals.get('heart_akulakhan') ?? [])], ['heartdestroyed']);
  assert.deepEqual([...(ct.actorStoryGlobals.get('dagoth_ur_2') ?? [])], ['heartdestroyed'], 'a global a world script writes is the world\'s');
  assert.equal(ct.actorStoryGlobals.get('fence_post'), undefined, 'a world script\'s object is not a character\'s fight');
});

test('OT3-670: the second player destroys the Heart while the first is still online (the peer\'s copy becomes the fighter\'s)', () => {
  const HEART = 'HeartDestroyed';
  const fighters: Player[] = [];
  const h = harness(undefined, new Set(['heartdestroyed']), { actors: { heart_akulakhan: ['heartdestroyed'] }, fighters: () => fighters });
  const a = h.add(1);
  const b = h.add(2);
  const toPeer = () => sentOf(h.peer, 'GlobalVarUpdate');
  // A, alone: the fork starts with a neutral peer and nothing is said.
  h.quests.peerStoryForFight(a, 'Heart_Akulakhan');
  assert.deepEqual(toPeer(), [], 'neutral peer, A at 0');
  fighters.push(a);
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', ev({ name: HEART, value: 1, by: 1 }));
  assert.equal(h.docs.get('c1')?.globals?.[HEART], 1);
  assert.deepEqual(sentOf(a, 'GlobalVarUpdate'), [{ name: HEART, value: 1 }]);
  assert.deepEqual(toPeer(), [], 'the peer keeps A\'s value: nobody else fights');
  // B's first blow on the Heart (A still online, still in the chamber): the peer gets B's 0.
  h.quests.peerStoryForFight(b, 'heart_akulakhan');
  assert.deepEqual(toPeer(), [{ name: HEART, value: 0 }], 'the name the peer wrote, B\'s value');
  h.quests.peerStoryForFight(b, 'heart_akulakhan');
  assert.equal(toPeer().length, 1, 'neutral and B at 0: nothing more to say');
  fighters.push(b);
  // B's own blows now count on the peer: its write is B's, A's record does not move.
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', ev({ name: HEART, value: 1, by: 2 }));
  assert.equal(h.docs.get('c2')?.globals?.[HEART], 1, 'B destroyed their Heart');
  assert.deepEqual(sentOf(b, 'GlobalVarUpdate'), [{ name: HEART, value: 1 }]);
  assert.equal(h.docs.get('c1')?.globals?.[HEART], 1);
  assert.equal(sentOf(a, 'GlobalVarUpdate').length, 1, 'A hears nothing of B\'s');
  assert.equal(toPeer().length, 1, 'A (the other fighter) holds the same value: the peer stays');
  // The value on the peer is B's now: A leaving changes nothing, B leaving resets it.
  h.quests.onCharacterLeft(a);
  assert.equal(toPeer().length, 1);
  h.quests.onCharacterLeft(b);
  assert.deepEqual(toPeer().slice(1), [{ name: HEART, value: 0 }]);
});

test('OT3-670: two players at the Heart at once: the first to finish does not lock the other out', () => {
  const HEART = 'HeartDestroyed';
  const fighters: Player[] = [];
  const h = harness(undefined, new Set(['heartdestroyed']), { actors: { heart_akulakhan: ['heartdestroyed'] }, fighters: () => fighters });
  const a = h.add(1);
  const b = h.add(2);
  const c = h.add(3);
  fighters.push(a, b);
  const toPeer = () => sentOf(h.peer, 'GlobalVarUpdate');
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', ev({ name: HEART, value: 1, by: 1 }));
  assert.equal(h.docs.get('c1')?.globals?.[HEART], 1, 'credited to A');
  assert.deepEqual(toPeer(), [{ name: HEART, value: 0 }], 'and the peer goes back to B\'s, who is still fighting');
  assert.equal(h.docs.get('c2')?.globals?.[HEART], undefined);
  // A strikes the dead Heart again (the peer's copy writes 1 again): credited again, B's again.
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', ev({ name: HEART, value: 1, by: 1 }));
  assert.deepEqual(toPeer(), [{ name: HEART, value: 0 }, { name: HEART, value: 0 }]);
  // A human's own write of it (a client copy of the script) is relayed live, and yields too.
  h.quests.handleEvent(c, 'GlobalVarUpdate', ev({ name: HEART, value: 1 }));
  assert.deepEqual(toPeer().slice(2), [{ name: HEART, value: 1 }, { name: HEART, value: 0 }]);
  // B finishes: everyone fighting holds 1, the peer keeps it.
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', ev({ name: HEART, value: 1, by: 2 }));
  assert.equal(h.docs.get('c2')?.globals?.[HEART], 1);
  assert.equal(toPeer().length, 4);
});

test('OT3-670: only a value the peer holds for someone else is replaced; other actors and the class table change nothing', () => {
  const fight = { actors: { heart_akulakhan: ['heartdestroyed'] }, fighters: () => [] as Player[] };
  const h = harness(undefined, new Set(['heartdestroyed']), fight);
  const a = h.add(1);
  const b = h.add(2);
  h.docs.set('c1', { globals: { HeartDestroyed: 1 } }); // A, from an earlier session
  h.quests.peerStoryForFight(a, 'heart_akulakhan');
  assert.deepEqual(sentOf(h.peer, 'GlobalVarUpdate'), [], 'a neutral peer is left alone: A\'s old ending is not made the peer\'s value');
  // B's ending is on the peer (written there for B); A strikes their own dead Heart again.
  h.quests.handleEvent(h.peer, 'GlobalVarUpdate', ev({ name: 'HeartDestroyed', value: 1, by: 2 }));
  h.quests.peerStoryForFight(b, 'heart_akulakhan');
  h.quests.peerStoryForFight(a, 'fargoth');
  h.quests.peerStoryForFight(a, undefined);
  h.quests.peerStoryForFight(h.peer, 'heart_akulakhan');
  assert.deepEqual(sentOf(h.peer, 'GlobalVarUpdate'), [], 'B\'s own; no script on that actor reads a story global; the peer is nobody\'s fighter');
  h.quests.peerStoryForFight(a, 'heart_akulakhan');
  assert.deepEqual(sentOf(h.peer, 'GlobalVarUpdate'), [{ name: 'HeartDestroyed', value: 1 }], 'A fights on A\'s own value (1: their Heart is dead)');
  h.quests.onCharacterLeft(b);
  assert.equal(sentOf(h.peer, 'GlobalVarUpdate').length, 1, 'it is A\'s now');
  h.quests.onCharacterLeft(a);
  assert.deepEqual(sentOf(h.peer, 'GlobalVarUpdate').slice(1), [{ name: 'HeartDestroyed', value: 0 }], 'neutral again when A leaves');

  // Script classes ON: the peer runs no story script and is never told a story value.
  const on = harness(new Set(['heartdestroyed']), undefined, fight);
  const a2 = on.add(1);
  const b2 = on.add(2);
  on.quests.handleEvent(on.peer, 'GlobalVarUpdate', ev({ name: 'HeartDestroyed', value: 1, by: 1 }));
  on.quests.peerStoryForFight(b2, 'heart_akulakhan');
  assert.deepEqual(sentOf(on.peer, 'GlobalVarUpdate'), []);
  void a2;
  // peerStoryIsolation off (no isolated set): the old shared campaign rules, untouched.
  const off = harness(undefined, undefined, fight);
  off.add(1);
  const b3 = off.add(2);
  off.quests.handleEvent(off.peer, 'GlobalVarUpdate', ev({ name: 'HeartDestroyed', value: 1, by: 1 }));
  const n = sentOf(off.peer, 'GlobalVarUpdate').length;
  off.quests.peerStoryForFight(b3, 'heart_akulakhan');
  assert.equal(sentOf(off.peer, 'GlobalVarUpdate').length, n);
});

// OT3-847 (s446 under the OT3-307 classes-on pass): with script classes on, LorkhanHeart is
// run=client, so each player's OWN engine writes their HeartDestroyed. The peer is never told
// it, so at B's fork there is nothing of A's to hand over: B fights on B's own engine's value.
test('OT3-847: script classes on: a client\'s HeartDestroyed never reaches the peer, so B\'s fork hands nothing', () => {
  const HEART = 'HeartDestroyed';
  const fighters: Player[] = [];
  const h = harness(new Set(['heartdestroyed']), undefined, { actors: { heart_akulakhan: ['heartdestroyed'] }, fighters: () => fighters });
  const a = h.add(1);
  const b = h.add(2);
  const toPeer = () => sentOf(h.peer, 'GlobalVarUpdate');
  fighters.push(a);
  h.quests.peerStoryForFight(a, 'heart_akulakhan');
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: HEART, value: 1 })); // A's own copy of LorkhanHeart
  assert.equal(h.docs.get('c1')?.globals?.[HEART], 1, 'A\'s destruction is A\'s');
  assert.deepEqual(toPeer(), [], 'the peer is never told a story global');
  assert.deepEqual(sentOf(b, 'GlobalVarUpdate'), [], 'nor is B');
  fighters.push(b);
  h.quests.peerStoryForFight(b, 'heart_akulakhan');
  assert.deepEqual(toPeer(), [], 'nothing of A\'s on the peer: nothing to hand over at B\'s fork');
  h.quests.handleEvent(b, 'GlobalVarUpdate', ev({ name: HEART, value: 1 }));
  assert.equal(h.docs.get('c2')?.globals?.[HEART], 1, 'B destroyed their own Heart');
  assert.equal(sentOf(a, 'GlobalVarUpdate').length, 0, 'A hears nothing of B\'s');
  assert.deepEqual(toPeer(), []);
  h.quests.onCharacterLeft(a);
  h.quests.onCharacterLeft(b);
  assert.deepEqual(toPeer(), [], 'no reset either: the peer held nobody\'s value');
});

// OT3-278: a running global script's locals are kept per character and handed back at join.
test('global script locals are stored on the character, bounded, dropped on stop, and sent with GlobalScriptsSync', () => {
  const h = harness(undefined);
  const a = h.add(1);
  h.quests.handleEvent(a, 'GlobalScriptsUpdate', ev({ started: new Map([[1, 'sleepers']]), stopped: new Map() }));
  h.quests.handleEvent(a, 'GlobalScriptVars', ev({ id: 'Sleepers', vars: new Map<string, unknown>([['State', 30], ['bad name!', 1], ['t', Number.NaN]]) }));
  assert.deepEqual((h.docs.get('c1') as { scriptVars?: unknown }).scriptVars, { sleepers: { state: 30 } });
  h.quests.handleEvent(a, 'GlobalScriptVars', ev({ id: 'notmine', vars: new Map([['x', 1]]) }));
  assert.equal((h.docs.get('c1') as { scriptVars: Record<string, unknown> }).scriptVars['notmine'], undefined, 'only a script of theirs');
  h.quests.sendScriptsSync(a);
  assert.deepEqual(sentOf(a, 'GlobalScriptsSync').at(-1), { running: ['sleepers'], vars: { sleepers: { state: 30 } } });
  h.quests.handleEvent(h.peer, 'GlobalScriptVars', ev({ id: 'sleepers', vars: new Map([['state', 99]]) }));
  assert.equal((h.docs.get('c1') as { scriptVars: Record<string, Record<string, number>> }).scriptVars['sleepers']!['state'], 30, 'the peer keeps none');
  h.quests.handleEvent(a, 'GlobalScriptsUpdate', ev({ started: new Map(), stopped: new Map([[1, 'sleepers']]) }));
  assert.equal((h.docs.get('c1') as { scriptVars: Record<string, unknown> }).scriptVars['sleepers'], undefined);
});

// Finding 469: `StartScript` in a dialogue result runs on the speaker. The save game keeps that target; the record here did not, and
// a relog started KarrodMovement (TR_Champion 20) with no ref: its `AiWander` threw before `Karrod->StartCombat Player`.
test('finding 469: the NPC a global script was started on is kept with it and handed back at join', () => {
  const h = harness(undefined);
  const a = h.add(1);
  const doc = () => h.docs.get('c1') as { scriptTargets?: Record<string, string> };
  h.quests.handleEvent(a, 'GlobalScriptsUpdate', ev({ started: new Map([[1, 'KarrodMovement'], [2, 'sleepers']]),
    targets: new Map<string, unknown>([['KarrodMovement', 'King Hlaalu Helseth'], ['notmine', 'fargoth'], ['sleepers', 7]]) }));
  assert.deepEqual(doc().scriptTargets, { karrodmovement: 'king hlaalu helseth' }, 'only a listed script, only a record id');
  h.quests.sendScriptsSync(a);
  assert.deepEqual(sentOf(a, 'GlobalScriptsSync').at(-1), { running: ['karrodmovement', 'sleepers'], targets: { karrodmovement: 'king hlaalu helseth' } });
  h.quests.handleEvent(a, 'GlobalScriptsUpdate', ev({ started: new Map([[1, 'karrodmovement']]) }));
  assert.deepEqual(doc().scriptTargets, { karrodmovement: 'king hlaalu helseth' }, 'a report without a target forgets nothing');
  h.quests.handleEvent(a, 'GlobalScriptsUpdate', ev({ stopped: new Map([[1, 'karrodmovement']]) }));
  assert.equal(doc().scriptTargets?.['karrodmovement'], undefined, 'gone with the script');
});

// OT3-348: PCKnownWerewolf is the character's alone, but the peer's NPCs must judge that body by
// it: a change reaches the peer as AvatarKnownWerewolf (only on a change), and AvatarState seeds kw.
test('a known werewolf: the peer hears the change once, and AvatarState carries kw (OT3-348)', async () => {
  const h = harness(undefined);
  const a = h.add(1);
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: 'PCKnownWerewolf', value: 1 }));
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: 'PCKnownWerewolf', value: 1 }));
  assert.deepEqual(sentOf(h.peer, 'AvatarKnownWerewolf'), [{ id: 1, on: true }]);
  assert.deepEqual(sentOf(h.peer, 'GlobalVarUpdate'), [], 'the global itself is still nobody else\'s');
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: 'PCKnownWerewolf', value: 0 }));
  assert.deepEqual(sentOf(h.peer, 'AvatarKnownWerewolf').at(-1), { id: 1, on: false });
  const { avatarStateBody } = await import('../src/core/playerstate');
  assert.equal((avatarStateBody(1, { globals: { PCKnownWerewolf: 1 } } as never) as { kw?: number }).kw, 1);
  assert.equal((avatarStateBody(1, { globals: { pcknownwerewolf: 0 } } as never) as { kw?: number }).kw, undefined);
});

// Finding 596: WerewolfClawMult (25 for every werewolf; Hircine's first dream sets 35) is one
// body's. The peer rolls every claw with its own global, so a dreamer's 35 written there armed every
// werewolf of the world, and the reset at their logout (0) left no werewolf's claws able to hurt.
test('the claws Hircine gives are the dreamer\'s: the peer hears them for that body only, never as its global (finding 596)', async () => {
  const CLAWS = 'WerewolfClawMult';
  const h = harness(undefined, new Set([CLAWS.toLowerCase()])); // live: script classes off, isolation on
  const a = h.add(1);
  const b = h.add(2);
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: CLAWS, value: 35 }));
  h.quests.handleEvent(a, 'GlobalVarUpdate', ev({ name: CLAWS, value: 35 }));
  assert.equal(h.docs.get('c1')?.globals?.[CLAWS], 35, 'kept on the character');
  assert.deepEqual(sentOf(h.peer, 'GlobalVarUpdate'), [], 'the peer\'s own global arms every werewolf there is');
  assert.deepEqual(sentOf(h.peer, 'AvatarClaws'), [{ id: 1, mult: 35 }], 'told once, for that body');
  assert.deepEqual(sentOf(b, 'GlobalVarUpdate'), []);
  h.quests.onCharacterLeft(a);
  assert.deepEqual(sentOf(h.peer, 'GlobalVarUpdate'), [], 'and nothing to reset to 0 when they leave');
  h.quests.sendGlobalSync(a);
  assert.equal((sentOf(a, 'GlobalVarSync').at(-1) as { globals: Record<string, number> }).globals[CLAWS], 35, 'theirs again after a relog');
  h.quests.handleEvent(b, 'GlobalVarUpdate', ev({ name: CLAWS, value: 9000 }));
  assert.deepEqual(sentOf(h.peer, 'AvatarClaws').at(-1), { id: 2, mult: 35 }, 'never more than the game gives');
  const { avatarStateBody } = await import('../src/core/playerstate');
  const claw = (globals: object) => (avatarStateBody(1, { globals } as never) as { claw?: number }).claw;
  assert.equal(claw({ werewolfclawmult: 35 }), 35);
  assert.equal(claw({ WerewolfClawMult: 9000 }), 35);
  assert.equal(claw({ WerewolfClawMult: -5 }), 0);
  assert.equal(claw({}), undefined, 'no dream: the game\'s own 25');
});
