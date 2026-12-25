// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 222: a service window (Barter, Training, Spells, Repair) sends no quest event,
// and only quest events kept a conversation alive, so a player trading or reading a spell list for
// DIALOGUE_IDLE_MS (5 min) had the window closed as idle. Its own traffic now keeps the talk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quests, DIALOGUE_IDLE_MS } from '../src/core/quests';
import { WorldState } from '../src/core/worldstate';
import { CellStore } from '../src/persist/cellstore';
import { Roster, type Player } from '../src/core/players';
import { tmpDataDir } from './helpers';

test('finding 222: a service window\'s traffic keeps the conversation; an AFK talker is still released', () => {
  const q = new Quests({ roster: { get: () => undefined } } as unknown as ConstructorParameters<typeof Quests>[0]);
  const locks = (q as unknown as { dialogueLocks: Map<string, Map<number, unknown>> }).dialogueLocks;
  const ref = { kind: 'ref', key: 'c:1:0' };
  locks.set('c:1:0', new Map([[1, { cellKey: '0,0', ref, at: 0 }], [2, { cellKey: '0,0', ref, at: 0 }]]));
  q.touchTalk('c:1:0', 1, DIALOGUE_IDLE_MS - 1); // player 1 trades; player 2 stands in the dialogue AFK
  q.touchTalk('c:9:0', 2, DIALOGUE_IDLE_MS - 1); // traffic at another NPC is not this talk
  q.expireIdleDialogue(DIALOGUE_IDLE_MS);
  assert.equal(q.holdsDialogue(1), true, 'the trading talker keeps the window');
  assert.equal(q.holdsDialogue(2), false, 'the AFK talker is released as before');
  q.touchTalk('c:9:0', 3, 0);
  assert.equal(locks.has('c:9:0'), false, 'a touch never makes a lock');
});

test('finding 222: Barter traffic reaching the world touches the talk with the NPC talked to', async () => {
  const cells = new CellStore(tmpDataDir());
  await cells.ready();
  const world = new WorldState(new Roster(), cells);
  const touched: [string, number][] = [];
  world.touchTalk = (k, id) => touched.push([k, id]);
  const p = { id: 7, name: 'A', accountKey: 'a', lastTalkKey: 'c:1:0', peer: { sendEvent() {} } } as unknown as Player;
  for (const name of ['BarterDone', 'ContainerOpen', 'ContainerOpRequest']) {
    try { world.handleEvent(p, name, new Map() as never); } catch { /* the handler itself may refuse an empty body */ }
  }
  assert.deepEqual(touched, [['c:1:0', 7], ['c:1:0', 7], ['c:1:0', 7]]);
  touched.length = 0;
  world.handleEvent({ ...p, system: true } as Player, 'ContainerOpen', new Map() as never);
  assert.deepEqual(touched, [], 'the peer never keeps anyone talking');
  await new Promise((r) => setTimeout(r, 50));
  await cells.close();
});
