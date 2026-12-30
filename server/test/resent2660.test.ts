// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2660: whoever is struck, or finds a hand in their pocket, thinks less of the one who did it, for
// good. The blow is judged on the simulator, which told nobody; the pocket on the thief's page, which kept it until
// the next login. Both are the character's own disposition now.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { Quests } from '../src/core/quests';
import type { Player, Roster } from '../src/core/players';
import type { PlayerDoc } from '../src/persist/playerstore';

type Sent = { name: string; body: Record<string, unknown> };
const CELL = 'balmora, forge';
const REF = { __refnum: { index: 77, contentFile: 0 } };
const ev = (o: Record<string, unknown>) => new Map(Object.entries(o)) as never;
const sentOf = (p: Player, name: string) =>
  (p.peer as unknown as { sent: Sent[] }).sent.filter((e) => e.name === name).map((e) => e.body);

function scene() {
  const players = new Map<number, Player>();
  const add = (id: number, system = false): Player => {
    const sent: Sent[] = [];
    const p = { id, name: `P${id}`, accountKey: `p${id}`, charId: `p${id}`, inWorld: true, cellKey: CELL, system,
      peer: { sendEvent: (name: string, body: Record<string, unknown>) => sent.push({ name, body }), sent } } as unknown as Player;
    players.set(id, p);
    return p;
  };
  const sim = add(99, true), a = add(1), friend = add(2);
  const docs = new Map<string, Partial<PlayerDoc>>();
  const store = {
    update: (id: string, fn: (d: Partial<PlayerDoc>) => void) => { const d = docs.get(id) ?? {}; fn(d); docs.set(id, d); },
    getCached: (id: string) => docs.get(id),
  };
  const roster = { get: (id: number) => players.get(id), inWorld: () => [...players.values()] } as unknown as Roster;
  const q = new Quests({ roster, players: store, holderOf: () => 99 } as unknown as ConstructorParameters<typeof Quests>[0]);
  q.sharedDispositionOf = () => 40;
  return { q, sim, a, friend, mod: (id: string) => Object.values(docs.get(id)?.dispositions ?? {})[0]?.m };
}

test('finding 2660: a blow takes 10 off what they think of the attacker: kept, told to the page and to the simulator', () => {
  const { q, sim, a, friend, mod } = scene();
  q.handleEvent(sim, 'PeerResentment', ev({ ref: REF, cellKey: CELL, by: 1, change: -10 }));
  assert.equal(mod('p1'), -10);
  const page = sentOf(a, 'ActorDisposition');
  assert.equal(page.length, 1);
  assert.equal(page[0]!.personal, -10);
  assert.equal(page[0]!.heard, true, 'said after the end of any talk before the blow');
  const told = sentOf(sim, 'ActorDisposition');
  assert.deepEqual(told.map((e) => [e.personalFor, e.personal]), [[1, -10]]);
  assert.equal(mod('p2'), undefined, 'the friend beside is thought of as before');
  assert.deepEqual(sentOf(friend, 'ActorDisposition'), []);
});

test('finding 2660: it comes off what they thought before, and a second assault takes as much again', () => {
  const { q, sim, a, mod } = scene();
  q.handleEvent(a, 'ScriptDisposition', ev({ ref: REF, cellKey: CELL, mod: 25 }));
  q.handleEvent(sim, 'PeerResentment', ev({ ref: REF, cellKey: CELL, by: 1, change: -10 }));
  assert.equal(mod('p1'), 15);
  q.handleEvent(sim, 'PeerResentment', ev({ ref: REF, cellKey: CELL, by: 1, change: -10 }));
  assert.equal(mod('p1'), 5);
});

test('finding 2660: only the simulator says it, about somebody who is here, and only ever less', () => {
  const { q, sim, a, mod } = scene();
  q.handleEvent(a, 'PeerResentment', ev({ ref: REF, cellKey: CELL, by: 2, change: -10 }));
  q.handleEvent(sim, 'PeerResentment', ev({ ref: REF, cellKey: CELL, by: 1, change: 50 }));
  q.handleEvent(sim, 'PeerResentment', ev({ ref: REF, cellKey: CELL, by: 1 }));
  q.handleEvent(sim, 'PeerResentment', ev({ ref: REF, cellKey: CELL, by: 77, change: -10 }));
  q.handleEvent(sim, 'PeerResentment', ev({ cellKey: CELL, by: 1, change: -10 }));
  assert.equal(mod('p1'), undefined);
  assert.equal(mod('p2'), undefined);
});

test('finding 2660: nothing is taken for a blow at a player\'s body or a passing creature, and a login says the number again without taking more', () => {
  const { q, sim, a, friend, mod } = scene();
  q.handleEvent(sim, 'PeerResentment', ev({ net: 12, cellKey: CELL, by: 1, change: -10 })); // no person of the content files
  assert.equal(mod('p1'), undefined);
  q.handleEvent(sim, 'PeerResentment', ev({ ref: REF, cellKey: CELL, by: 1, change: -10 }));
  for (const p of [a, friend]) for (let i = 0; i < 3; i++) q.sendPersonalDispositions(p, CELL); // in and out, and in again
  assert.equal(mod('p1'), -10);
  assert.deepEqual(sentOf(a, 'ActorDisposition').map((e) => e.personal), [-10, -10, -10, -10]);
  assert.equal(mod('p2'), undefined);
  assert.deepEqual(sentOf(friend, 'ActorDisposition'), []);
});

const CPP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwmechanics', 'mechanicsmanagerimp.cpp');
test('finding 2660: the engine says both', existsSync(CPP) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const code = readFileSync(CPP, 'utf8').replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ');
  srcMatch(code, /type == OT_Pickpocket && player == getPlayer\(\) && MWMP::isClient\(\)[^{]*\{ MWMP::ScriptNote note = MWMP::effectNote\("disposition", actor\); note\.mRecordId = "mod"; note\.mValue = static_cast<float>\(dispositionModifier\); note\.mLevel = baseDisposition;/);
  srcMatch(code, /else if \(type == OT_Assault\) \{ MWMP::recordResentment\( player\.getCellRef\(\)\.getRefNum\(\), actor\.getCellRef\(\)\.getRefNum\(\), dispositionModifier\);/);
  // Whoever is struck, and nobody else, thinks less for good; it is the striker's own; and a blow is an assault only when it opens
  // the fight (not the next ones, not after a reconnect while the grudge stands), never at a player's body (a duel).
  srcMatch(code, /else if \(type == OT_Assault\) \{ if \(isActorVictim && !isActorGuard\) \{ isPermanent = true;/);
  srcMatch(code, /canCommitCrimeAgainst\(const MWWorld::Ptr& target, const MWWorld::Ptr& attacker\) \{.{0,400}if \(MWMP::isAvatar\(target\.getCellRef\(\)\.getRefNum\(\)\) \|\| MWMP::isPlayerPuppet\(target\.getCellRef\(\)\.getRefNum\(\)\)\) return false;/);
  srcMatch(code, /return !isAggressive\(target, attacker\) && !engaged && !seq\.isPursuing\(attacker\)/);
  const puppets = readFileSync(join(CPP, '..', '..', 'mwmp', 'puppets.cpp'), 'utf8').replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ');
  srcMatch(puppets, /avatars\(\)\.find\(avatar\) != avatars\(\)\.end\(\)\) keepNewest\(resentments\(\), Resentment\{ avatar, victim, change \}, sMaxPending\);/);
});
