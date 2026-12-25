// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 904): A FRIEND'S TALK FROZE A PRIVATE FIGHT. An NPC who fights somebody else is
// talked to walking, never parked (OT3-790), but the rule asked about the shared NPC only. A
// townsperson is fought as a private copy (phase/fork.ts), so the copy was parked while a friend
// of the fighter had its conversation open: it stood still and took the blows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, eventsOf, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const REF = contentRef(50);
const holds = (w: GroupWorld, on: boolean): Body[] => eventsOf(w.peer, 'ActorAI').filter((e) => e['hold'] === on);
const fights = (w: GroupWorld, phase: string, foe: number | false): void =>
  w.peer.sendEvent('ActorAI', { ref: REF, cellKey: CELL, epoch: w.epoch, vphase: phase, combat: foe });
const talk = async (f: Friend, want = true): Promise<Body | undefined> => {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('DialogueLock', { ref: REF, cellKey: CELL, want });
  await settle(200);
  return eventsOf(f.c, 'DialogueLockResult').at(-1);
};

test('finding 904: a friend talks to the opponent of a private fight: the fight goes on', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await settle();
  w.blow(a, 50);
  await settle(300);
  const f = w.server.forks.all()[0]!;
  fights(w, f.phase, a.id);
  await settle();
  w.peer.inbox.events.length = 0;
  assert.equal((await talk(b))?.['granted'], true, 'Brannoc, whom nobody fights, is answered as in the original');
  assert.equal(holds(w, true).length, 0, 'the copy that fights Avis is not told to stand still');
  assert.equal((await talk(a))?.['reason'], 'busy_combat', 'the one it fights is refused');
  // The fight over, it stands for a talk as anybody does.
  await talk(b, false);
  fights(w, f.phase, false);
  await settle();
  assert.equal((await talk(b))?.['granted'], true);
  assert.equal(holds(w, true).length, 1, 'a calm copy is parked for the talk');
});

test('finding 904: the fight starts while a friend is talking to the copy: it is let go', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await settle();
  w.blow(a, 50);
  await settle(300);
  const f = w.server.forks.all()[0]!;
  await talk(b);
  assert.equal(holds(w, true).length, 1, 'parked: it fights nobody yet');
  fights(w, f.phase, a.id);
  await settle();
  w.server.quests.expireIdleDialogue();
  await settle();
  const let_ = holds(w, false);
  assert.equal(let_.length, 1, 'the copy is free to fight');
  assert.equal(let_[0]!['vphase'], f.phase);
});

test('finding 904: a friend talks to the quest NPC you are walking: it does not stop on you', async (t) => {
  const w = await groupWorld(t, {}, { [CELL]: { 'c:50:0': { id: 'lost pilgrim' } } });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await settle();
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, 'c:50:1'), 'forked');
  await settle(300);
  assert.equal(w.server.world.variants.inCell(CELL).find((v) => v.refKey === 'c:50:1')?.follow, a.id);
  w.peer.inbox.events.length = 0;
  assert.equal((await talk(b))?.['granted'], true);
  assert.equal(holds(w, true).length, 0, 'the pilgrim keeps walking with Avis');
  assert.equal((await talk(a))?.['granted'], true);
  assert.equal(holds(w, true).length, 1, 'and stops for Avis, whom it follows');
});
