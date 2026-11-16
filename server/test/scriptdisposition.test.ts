// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-451: a client-class script's SetDisposition / ModDisposition outside dialogue becomes the
// character's own modifier (ScriptDisposition): stored like a persuasion, replayed on entering
// the cell, told to the holder; bounded to a content NPC in sight and a per-minute budget.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Quests } from '../src/core/quests';
import type { Player, Roster } from '../src/core/players';
import type { PlayerDoc } from '../src/persist/playerstore';

type Sent = { name: string; body: Record<string, unknown> };
function fake(id: number, cellKey: string, system = false): Player {
  const sent: Sent[] = [];
  return {
    id, name: `P${id}`, accountKey: `p${id}`, charId: `p${id}`, inWorld: true, cellKey, system,
    peer: { sendEvent: (name: string, body: Record<string, unknown>) => sent.push({ name, body }), sent },
  } as unknown as Player;
}
const sentOf = (p: Player, name: string) =>
  (p.peer as unknown as { sent: Sent[] }).sent.filter((e) => e.name === name).map((e) => e.body);
const ev = (o: Record<string, unknown>) => new Map(Object.entries(o)) as never;

function scene() {
  const players = new Map<number, Player>();
  const roster = { get: (id: number) => players.get(id), inWorld: () => [...players.values()] } as unknown as Roster;
  const peerP = fake(99, 'vivec, arena', true);
  const a = fake(1, 'vivec, arena'), b = fake(2, 'vivec, arena');
  for (const p of [peerP, a, b]) players.set(p.id, p);
  const docs = new Map<string, Partial<PlayerDoc>>();
  const store = {
    update: (charId: string, fn: (d: Partial<PlayerDoc>) => void) => { const d = docs.get(charId) ?? {}; fn(d); docs.set(charId, d); },
    getCached: (charId: string) => docs.get(charId),
  };
  const q = new Quests({ roster, players: store, holderOf: () => 99 } as unknown as ConstructorParameters<typeof Quests>[0]);
  q.sharedDispositionOf = () => 40;
  return { q, peerP, a, b, docs };
}
const REF = { __refnum: { index: 77, contentFile: 0 } };

test('a script disposition change is stored as the character\'s modifier, replayed on cell entry and told to the holder', () => {
  const { q, peerP, a, b, docs } = scene();
  q.handleEvent(a, 'ScriptDisposition', ev({ ref: REF, cellKey: 'vivec, arena', mod: 25, script: 'vivecArenaScript' }));
  const stored = Object.values(docs.get('p1')?.dispositions ?? {})[0];
  assert.deepEqual(stored, { cellKey: 'vivec, arena', d: 65, m: 25 });
  assert.equal(docs.get('p2'), undefined, 'another character is untouched');
  const told = sentOf(peerP, 'ActorDisposition');
  assert.equal(told.length, 1);
  assert.equal(told[0]!.personalFor, 1);
  assert.equal(told[0]!.personal, 25);
  q.sendPersonalDispositions(a, 'vivec, arena');
  const replay = sentOf(a, 'ActorDisposition');
  assert.equal(replay.length, 1);
  assert.equal(replay[0]!.personal, 25);
  assert.deepEqual(sentOf(b, 'ActorDisposition'), []);
});

test('script disposition: clamped, content refs in sight only, never from a peer, rate-limited', () => {
  const { q, peerP, a, docs } = scene();
  q.handleEvent(a, 'ScriptDisposition', ev({ ref: REF, cellKey: 'vivec, arena', mod: 900 }));
  assert.equal(Object.values(docs.get('p1')!.dispositions!)[0]!.m, 100);
  q.handleEvent(a, 'ScriptDisposition', ev({ ref: REF, cellKey: 'balmora, nerano manor', mod: -5 })); // not in sight
  q.handleEvent(a, 'ScriptDisposition', ev({ net: 12, cellKey: 'vivec, arena', mod: -5 })); // a runtime actor: not stored
  q.handleEvent(peerP, 'ScriptDisposition', ev({ ref: REF, cellKey: 'vivec, arena', mod: -5 }));
  q.handleEvent(a, 'ScriptDisposition', ev({ ref: REF, cellKey: 'vivec, arena' })); // no mod
  assert.equal(Object.values(docs.get('p1')!.dispositions!)[0]!.m, 100);
  assert.equal(docs.get('p99'), undefined);
  for (let i = 0; i < 40; i++) q.handleEvent(a, 'ScriptDisposition', ev({ ref: REF, cellKey: 'vivec, arena', mod: i }));
  assert.equal(Object.values(docs.get('p1')!.dispositions!)[0]!.m, 18, 'the budget (20 a minute, one spent above) keeps the 19th of the burst, mod 18');
});
