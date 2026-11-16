// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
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

function harness(story: ReadonlySet<string> | undefined, isolate?: ReadonlySet<string>) {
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
